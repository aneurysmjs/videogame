import type { Target } from '@/modules/game/lib/enemies';
import { type FireTuning, intervalOf } from '@/modules/game/lib/fire';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { wrapAngle } from '@/modules/game/lib/orbit';
import { PLAYER_SIZE } from '@/modules/game/lib/physics';
import { clearLine, rayEntersBox } from '@/modules/game/lib/ray';
import type { Shot } from '@/modules/game/lib/shooting';
import { add, lerp, ZERO } from '@/modules/game/lib/vec3';
import type { WeaponTuning } from '@/modules/game/lib/weapon';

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
 * squad shares is the squad's (`SquadTuning`: the gap between turns). The editor changes both
 * while the game runs. Which type each drone is, in lane order, is a `SquadPlan`: her loadout's
 * drones (`Loadout.drones`), given lanes in their types' order.
 *
 * **What a type does is its capabilities**, data in its file: how it flies (`movement`), whom it
 * shoots (`targeting`), what it stops of what is fired at its owner (`interceptors`, the rule in
 * `lib/intercept.ts`) and what else it can do (`abilities`). Each is a `{ kind }`, and each kind
 * is a pure function here, picked by a `switch` that covers every kind. The rules take a type as a
 * `DroneKind` (its capabilities and its settings, by its id: `DroneKinds`), never its file. Each
 * kind reads the settings it needs from the type's `tuning` (`DRONE_SETTINGS_READ`): `orbit` its
 * `orbitSpeed` and `orbitSize`, `nearest` its `range`, `repair` its `repairRate` and
 * `repairRange`, an interceptor its `interceptRange`, its ammo and its recharge. **What it fires is a weapon** of `content/weapons/`, which its file names
 * (`DroneKind.weapon`, as tuned): how often it fires is that weapon's rate, how fast its shots fly
 * and what they take off are that weapon's. A type with none never fires. What is the squad's, not
 * a type's: the lanes (`DRONE_ROUTES`, `routeOf`), the followers' spots (`FOLLOW_SPOTS`), the
 * turns (`volleyGap`), and who lifts.
 *
 * **Two kinds of flight**: an orbiter (`orbit`, the Sentinel) laps round its owner on its lane's
 * route; a follower (`follow`, the Medic) keeps to a spot of its own fixed to where its owner faces,
 * on a ring above the orbiters' laps. A follower takes a lane id like any drone (drone `i` is
 * `types[i]`), and never flies `routeOf(i)`.
 */

/**
 * A type of drone's main part in a fight. It only names it, for the people who pick drones: no
 * rule reads it, and two types of one role may fly and fight nothing alike.
 */
export const DRONE_ROLES = ['assault', 'defense', 'support', 'recon', 'heavy', 'utility'] as const;

export type DroneRole = (typeof DRONE_ROLES)[number];

export interface Drone {
  /**
   * Its place in the squad, from 0. An orbiter's route is `DRONE_ROUTES[id % DRONE_ROUTES.length]`;
   * a follower flies no route (its spot is its place among the followers: `FOLLOW_SPOTS`).
   */
  id: number;
  /** Its type, by its id (`DroneDefinition.id`): what it is stays its type's, never copied here. */
  type: string;
  /** Its center. */
  position: Vec3;
  /**
   * Where its place is, as an angle round the owner (0 = the +z side): an orbiter's on its lap, a
   * follower's on its ring (which swings round to its spot as the owner turns, `FOLLOW.swing`).
   */
  angle: number;
  /** Which way it looks, as a yaw (0 = +z): at its target, or wherever the owner looks. */
  facing: number;
  /** The id of the enemy it is shooting at, or `null` with none in reach. */
  target: number | null;
  /**
   * Seconds since it last fired, or `null` until it first does (a drone just made, or flown in by
   * a change of squad): one with no weapon keeps `null` for ever. Not `Infinity`, which JSON
   * writes as `null`: the game's state goes through JSON and back unchanged.
   */
  sinceShot: number | null;
  /** Whether it is under its owner's feet, lifting them (`DroneOwner.lifted`), not on its lap. */
  lifting: boolean;
  /**
   * What each kind of interceptor has used up (`DroneAmmo`): every drone keeps both, and one of a
   * type with no such interceptor keeps it at nothing spent. What is left is its type's ammo, as
   * tuned now, less what is spent (`ammoLeft`): never a count copied here.
   */
  ammo: DroneAmmo;
}

