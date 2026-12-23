import type { Target } from '@/modules/game/lib/enemies';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { wrapAngle } from '@/modules/game/lib/orbit';
import { clearLine, rayEntersBox } from '@/modules/game/lib/ray';
import type { Shot } from '@/modules/game/lib/shooting';
import { add, lerp, ZERO } from '@/modules/game/lib/vec3';

/**
 * The player's drones as plain data plus pure functions. No three.js: the engine steps them at
 * the fixed physics rate and draws what they hold.
 *
 * Each drone flies a lap round its owner (`DRONE_ROUTES`) and eases toward its place on it, so
 * they never move in step and trail a little when the owner runs, but are always close by. There
 * are four routes; past four drones they share them, spaced evenly round each. A drone shoots the
 * nearest enemy within `range` that it has a clear line to. They take turns: one shot at a time,
 * `volleyGap` apart, so an enemy walking into range meets a steady patter rather than a volley.
 *
 * **They lift their owner on a jump made in the air** (`DroneOwner.lifted`): two of them leave
 * their laps, dart under the owner's feet and stay under their soles while they rise, as if
 * pushing them up. It is only how the jump looks: the jump is the physics' (`lib/physics.ts`),
 * made the same with no drones at all.
 *
 * **Every drone is of a type** (`Drone.type`: a file of `content/drones/`, `DroneDefinition`),
 * and flies and shoots by its type's numbers (`DroneTuning`, by type: `DroneTunings`). What the
 * squad shares is the squad's (`SquadTuning`: how many, and the gap between turns). The editor
 * changes both while the game runs. Which type each drone is, in lane order, is a `SquadPlan`.
 */

/**
 * A type of drone's main part in a fight. It only names it, for the people who pick drones: no
 * rule reads it, and two types of one role may fly and fight nothing alike.
 */
export const DRONE_ROLES = ['assault', 'defense', 'support', 'recon', 'heavy', 'utility'] as const;

export type DroneRole = (typeof DRONE_ROLES)[number];

export interface Drone {
  /** Its place in the squad, from 0. Its route is `DRONE_ROUTES[id % DRONE_ROUTES.length]`. */
  id: number;
  /** Its type, by its id (`DroneDefinition.id`): what it is stays its type's, never copied here. */
  type: string;
  /** Its center. */
  position: Vec3;
  /** Where it is on its lap, as an angle round the owner (0 = the +z side). */
  angle: number;
  /** Which way it looks, as a yaw (0 = +z): at its target, or wherever the owner looks. */
  facing: number;
  /** The id of the enemy it is shooting at, or `null` with none in reach. */
  target: number | null;
  /** Seconds since it last fired (`Infinity` if it never has). */
  sinceShot: number;
  /** Whether it is under its owner's feet, lifting them (`DroneOwner.lifted`), not on its lap. */
  lifting: boolean;
}

/** How one drone flies round its owner. */
export interface DroneRoute {
  /** How far out it flies. */
  radius: number;
  /** How high above the owner's feet. */
  height: number;
  /** Radians per second round the owner; negative goes the other way. */
  speed: number;
  /** It rises and falls this far either side of `height`... */
  rise: number;
  /** ...this many times per lap (a whole number, so a lap ends where it began). */
  waves: number;
}

/** What drones know of their owner each step. */
export interface DroneOwner {
  /** Feet. */
  position: Vec3;
  /** Which way the owner looks: a drone with no target looks the same way. */
  facing: number;
  /** Whether the owner is up. The drones of an owner who is down hold fire and sink. */
  alive: boolean;
  /** How fast the owner moves: a drone under their feet is carried along at it. */
  velocity: Vec3;
  /**
   * Whether the owner is rising on a jump made in the air (`risingOnAirJump`): all the while,
   * two drones are under their feet.
   */
  lifted: boolean;
}

/**
 * What the editor can change about one type of drone while the game runs. Defaults: its file's
 * `tuning` (`content/drones/<id>.json`).
 */
export interface DroneTuning {
  /** Times the speed each route goes round (0 holds them still). */
  orbitSpeed: number;
  /** Times each route's radius. At least 1, or drones on neighbouring routes could touch. */
  orbitSize: number;
  /**
   * It shoots enemies this close to it. By default a little under the furthest enemies fight
   * from (12, measured from the player), on purpose: against an enemy holding back only the
   * drones passing on its side reach it, and all of them join in once the player closes in. So
   * the drones always help, and the player's own weapon still matters.
   */
  range: number;
  /** Seconds between one drone's shots. */
  fireInterval: number;
}