/** What one of a drone's interceptors has used up of its ammo. */
export interface AmmoUse {
  /** How many it has stopped and not got back yet: 0 is full. */
  spent: number;
  /** Seconds it has recharged toward getting the next one back: 0 with none spent. */
  recharged: number;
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
  /**
   * Points of health a second it gives back to its owner while it repairs them (`repair`): they
   * are up, hurt and within its `repairRange`. Several add up. 0: it never repairs (a type without
   * the ability never does, whatever this says).
   */
  repairRate: number;
  /** It repairs its owner this close to their middle, in metres. */
  repairRange: number;
  /**
   * It stops what is fired at its owner this close to it, in metres, with a clear line to it
   * (`lib/intercept.ts`): what both kinds of interceptor reach.
   */
  interceptRange: number;
  /**
   * How many shots in flight its `bullets` interceptor stops before it is out: its ammo. 0: none (a
   * type without that interceptor stops none, whatever this says).
   */
  bulletAmmo: number;
  /** Seconds its `bullets` interceptor takes to get one back. 0: none comes back before a respawn. */
  bulletRecharge: number;
  /** How many rockets and grenades its `projectiles` interceptor stops before it is out. */
  projectileAmmo: number;
  /** Seconds its `projectiles` interceptor takes to get one back. 0: none before a respawn. */
  projectileRecharge: number;
}

/** Each type of drone's settings, by its id. */
export type DroneTunings = Readonly<Record<string, DroneTuning>>;

/**
 * It flies a lap round its owner on its lane's route (`DRONE_ROUTES`), `orbitSpeed` times the
 * route's pace and `orbitSize` times its radius, and eases toward its place on it (`follow`).
 */
export interface OrbitMovement {
  kind: 'orbit';
}

/**
 * It keeps to a spot of its own near its owner (`FOLLOW_SPOTS`: the n-th follower of the squad the
 * n-th spot), fixed to where they face, on a ring above the orbiters' laps, and eases toward it
 * as an orbiter does toward its place (`DRONE.follow`). Its lane's route is never flown.
 */
export interface FollowMovement {
  kind: 'follow';
}

/** How a type of drone flies. */
export type DroneMovement = OrbitMovement | FollowMovement;

/** It shoots the nearest enemy within its `range` that it has a clear line to. */
export interface NearestTargeting {
  kind: 'nearest';
}

/**
 * It aims at nothing: no target, it looks the way its owner does, and never fires (a type that
 * aims at nothing and carries a weapon is refused, `contentProblems`).
 */
export interface NoTargeting {
  kind: 'none';
}

/** Whom a type of drone shoots. */
export type DroneTargeting = NearestTargeting | NoTargeting;

/**
 * On a jump made in the air (`DroneOwner.lifted`), it may be one of the two that go under its
 * owner's feet (`liftersOf`). A squad with no drone that can lifts no one.
 */
export interface LiftAbility {
  kind: 'lift';
}

/**
 * It repairs its owner, `repairRate` points of health a second, while they are up, hurt and within
 * its `repairRange` (`repairsOwner`). Never past their health, never back from down, and never
 * putting off their own regeneration: a repair is no hit, and no quiet spell either.
 */
export interface RepairAbility {
  kind: 'repair';
}

/** What a type of drone can do besides fly and shoot. */
export type DroneAbility = LiftAbility | RepairAbility;

/**
 * It stops the shots that fly at its owner (the enemies' bolts: `Flight`s, `lib/shooting.ts`): one
 * within its `interceptRange`, still coming at them, is gone, and one of its `bulletAmmo` with it,
 * back `bulletRecharge` seconds later.
 */
export interface BulletInterceptor {
  kind: 'bullets';
}

/**
 * It stops what an enemy's launcher fired (a rocket or a grenade, `lib/projectiles.ts`): one within
 * its `interceptRange` is gone and nothing bursts, and one of its `projectileAmmo` with it, back
 * `projectileRecharge` seconds later.
 */
export interface ProjectileInterceptor {
  kind: 'projectiles';
}

/**
 * What a type of drone stops of what is fired at its owner: one of its interceptors, each a slot
 * of its file's `interceptors`. A type has one of a kind at most (a drone keeps one count a kind:
 * `Drone.ammo`), and none stops nothing.
 */
export type DroneInterceptor = BulletInterceptor | ProjectileInterceptor;

/** A kind of interceptor: what it stops. */
export type InterceptorKind = DroneInterceptor['kind'];

/** Every kind of interceptor, in the order a drone uses them. */
export const INTERCEPTOR_KINDS = [
  'bullets',
  'projectiles',
] as const satisfies readonly InterceptorKind[];

/** What each kind of interceptor a drone may have has used up, by kind. */
export type DroneAmmo = Readonly<Record<InterceptorKind, AmmoUse>>;

/** Nothing spent: a drone just made, and every drone of a type with no interceptor. */
export const FULL_AMMO: DroneAmmo = {
  bullets: { spent: 0, recharged: 0 },
  projectiles: { spent: 0, recharged: 0 },
};

/** A kind of capability: of a movement, a targeting, an interceptor or an ability. */
export type DroneCapabilityKind =
  | DroneMovement['kind']
  | DroneTargeting['kind']
  | DroneInterceptor['kind']
  | DroneAbility['kind'];

/**
 * Which of a type's settings each kind of capability reads: what the editor shows a type
 * (`settingsReadBy`). A setting no capability of a type reads is still in its file and its tuning,
 * one shape for every type, and changes nothing it does.
 */