/** Each type of drone's settings, by its id. */
export type DroneTunings = Readonly<Record<string, DroneTuning>>;

/**
 * What the editor can change about the squad as a whole, whatever its drones' types. Defaults:
 * `content/squad.json`.
 */
export interface SquadTuning {
  /** How many fly with the player, each of the first type of drone (`squadPlanOf`, `lib/game.ts`). */
  count: number;
  /**
   * After any drone fires, seconds before another may: they take turns. It caps the whole
   * squad at one shot per gap, however many drones there are.
   */
  volleyGap: number;
}

/** Who flies with an owner: which type each drone is, and how each type flies. */
export interface SquadPlan {
  /** Each drone's type, by its id, in lane order: drone `i` is `types[i]`, on `routeOf(i)`. */
  types: readonly string[];
  /** Each type's settings, by its id: one for every type in `types`. */
  tunings: DroneTunings;
}

/** A shot a drone fired, with the type of the drone that fired it: its shots fly as its type's. */
export interface DroneShot extends Shot {
  type: string;
}

/** The settings of the type `type`. One that is not there is a mistake, and says so. */
export function droneTuningOf(tunings: DroneTunings, type: string): DroneTuning {
  const tuning = tunings[type];
  if (!tuning) {
    throw new Error(
      `No settings for the type of drone "${type}" (there are ${Object.keys(tunings).join(', ') || 'none'}).`,
    );
  }

  return tuning;
}

export const DRONE = {
  /** Its body: for drawing, and for keeping it out of blocks. */
  radius: 0.2,
  /**
   * How hard it closes on its place, per second. At the player's full speed it trails about
   * `speed / follow` = 0.75 units behind: enough to feel like it is flying, never left behind.
   */
  follow: 8,
  /** Quick: a strafing enemy has moved less than its own width before one lands. */
  shotSpeed: 60,
  /** Points of health one of its shots takes off the enemy it hits (`lib/damage.ts`). */
  shotDamage: 25,
  /** How far past its range a shot that misses flies before it is gone. */
  shotOverreach: 7,
  /** Room kept between its body and a block. */
  clearance: 0.08,
  /**
   * A point over the owner's head, above their feet. A drone whose place is behind a block tucks
   * in toward this point, so it never ends up inside the owner or the block, and a new drone
   * appears here and flies out to its place.
   */
  overhead: 2.2,
  /** How high above the owner's feet the drones wait while the owner is down. */
  restHeight: 0.35,
  /**
   * How hard a drone lifting its owner closes on its place under their foot, per second: nine
   * tenths of the way in a tenth of a second, from wherever it was on its lap. The jump does not
   * wait for it, so it has to be there almost at once.
   */
  rush: 25,
  /** How far under the owner's feet a lifting drone's middle is: its top just under their soles. */
  underFoot: 0.25,
  /**
   * How far either side of the middle of the owner's feet the two lifting drones are: both
   * under the feet, and further apart than a drone is wide, so they never touch.
   */
  footSpread: 0.28,
} as const;

/**
 * The four routes. The radii are at least half a unit apart, more than a drone is wide, so two
 * drones on different routes can cross paths without ever touching, whatever their heights. Two
 * on the same route go round at the same pace, evenly apart, so they never meet either.
 */
export const DRONE_ROUTES: readonly DroneRoute[] = [
  // Wide and slow, round the chest.
  { radius: 2.5, height: 1.2, speed: 0.8, rise: 0.15, waves: 2 },
  // Tight and quick, over the head, the other way round.
  { radius: 1, height: 2.6, speed: -1.9, rise: 0.1, waves: 1 },
  // A tilted lap: low on one side, high on the other.
  { radius: 2, height: 1.7, speed: 1.3, rise: 0.7, waves: 1 },
  // Weaving up and down as it goes, the other way round.
  { radius: 1.5, height: 2, speed: -1.1, rise: 0.4, waves: 3 },
];

/** The route drone `id` flies. */
export function routeOf(id: number): DroneRoute {
  return DRONE_ROUTES[id % DRONE_ROUTES.length];
}

/** Seconds a shot of a drone tuned `tuning` flies: through its range and a little beyond, then it is gone. */
export function droneShotLifetime(tuning: DroneTuning): number {
  return (tuning.range + DRONE.shotOverreach) / DRONE.shotSpeed;
}