export const DRONE_SETTINGS_READ: Readonly<
  Record<DroneCapabilityKind, readonly (keyof DroneTuning)[]>
> = {
  orbit: ['orbitSpeed', 'orbitSize'],
  follow: [],
  nearest: ['range'],
  none: [],
  bullets: ['interceptRange', 'bulletAmmo', 'bulletRecharge'],
  projectiles: ['interceptRange', 'projectileAmmo', 'projectileRecharge'],
  lift: [],
  repair: ['repairRate', 'repairRange'],
};

/** A type's capabilities, as its file or its `DroneKind` has them. */
export interface DroneCapabilities {
  movement: DroneMovement;
  targeting: DroneTargeting;
  interceptors: readonly DroneInterceptor[];
  abilities: readonly DroneAbility[];
}

/**
 * The kinds of a type's capabilities, in the order they are said: how it flies, whom it shoots,
 * what it stops, then what else it can do.
 */
export function capabilityKinds({
  movement,
  targeting,
  interceptors,
  abilities,
}: DroneCapabilities): DroneCapabilityKind[] {
  return [
    movement.kind,
    targeting.kind,
    ...interceptors.map(({ kind }) => kind),
    ...abilities.map(({ kind }) => kind),
  ];
}

/** The settings a type with these capabilities reads (`DRONE_SETTINGS_READ`), each once. */
export function settingsReadBy(capabilities: DroneCapabilities): ReadonlySet<keyof DroneTuning> {
  return new Set(capabilityKinds(capabilities).flatMap((kind) => DRONE_SETTINGS_READ[kind]));
}

/**
 * The weapon a type of drone carries, as the rules take it: its weapon as tuned (`tunedWeapon`), as
 * far as a drone fires it. Its mode means nothing in a drone's hands, as in an enemy's: when it
 * fires is its rate and the squad's turns.
 */
export interface DroneWeapon {
  /** What its shots do: how fast they fly, what they take off whom they hit. */
  tuning: WeaponTuning;
  /** How it fires: no more often than its `rate`. */
  fire: FireTuning;
}

/**
 * What the rules need of a type of drone: its id, its settings, its capabilities and its weapon.
 * Nothing of its look (`droneKindsOf`, `lib/droneKinds.ts`, builds it from its file, its weapon's
 * and the tuning).
 */
export interface DroneKind {
  id: string;
  tuning: DroneTuning;
  movement: DroneMovement;
  targeting: DroneTargeting;
  /** What it stops of what is fired at its owner: none, or a slot a kind (`lib/intercept.ts`). */
  interceptors: readonly DroneInterceptor[];
  abilities: readonly DroneAbility[];
  /** What it fires, as tuned; `null`: it carries none, and never fires (it still aims). */
  weapon: DroneWeapon | null;
}

/** Each type of drone as the rules take it, by its id. */
export type DroneKinds = Readonly<Record<string, DroneKind>>;

/**
 * What the editor can change about the squad as a whole, whatever its drones' types. Defaults:
 * `content/squad.json`. How many fly, and of which types, is her loadout's (`Loadout.drones`), not
 * the tuning's.
 */
export interface SquadTuning {
  /**
   * After any drone fires, seconds before another may: they take turns. It caps the whole
   * squad at one shot per gap, however many drones there are.
   */
  volleyGap: number;
}

/** Who flies with an owner: which type each drone is, and what each type is. */
export interface SquadPlan {
  /** Each drone's type, by its id, in lane order: drone `i` is `types[i]`, on `routeOf(i)`. */
  types: readonly string[];
  /** Each type as the rules take it, by its id: one for every type in `types`. */
  kinds: DroneKinds;
}

/** A shot a drone fired, with the type of the drone that fired it: its shots fly as its type's. */
export interface DroneShot extends Shot {
  type: string;
}

/** The type `type`, as the rules take it. One that is not there is a mistake, and says so. */
export function droneKindOf(kinds: DroneKinds, type: string): DroneKind {
  const kind = kinds[type];
  if (!kind) {
    throw new Error(
      `No type of drone "${type}" (there are ${Object.keys(kinds).join(', ') || 'none'}).`,
    );
  }

  return kind;
}

/**
 * The weapon of the type `kind`: one that fired has one. One with none is a mistake, and says so.
 */
export function weaponOfKind(kind: DroneKind): DroneWeapon {
  if (!kind.weapon) {
    throw new Error(`The type of drone "${kind.id}" carries no weapon: it fires nothing.`);
  }

  return kind.weapon;
}

/** A capability of a type of drone: its movement, its targeting, an interceptor or an ability. */
type DroneCapability = DroneMovement | DroneTargeting | DroneInterceptor | DroneAbility;

/**
 * A capability of a kind no rule knows: where a `switch` over a capability's `kind` ends up when
 * it covers them all. Typed `never`, so a kind added to a union without its `case` fails to
 * type-check. The schema refuses one in a file, so only code can get here.
 */