function centerOf(box: Box): Vec3 {
  return {
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
    z: (box.min.z + box.max.z) / 2,
  };
}

function grow(box: Box, by: number): Box {
  return {
    min: { x: box.min.x - by, y: box.min.y - by, z: box.min.z - by },
    max: { x: box.max.x + by, y: box.max.y + by, z: box.max.z + by },
  };
}

/**
 * `place`, or as far toward it from `from` as the blocks allow. Blocks are grown by the drone's
 * body, so stopping where the line meets one keeps the whole drone outside it.
 */
function reachable(from: Vec3, place: Vec3, blocks: readonly Box[]): Vec3 {
  const dx = place.x - from.x;
  const dy = place.y - from.y;
  const dz = place.z - from.z;
  const length = Math.hypot(dx, dy, dz);

  if (length < 1e-6) {
    return place;
  }

  const direction = { x: dx / length, y: dy / length, z: dz / length };
  let reach = length;

  for (const block of blocks) {
    const hit = rayEntersBox(from, direction, grow(block, DRONE.radius + DRONE.clearance));

    if (hit !== null && hit < reach) {
      reach = hit;
    }
  }

  return reach === length
    ? place
    : {
        x: from.x + direction.x * reach,
        y: from.y + direction.y * reach,
        z: from.z + direction.z * reach,
      };
}

interface PlaceOnParams {
  angle: number;
  owner: DroneOwner;
  blocks: readonly Box[];
  size: number;
}

/**
 * Where a drone belongs at `angle` on its route: out at its radius (times `size`), rising and
 * falling as it goes round. Next to a block it tucks in over the owner's head rather than fly
 * through. Round an owner who is down it waits low, at `restHeight`.
 */
function placeOn(route: DroneRoute, { angle, owner, blocks, size }: PlaceOnParams): Vec3 {
  const { x, y, z } = owner.position;
  const height = owner.alive
    ? route.height + Math.sin(angle * route.waves) * route.rise
    : DRONE.restHeight;

  return reachable(
    overheadOf(owner.position),
    {
      x: x + Math.sin(angle) * route.radius * size,
      y: y + height,
      z: z + Math.cos(angle) * route.radius * size,
    },
    blocks,
  );
}

function overheadOf(feet: Vec3): Vec3 {
  return { x: feet.x, y: feet.y + DRONE.overhead, z: feet.z };
}

/** A hair more room than a drone keeps: a line that far over a block's top is clear of it. */
const SKIN = 1e-3;

/** How high what the owner is over is: the floor, or the top of a block under them. */
function groundUnder(feet: Vec3, blocks: readonly Box[]): number {
  const reach = DRONE.radius + DRONE.clearance;
  let ground = 0;

  for (const { min, max } of blocks) {
    const over =
      feet.x > min.x - reach &&
      feet.x < max.x + reach &&
      feet.z > min.z - reach &&
      feet.z < max.z + reach;

    if (over && max.y <= feet.y + SKIN && max.y > ground) {
      ground = max.y;
    }
  }

  return ground;
}

/**
 * The point under the middle of the owner's feet that the lifting drones are either side of:
 * `underFoot` below their soles, or as low as what is under them leaves room for.
 */
function underFeet({ position }: DroneOwner, blocks: readonly Box[]): Vec3 {
  const lowest = groundUnder(position, blocks) + DRONE.radius + DRONE.clearance + SKIN;

  return { x: position.x, y: Math.max(position.y - DRONE.underFoot, lowest), z: position.z };
}

/** Where over the floor a drone's place on its lap is from its owner, its orbit as its type's. */
function lapOffset({ id, type, angle }: Drone, tunings: DroneTunings): Vec3 {
  const radius = routeOf(id).radius * droneTuningOf(tunings, type).orbitSize;

  return { x: Math.sin(angle) * radius, y: 0, z: Math.cos(angle) * radius };
}

interface UnderFootParams {
  owner: DroneOwner;
  /** The other drone lifting the owner, if there are two. */
  partner: Drone | undefined;
  blocks: readonly Box[];
  /** Each type's settings: where each of the two is on its lap is its own type's orbit. */
  tunings: DroneTunings;
}

/**
 * Where a drone lifting the owner belongs: under their feet, `footSpread` from the middle on
 * the side its own lap is on, the other drone the same on the other side. So the two are in
 * line with their laps: each darts straight in from its side and flies straight back out by it,
 * and they never cross under the owner. A block beside the owner pulls it in; a drone lifting
 * alone is under the middle.
 */