export function unknownKind(capability: never): never {
  throw new Error(`No rule for the drone capability "${(capability as DroneCapability).kind}".`);
}

/**
 * How many drones may fly with a character at most: her slots' cap (`CarryCaps.drones`) and the
 * most her file's own loadout names. Past four, laps are shared (`slotAngle`).
 */
export const MOST_DRONES = 12;

export const DRONE = {
  /** Its body: for drawing, and for keeping it out of blocks. */
  radius: 0.2,
  /**
   * How hard it closes on its place, per second. At the player's full speed it trails about
   * `speed / follow` = 0.75 units behind: enough to feel like it is flying, never left behind.
   */
  follow: 8,
  /**
   * How far past its range a shot that misses flies before it is gone: the drone's, whatever its
   * weapon (how fast the shot flies is the weapon's).
   */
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
 * The four routes, in the order drones take them: the first two lanes fly the two that rise and
 * fall the most, either way round, so a squad of two (each character's own) moves round her in
 * two ways, not two flat circles. In this order no two of four ever touch flying back from a
 * lift; with the tilted lap first, two did now and then. The radii are at least half a unit
 * apart, more than a drone is wide, so two drones on different routes can cross paths without
 * ever touching, whatever their heights. Two on the same route go round at the same pace,
 * evenly apart, so they never meet either.
 */
export const DRONE_ROUTES: readonly DroneRoute[] = [
  // Weaving up and down as it goes.
  { radius: 1.5, height: 2, speed: -1.1, rise: 0.4, waves: 3 },
  // A tilted lap, low on one side and high on the other, the other way round.
  { radius: 2, height: 1.7, speed: 1.3, rise: 0.7, waves: 1 },
  // Wide and slow, round the chest.
  { radius: 2.5, height: 1.2, speed: 0.8, rise: 0.15, waves: 2 },
  // Tight and quick, over the head, the other way round.
  { radius: 1, height: 2.6, speed: -1.9, rise: 0.1, waves: 1 },
];

/** The route drone `id` flies. */
export function routeOf(id: number): DroneRoute {
  return DRONE_ROUTES[id % DRONE_ROUTES.length];
}

/** Where one follower keeps to, round its owner: turned with where they face. */
export interface FollowSpot {
  /** Round the owner from where they face, in radians: 0 ahead, positive to their left. */
  bearing: number;
  /** How far out, over the floor. */
  radius: number;
  /** How high above the owner's feet. */
  height: number;
}

/**
 * How a follower keeps to its spot, whatever its type: what is fixed, not tuned.
 */
export const FOLLOW = {
  /**
   * The fastest its place swings round the owner as they turn, radians a second (a half turn in
   * about 0.8 s); slower turns it follows as they come. Its place stays out on its ring, so a
   * follower comes round its owner's side, never across them, and the followers keep their spacing
   * whatever the turn: one sent straight to a spot that jumped to the far side would cut through
   * the middle, where the laps and the lift are.
   */
  swing: 4,
  /**
   * How high above the owner's feet a follower waits while the owner is down: above where the
   * orbiters wait (`DRONE.restHeight`) by more than a drone is wide, as its ring is above their
   * laps, so the two sink side by side and never meet.
   */
  restHeight: 0.85,
} as const;

/** How high the followers' ring is: above the highest of the laps by more than a drone is wide. */
const RING_HEIGHT = 2.9;
/** How far out the followers' ring is: clear of the tight lap over her head and its dive. */
const RING_RADIUS = 1.6;

/** The spot at `degrees` round the owner from where they face (positive to their left). */
function ringSpot(degrees: number): FollowSpot {
  return { bearing: (degrees * Math.PI) / 180, radius: RING_RADIUS, height: RING_HEIGHT };
}

/**
 * The followers' spots, as many as a squad may have drones (`MOST_DRONES`): the n-th follower in
 * the squad (in lane order) keeps to the n-th. All on one ring, above every lap and every path a
 * drone takes to lift its owner, and out of the lap over her head and its dive under her feet: the
 * laps leave no room nearer her body that a lifting drone never crosses. Thirty degrees apart at
 * least, so two are always further apart than a drone is wide, however the owner turns. The first
 * ahead of her shoulders (a squad's first two are left and right), the camera's side behind her
 * last.
 */
export const FOLLOW_SPOTS: readonly FollowSpot[] = [
  60, -60, 120, 0, -120, 180, 30, -30, 90, -90, 150, -150,
].map(ringSpot);

/**
 * Seconds a shot of a drone tuned `tuning` flies, fired from a weapon tuned `weapon`: through its
 * range and a little beyond at its weapon's speed, then it is gone.
 */
export function droneShotLifetime(tuning: DroneTuning, weapon: WeaponTuning): number {
  return (tuning.range + DRONE.shotOverreach) / weapon.speed;
}

function centerOf(box: Box): Vec3 {
  return {
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
    z: (box.min.z + box.max.z) / 2,
  };
}

/**
 * `box` grown by `by` on every side, written into `grown`: one box its caller made and tries a
 * line against, a block after another, rather than a new one a block.
 */
function growInto(grown: Box, box: Box, by: number): Box {
  grown.min.x = box.min.x - by;
  grown.min.y = box.min.y - by;
  grown.min.z = box.min.z - by;
  grown.max.x = box.max.x + by;
  grown.max.y = box.max.y + by;
  grown.max.z = box.max.z + by;

  return grown;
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
  // Each block as the line meets it, grown: this is asked for every drone, every step, against
  // every block of the level, and a box made for each was a fifth of what a step left behind.
  const grown: Box = { min: { x: 0, y: 0, z: 0 }, max: { x: 0, y: 0, z: 0 } };
  let reach = length;

  for (const block of blocks) {
    const hit = rayEntersBox(
      from,
      direction,
      growInto(grown, block, DRONE.radius + DRONE.clearance),
    );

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
function lapOffset({ id, type, angle }: Drone, kinds: DroneKinds): Vec3 {
  const radius = routeOf(id).radius * droneKindOf(kinds, type).tuning.orbitSize;

  return { x: Math.sin(angle) * radius, y: 0, z: Math.cos(angle) * radius };
}

interface UnderFootParams {
  owner: DroneOwner;
  /** The other drone lifting the owner, if there are two. */
  partner: Drone | undefined;
  blocks: readonly Box[];
  /** Each type: where each of the two is on its lap is its own type's orbit. */
  kinds: DroneKinds;
}

/**
 * Where a drone lifting the owner belongs: under their feet, `footSpread` from the middle on
 * the side its own lap is on, the other drone the same on the other side. So the two are in
 * line with their laps: each darts straight in from its side and flies straight back out by it,
 * and they never cross under the owner. A block beside the owner pulls it in; a drone lifting
 * alone is under the middle.
 */
function underFoot(drone: Drone, { owner, partner, blocks, kinds }: UnderFootParams): Vec3 {
  const middle = underFeet(owner, blocks);

  if (!partner) {
    return middle;
  }

  const mine = lapOffset(drone, kinds);
  const theirs = lapOffset(partner, kinds);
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

/** Whether `ability` has its drone lift its owner on a jump made in the air. */
function lifts(ability: DroneAbility): boolean {
  switch (ability.kind) {
    case 'lift':
      return true;
    case 'repair':
      return false;
    default:
      return unknownKind(ability);
  }
}

/** Whether `ability` has its drone repair its owner. */
function repairs(ability: DroneAbility): boolean {
  switch (ability.kind) {
    case 'repair':
      return true;
    case 'lift':
      return false;
    default:
      return unknownKind(ability);
  }
}

/** Whether a drone of the kind `kind` can repair its owner: one of its abilities is `repair`. */
export function canRepair(kind: DroneKind): boolean {
  return kind.abilities.some(repairs);
}

/** Who the drones repair: their owner, where they are and how they fare. */
export interface Patient {
  /** Feet. */
  position: Vec3;
  /** How much health they have now. */
  health: number;
  /** All of the health their character has, as tuned now: no repair goes past it. */
  maxHealth: number;
  /** Whether they are up: no repair brings them back from down. */
  alive: boolean;
}

export interface RepairsOwnerParams {
  /** The drone's type, as the rules take it. */
  kind: DroneKind;
  patient: Patient;
}

/**
 * The middle of the owner's body, standing on `feet`: what a repair's range is measured to, and
 * what a shot coming at them is coming at (`lib/intercept.ts`).
 */
export function middleOf(feet: Vec3): Vec3 {
  return { x: feet.x, y: feet.y + PLAYER_SIZE.height / 2, z: feet.z };
}

/**
 * Whether `drone` repairs its owner (`patient`) now: its type can (`canRepair`) at a rate over 0,
 * and they are up, hurt (under their character's health) and within its `repairRange` of their
 * middle. The rules ask it of the drones as this step moved them (`squadRepair`); the drones' view
 * asks it of the state to light the ones at it (`DroneLook.repairing`).
 */
export function repairsOwner(drone: Drone, { kind, patient }: RepairsOwnerParams): boolean {
  const { repairRate, repairRange } = kind.tuning;
  const middle = middleOf(patient.position);
  const { position } = drone;

  return (
    canRepair(kind) &&
    repairRate > 0 &&
    patient.alive &&
    patient.health < patient.maxHealth &&
    Math.hypot(position.x - middle.x, position.y - middle.y, position.z - middle.z) <= repairRange
  );
}

export interface SquadRepairParams {
  /** Each type, by its id: a drone repairs at its own type's rate. */
  kinds: DroneKinds;
  patient: Patient;
  /** Seconds: the fixed step. */
  dt: number;
}

/**
 * How many points of health the squad gives back to its owner in a step of `dt`: each drone that
 * repairs them (`repairsOwner`) its type's `repairRate` for it, all added up. 0 with none. What
 * takes it to their health, and no further, is `repair` (`lib/vitals.ts`).
 */
export function squadRepair(
  drones: readonly Drone[],
  { kinds, patient, dt }: SquadRepairParams,
): number {
  return drones.reduce((points, drone) => {
    const kind = droneKindOf(kinds, drone.type);

    return repairsOwner(drone, { kind, patient }) ? points + kind.tuning.repairRate * dt : points;
  }, 0);
}

/** Whether a drone of the kind `kind` can lift its owner: one of its abilities is `lift`. */
export function canLift(kind: DroneKind): boolean {
  return kind.abilities.some(lifts);
}

interface LiftersOfParams {
  owner: DroneOwner;
  kinds: DroneKinds;
}

/**
 * The drones that lift the owner this step: none unless the owner is `lifted`, and only of a type
 * that can (`canLift`). The ones already at it stay at it; a lift that starts takes the two
 * lowest, which have nothing under them to cross on the way down (one drone alone lifts alone).
 */
function liftersOf(drones: readonly Drone[], { owner, kinds }: LiftersOfParams): readonly Drone[] {
  if (!owner.alive || !owner.lifted) {
    return [];
  }

  const able = drones.filter((drone) => canLift(droneKindOf(kinds, drone.type)));
  const lifting = able.filter((drone) => drone.lifting);

  return lifting.length > 0
    ? lifting
    : [...able].sort((a, b) => a.position.y - b.position.y || a.id - b.id).slice(0, 2);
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

/** A target a drone shoots at: its id, and the point to aim at. */
export interface DroneMark {
  id: number;
  aim: Vec3;
}

/** The nearest target within `range` of `from` with nothing solid in the way. */
function nearestTarget({ from, targets, blocks, range }: NearestTargetParams): DroneMark | null {
  let nearest: DroneMark | null = null;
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

export interface MarkParams {
  /** Where the drone is now. */
  from: Vec3;
  targets: readonly Target[];
  blocks: readonly Box[];
  /** Its type's settings: `nearest` reads its `range`. */
  tuning: DroneTuning;
}

/** What a drone at `from` shoots at, picked as `targeting` says: `null` with nothing to. */
export function markOf(
  targeting: DroneTargeting,
  { from, targets, blocks, tuning }: MarkParams,
): DroneMark | null {
  switch (targeting.kind) {
    case 'nearest':
      return nearestTarget({ from, targets, blocks, range: tuning.range });
    case 'none':
      return null;
    default:
      return unknownKind(targeting);
  }
}

/** Where a drone has flown in a step: how far round its lap it is, and its center. */
export interface DroneCourse {
  angle: number;
  position: Vec3;
}

export interface CourseParams {
  owner: DroneOwner;
  blocks: readonly Box[];
  /** Its type's settings: `orbit` reads its `orbitSpeed` and `orbitSize`. */
  tuning: DroneTuning;
  dt: number;
  /** How much of the way to its place it closes this step (`DRONE.follow`). */
  closing: number;
  /**
   * Its place among the squad's followers, from 0 (`followerRanks`): `follow` keeps to that spot
   * of `FOLLOW_SPOTS`. Nothing else reads it.
   */
  follower?: number;
}

/**
 * `orbit`: on round its lap, while its owner is up, at its route's pace times `orbitSpeed`, and a
 * `closing` share of the way to its place there, out at its route's radius times `orbitSize`.
 */
function orbit(drone: Drone, { owner, blocks, tuning, dt, closing }: CourseParams): DroneCourse {
  const route = routeOf(drone.id);
  const angle = owner.alive
    ? wrapAngle(drone.angle + route.speed * tuning.orbitSpeed * dt)
    : drone.angle;
  const place = placeOn(route, { angle, owner, blocks, size: tuning.orbitSize });

  return { angle, position: lerp(drone.position, place, closing) };
}

/** The spot the follower ranked `follower` keeps to (`FOLLOW_SPOTS`). */
function spotOf(follower: number): FollowSpot {
  return FOLLOW_SPOTS[follower % FOLLOW_SPOTS.length];
}

interface SpotPlaceParams {
  /** Where on its ring its place is now, as an angle round the owner. */
  angle: number;
  owner: DroneOwner;
  blocks: readonly Box[];
}

/**
 * Where a follower belongs, its place at `angle` on its spot's ring: out at the spot's radius, at
 * its height. Next to a block it tucks in over the owner's head rather than fly through, as an
 * orbiter does. Round an owner who is down it waits low, at `FOLLOW.restHeight`.
 */
function spotPlace(spot: FollowSpot, { angle, owner, blocks }: SpotPlaceParams): Vec3 {
  const { x, y, z } = owner.position;

  return reachable(
    overheadOf(owner.position),
    {
      x: x + Math.sin(angle) * spot.radius,
      y: y + (owner.alive ? spot.height : FOLLOW.restHeight),
      z: z + Math.cos(angle) * spot.radius,
    },
    blocks,
  );
}

/** Where on its ring a follower's spot is, round an owner facing `facing`. */
function spotAngle(spot: FollowSpot, facing: number): number {
  return wrapAngle(facing + spot.bearing);
}

/**
 * How far round its ring a follower's place turns this step toward `target`: a `closing` share
 * of the way, as anything closes on its place, but never faster than `FOLLOW.swing`. A half turn
 * goes one way, the same for every follower, so they turn together and never cross.
 */
interface SwingParams {
  dt: number;
  /** How much of the way it closes this step (`DRONE.follow`). */
  closing: number;
}

function swing(angle: number, target: number, { dt, closing }: SwingParams): number {
  const left = wrapAngle(target - angle);
  const way = Math.abs(left) > Math.PI - 1e-9 ? Math.PI : left;
  const most = FOLLOW.swing * dt;

  return wrapAngle(angle + Math.max(-most, Math.min(most, way * closing)));
}

/**
 * `follow`: its place swings round toward its spot (`swing`) while its owner is up, and it closes
 * a `closing` share of the way to it, as an orbiter does to its place on its lap: so it trails a
 * runner as they do. Down, it stops turning and sinks.
 */
function follow(
  drone: Drone,
  { owner, blocks, dt, closing, follower = 0 }: CourseParams,
): DroneCourse {
  const spot = spotOf(follower);
  const angle = owner.alive
    ? swing(drone.angle, spotAngle(spot, owner.facing), { dt, closing })
    : drone.angle;
  const place = spotPlace(spot, { angle, owner, blocks });

  return { angle, position: lerp(drone.position, place, closing) };
}

/** Where a drone flies in a step, as `movement` says. */
export function courseOf(drone: Drone, movement: DroneMovement, params: CourseParams): DroneCourse {
  switch (movement.kind) {
    case 'orbit':
      return orbit(drone, params);
    case 'follow':
      return follow(drone, params);
    default:
      return unknownKind(movement);
  }
}

/** Whether a drone that flies as `movement` says is a follower: it keeps to a spot, not a lap. */
function followsSpot(movement: DroneMovement): boolean {
  switch (movement.kind) {
    case 'follow':
      return true;
    case 'orbit':
      return false;
    default:
      return unknownKind(movement);
  }
}

/**
 * Each drone's place among the squad's followers, in lane order (the first follower 0, the next 1),
 * from each one's movement: the spot it keeps to (`FOLLOW_SPOTS`). An orbiter's is how many
 * followers are before it, and nothing reads it.
 */
function followerRanks(movements: readonly DroneMovement[]): number[] {
  let followers = 0;

  return movements.map((movement) => (followsSpot(movement) ? followers++ : followers));
}

/**
 * Whether another drone fired a moment ago: then it is not this one's turn. One that has never
 * fired (`sinceShot` `null`) never did.
 */
function someoneElseFired(drones: readonly Drone[], index: number, volleyGap: number): boolean {
  return drones.some(
    ({ sinceShot }, i) => i !== index && sinceShot !== null && sinceShot < volleyGap,
  );
}

/**
 * The squad `plan` says, each drone of its type, at its place round `owner` (their feet), ready to
 * fire.
 */
export function createDrones(owner: Vec3, facing: number, { types, kinds }: SquadPlan): Drone[] {
  const alive: DroneOwner = { position: owner, facing, alive: true, velocity: ZERO, lifted: false };
  const count = types.length;
  const kindOfEach = types.map((type) => droneKindOf(kinds, type));
  const ranks = followerRanks(kindOfEach.map(({ movement }) => movement));

  return types.map((type, id) => {
    const { place, angle } = startOf(kindOfEach[id], {
      id,
      count,
      owner: alive,
      follower: ranks[id],
    });

    return {
      id,
      type,
      position: place,
      angle,
      facing,
      target: null,
      sinceShot: null,
      lifting: false,
      ammo: FULL_AMMO,
    };
  });
}

interface StartOfParams {
  /** Its place in the squad. */
  id: number;
  /** How many drones the squad has. */
  count: number;
  /** Its owner, up, where they stand. */
  owner: DroneOwner;
  /** Its place among the squad's followers (`followerRanks`). */
  follower: number;
}

/** Where a drone starts, and the angle round its owner it starts at. */
interface DroneStart {
  place: Vec3;
  angle: number;
}

/**
 * Where a drone of the kind `kind` starts, as its `movement` says: an orbiter at its place on its
 * lap (those sharing a route spread evenly round it), a follower at its spot.
 */
function startOf(kind: DroneKind, { id, count, owner, follower }: StartOfParams): DroneStart {
  const { movement, tuning } = kind;

  switch (movement.kind) {
    case 'orbit': {
      const angle = slotAngle(id, count, startAngle(id));

      return {
        place: placeOn(routeOf(id), { angle, owner, blocks: [], size: tuning.orbitSize }),
        angle,
      };
    }
    case 'follow': {
      const spot = spotOf(follower);
      const angle = spotAngle(spot, owner.facing);

      return { place: spotPlace(spot, { angle, owner, blocks: [] }), angle };
    }
    default:
      return unknownKind(movement);
  }
}

/**
 * Make the squad the drones of `types` (each drone's type, in lane order). The drones that stay
 * keep where they are and how they are doing, taking the type their place now has (and, with
 * another type, its ammo whole); those that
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
      ? // One that takes another type starts with that type's ammo whole.
        { ...kept, type, angle, ammo: kept.type === type ? kept.ammo : FULL_AMMO }
      : {
          id,
          type,
          position: overheadOf(owner.position),
          angle,
          facing: owner.facing,
          target: null,
          sinceShot: null,
          lifting: false,
          ammo: FULL_AMMO,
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
  /** Each type, by its id: every drone flies, aims and fires as its own type's capabilities say. */
  kinds: DroneKinds;
  /** What the squad shares: the gap between turns. */
  squad: SquadTuning;
}

/** The drones after a step, and the shots they fired in it. */
export interface DronesStep {
  drones: Drone[];
  shots: DroneShot[];
}

/**
 * One fixed step for the squad, in a fixed order, each part for every drone before the next:
 *
 * 1. **Tasks**: what an ability has a drone do this step instead of fly its course: who lifts
 *    the owner (`liftersOf`).
 * 2. **Movement**: each flies its course (`courseOf`, its type's `movement`). One lifting goes
 *    under the owner's feet instead (`underFoot`): carried along with the owner and closing on it
 *    at `DRONE.rush`, so it is there within a few steps and stays under their soles however fast
 *    they rise. Its lap goes on meanwhile, so afterwards it flies back to where it would have been.
 * 3. **Targeting**: what each shoots at, from where it now is (`markOf`, its type's `targeting`).
 *    One lifting is busy: it holds fire, and looks the way the owner does.
 * 4. **Firing**: in lane order, each one whose type carries a weapon (`DroneKind.weapon`) and
 *    whose interval is up (its weapon's rate: `intervalOf`), or that has never fired (`sinceShot`
 *    `null`), when it is its turn. Each sees the drones before it as they are this step (one that
 *    fired has just fired) and those after it as they were, so two never fire at once. One with
 *    no weapon never fires, and aims all the same.
 *
 * Returns the shots fired this step (at most one with any volley gap: they take turns), for the
 * engine to launch.
 */
export function stepDrones(
  drones: readonly Drone[],
  { owner, targets, level, dt, kinds, squad }: StepDronesParams,
): DronesStep {
  const closing = 1 - Math.exp(-DRONE.follow * dt);
  const rushing = 1 - Math.exp(-DRONE.rush * dt);
  const kindOfEach = drones.map((drone) => droneKindOf(kinds, drone.type));
  const ranks = followerRanks(kindOfEach.map(({ movement }) => movement));

  // 1. Tasks.
  const lifters = liftersOf(drones, { owner, kinds });

  // 2. Movement.
  const moved = drones.map((drone, index): Drone => {
    const { tuning, movement } = kindOfEach[index];
    const course = courseOf(drone, movement, {
      owner,
      blocks: level.blocks,
      tuning,
      dt,
      closing,
      follower: ranks[index],
    });
    const lifting = lifters.includes(drone);
    const position = lifting
      ? rushUnder(drone, {
          owner,
          partner: lifters.find((other) => other !== drone),
          blocks: level.blocks,
          kinds,
          dt,
          share: rushing,
        })
      : course.position;

    return { ...drone, position, angle: course.angle, lifting };
  });

  // 3. Targeting.
  const marks = moved.map(({ position, lifting }, index) => {
    const { tuning, targeting } = kindOfEach[index];

    return owner.alive && !lifting
      ? markOf(targeting, { from: position, targets, blocks: level.blocks, tuning })
      : null;
  });

  // 4. Firing.
  const next: Drone[] = [...moved];
  const shots: DroneShot[] = [];

  for (const [index, drone] of moved.entries()) {
    const mark = marks[index];
    const { weapon } = kindOfEach[index];
    const { position } = drone;
    // Never fired, it stays so until it fires: ready, as soon as it has a mark and its turn.
    let sinceShot = drone.sinceShot === null ? null : drone.sinceShot + dt;

    if (
      mark &&
      weapon &&
      (sinceShot === null || sinceShot >= intervalOf(weapon.fire)) &&
      !someoneElseFired(next, index, squad.volleyGap)
    ) {
      shots.push({ origin: position, target: mark.aim, type: drone.type });
      sinceShot = 0;
    }

    next[index] = {
      ...drone,
      facing: mark
        ? Math.atan2(mark.aim.x - position.x, mark.aim.z - position.z)
        : wrapAngle(owner.facing),
      target: mark ? mark.id : null,
      sinceShot,
    };
  }

  return { drones: next, shots };
}