function underFoot(drone: Drone, { owner, partner, blocks, tunings }: UnderFootParams): Vec3 {
  const middle = underFeet(owner, blocks);

  if (!partner) {
    return middle;
  }

  const mine = lapOffset(drone, tunings);
  const theirs = lapOffset(partner, tunings);
  const apart = Math.hypot(mine.x - theirs.x, mine.z - theirs.z) || 1;

  return reachable(
    middle,
    {
      x: middle.x + ((mine.x - theirs.x) / apart) * DRONE.footSpread,
      y: middle.y,
      z: middle.z + ((mine.z - theirs.z) / apart) * DRONE.footSpread,
    },
    blocks,
  );
}

/**
 * The drones that lift the owner this step: none unless the owner is `lifted`. The ones already
 * at it stay at it; a lift that starts takes the two lowest, which have nothing under them to
 * cross on the way down (one drone alone lifts alone).
 */
function liftersOf(drones: readonly Drone[], owner: DroneOwner): readonly Drone[] {
  if (!owner.alive || !owner.lifted) {
    return [];
  }

  const lifting = drones.filter((drone) => drone.lifting);

  return lifting.length > 0
    ? lifting
    : [...drones].sort((a, b) => a.position.y - b.position.y || a.id - b.id).slice(0, 2);
}

/**
 * The angle drone `id` keeps on its route in a squad of `count`: the drones that share a route
 * are spread evenly round it, starting from `first`, where the route's first drone is.
 */
function slotAngle(id: number, count: number, first: number): number {
  const routes = DRONE_ROUTES.length;
  const route = id % routes;
  const sharing = Math.floor((count - 1 - route) / routes) + 1;
  const slot = Math.floor(id / routes);

  return wrapAngle(first + (slot * Math.PI * 2) / sharing);
}

/** Where a route's first drone starts: the four routes start evenly round the owner. */
function startAngle(id: number): number {
  return wrapAngle(((id % DRONE_ROUTES.length) / DRONE_ROUTES.length) * Math.PI * 2);
}

interface NearestTargetParams {
  from: Vec3;
  targets: readonly Target[];
  blocks: readonly Box[];
  range: number;
}

/** A target to shoot at: its id, and the point to aim at. */
interface NearestTarget {
  id: number;
  aim: Vec3;
}

/** The nearest target within `range` of `from` with nothing solid in the way. */
function nearestTarget({
  from,
  targets,
  blocks,
  range,
}: NearestTargetParams): NearestTarget | null {
  let nearest: NearestTarget | null = null;
  let nearestDistance = Infinity;

  for (const target of targets) {
    const aim = centerOf(target);
    const distance = Math.hypot(aim.x - from.x, aim.y - from.y, aim.z - from.z);

    if (distance <= range && distance < nearestDistance && clearLine(from, aim, blocks)) {
      nearest = { id: target.id, aim };
      nearestDistance = distance;
    }
  }

  return nearest;
}

/** Whether another drone fired a moment ago: then it is not this one's turn. */
function someoneElseFired(drones: readonly Drone[], index: number, volleyGap: number): boolean {
  return drones.some((other, i) => i !== index && other.sinceShot < volleyGap);
}

/**
 * The squad `plan` says, each drone of its type, at its place round `owner` (their feet), ready to
 * fire.
 */
export function createDrones(owner: Vec3, facing: number, { types, tunings }: SquadPlan): Drone[] {
  const alive: DroneOwner = { position: owner, facing, alive: true, velocity: ZERO, lifted: false };
  const count = types.length;

  return types.map((type, id) => {
    const angle = slotAngle(id, count, startAngle(id));
    const size = droneTuningOf(tunings, type).orbitSize;

    return {
      id,
      type,
      position: placeOn(routeOf(id), { angle, owner: alive, blocks: [], size }),
      angle,
      facing,
      target: null,
      sinceShot: Infinity,
      lifting: false,
    };
  });
}

/**
 * Make the squad the drones of `types` (each drone's type, in lane order). The drones that stay
 * keep where they are and how they are doing, taking the type their place now has; those that
 * share a route spread out evenly again, flying to their new places. A new drone appears over the
 * owner's head and flies out. Returns the same array when the squad is already that.
 */
export function resizeDrones(
  drones: Drone[],
  types: readonly string[],
  owner: DroneOwner,
): Drone[] {
  const count = types.length;
  if (drones.length === count && drones.every((drone, id) => drone.type === types[id])) {
    return drones;
  }

  return types.map((type, id) => {
    const first = drones[id % DRONE_ROUTES.length]?.angle ?? startAngle(id);
    const angle = slotAngle(id, count, first);
    const kept = drones[id];

    return kept
      ? { ...kept, type, angle }
      : {
          id,
          type,
          position: overheadOf(owner.position),
          angle,
          facing: owner.facing,
          target: null,
          sinceShot: Infinity,
          lifting: false,
        };
  });
}

interface RushUnderParams extends UnderFootParams {
  dt: number;
  /** How much of the way it closes this step. */
  share: number;
}

/**
 * A drone lifting the owner, a step on: carried along with the owner (so it closes on its place as the
 * owner sees it, and one that is there stays there, not a step behind a foot going up at full
 * speed), then a `share` of the way to its place under their foot. Never the far side of a block
 * from the owner's feet: it darts in a straight line, and something can be in the way.
 */
function rushUnder(drone: Drone, { dt, share, ...under }: RushUnderParams): Vec3 {
  const { owner, blocks } = under;
  const carried = add(drone.position, owner.velocity, dt);

  return reachable(underFeet(owner, blocks), lerp(carried, underFoot(drone, under), share), blocks);
}

export interface StepDronesParams {
  owner: DroneOwner;
  targets: readonly Target[];
  level: Colliders;
  dt: number;
  /** Each type's settings, by its id: every drone flies and shoots as its own type's say. */
  types: DroneTunings;
  /** What the squad shares: the gap between turns. */
  squad: SquadTuning;
}

/** The drones after a step, and the shots they fired in it. */
export interface DronesStep {
  drones: Drone[];
  shots: DroneShot[];
}

/**
 * One fixed step for every drone: it flies on round its owner, closes on its place, and shoots
 * the nearest enemy in reach when it is its turn. Returns the shots fired this step (at most one
 * with any volley gap: they take turns), for the engine to launch.
 *
 * While the owner is `lifted`, two drones have another place: under the owner's feet
 * (`underFoot`). Each is carried along with the owner and closes on it at `DRONE.rush`, so it is
 * there within a few steps and stays under their soles however fast they rise; it holds fire
 * and looks the way the owner does. Its lap goes on meanwhile, so afterwards it flies back to
 * where it would have been.
 */
export function stepDrones(
  drones: readonly Drone[],
  { owner, targets, level, dt, types, squad }: StepDronesParams,
): DronesStep {
  const next: Drone[] = [...drones];
  const shots: DroneShot[] = [];
  const closing = 1 - Math.exp(-DRONE.follow * dt);
  const rushing = 1 - Math.exp(-DRONE.rush * dt);
  const lifters = liftersOf(drones, owner);

  for (const [index, drone] of drones.entries()) {
    const tuning = droneTuningOf(types, drone.type);
    const route = routeOf(drone.id);
    const angle = owner.alive
      ? wrapAngle(drone.angle + route.speed * tuning.orbitSpeed * dt)
      : drone.angle;
    const lifting = lifters.includes(drone);
    const position = lifting
      ? rushUnder(drone, {
          owner,
          partner: lifters.find((other) => other !== drone),
          blocks: level.blocks,
          tunings: types,
          dt,
          share: rushing,
        })
      : lerp(
          drone.position,
          placeOn(route, { angle, owner, blocks: level.blocks, size: tuning.orbitSize }),
          closing,
        );

    // One under the owner's feet is busy: it holds fire.
    const mark =
      owner.alive && !lifting
        ? nearestTarget({ from: position, targets, blocks: level.blocks, range: tuning.range })
        : null;
    let sinceShot = drone.sinceShot + dt;

    // Each drone sees the others as they already are this step, so two never fire at once.
    if (
      mark &&
      sinceShot >= tuning.fireInterval &&
      !someoneElseFired(next, index, squad.volleyGap)
    ) {
      shots.push({ origin: position, target: mark.aim, type: drone.type });
      sinceShot = 0;
    }

    next[index] = {
      ...drone,
      position,
      angle,
      facing: mark
        ? Math.atan2(mark.aim.x - position.x, mark.aim.z - position.z)
        : wrapAngle(owner.facing),
      target: mark ? mark.id : null,
      sinceShot,
      lifting,
    };
  }

  return { drones: next, shots };
}
