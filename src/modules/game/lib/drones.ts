import type { Target } from '@/modules/game/lib/enemies';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { wrapAngle } from '@/modules/game/lib/orbit';
import { clearLine, rayEntersBox } from '@/modules/game/lib/ray';
import type { Shot } from '@/modules/game/lib/shooting';

/**
 * The player's drones as plain data plus pure functions. No three.js: the engine steps them at
 * the fixed physics rate and draws what they hold.
 *
 * Each drone flies its own lap round its owner (`DRONE_ROUTES`) and eases toward its place on it,
 * so the four never move in step and trail a little when the owner runs, but are always close by.
 * A drone shoots the nearest enemy within `range` that it has a clear line to. They take turns:
 * one shot at a time, `volleyGap` apart, so an enemy walking into range meets a steady patter
 * rather than a volley.
 */

export interface Drone {
  /** Its index in `DRONE_ROUTES`: which lap it flies. */
  id: number;
  /** Its center. */
  position: Vec3;
  /** Where it is on its lap, as an angle round the owner (0 = the +z side). */
  angle: number;
  /** Which way it looks, as a yaw (0 = +z): at its target, or wherever the owner looks. */
  facing: number;
  /** The id of the enemy it is shooting at, or `null` with none in reach. */
  target: number | null;
  /** Seconds until it can fire again. */
  cooldown: number;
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
}

export const DRONE = {
  /** Its body: for drawing, and for keeping it out of blocks. */
  radius: 0.2,
  /**
   * How hard it closes on its place, per second. At the player's full speed it trails about
   * `speed / follow` = 0.75 units behind: enough to feel like it is flying, never left behind.
   */
  follow: 8,
  /**
   * It shoots enemies this close to it. A little under the distance enemies like to fight from
   * (`ENEMY.farRange`, measured from the player), on purpose: against an enemy holding back only
   * the drones passing on its side reach it, and all four join in once the player closes in. So
   * the drones always help, and the player's own weapon still matters.
   */
  range: 11,
  /** Seconds between one drone's shots. */
  fireInterval: 2.4,
  /** After any drone fires, seconds before another may: they take turns. */
  volleyGap: 0.6,
  /** As fast as the player's shots: a strafing enemy has moved less than its own width. */
  shotSpeed: 60,
  /** A shot that misses is gone after this long (18 units), not off across the map. */
  shotLifetime: 0.3,
  /** Room kept between its body and a block. */
  clearance: 0.08,
  /**
   * A point over the owner's head, above their feet. A drone whose place is behind a block tucks
   * in toward this point, so it never ends up inside the owner or the block.
   */
  overhead: 2.2,
  /** How high above the owner's feet the drones wait while the owner is down. */
  restHeight: 0.35,
} as const;

/**
 * One route per drone. The radii are at least half a unit apart, more than a drone is wide, so
 * two drones can cross paths without ever touching, whatever their heights.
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

/**
 * Where a drone belongs at `angle` on its route: out at its radius, rising and falling as it goes
 * round. Next to a block it tucks in over the owner's head rather than fly through. Round an
 * owner who is down it waits low, at `restHeight`.
 */
function placeOn(
  route: DroneRoute,
  angle: number,
  owner: DroneOwner,
  blocks: readonly Box[],
): Vec3 {
  const { x, y, z } = owner.position;
  const height = owner.alive
    ? route.height + Math.sin(angle * route.waves) * route.rise
    : DRONE.restHeight;

  return reachable(
    { x, y: y + DRONE.overhead, z },
    {
      x: x + Math.sin(angle) * route.radius,
      y: y + height,
      z: z + Math.cos(angle) * route.radius,
    },
    blocks,
  );
}

/** The nearest target within range of `from` with nothing solid in the way. */
function nearestTarget(
  from: Vec3,
  targets: readonly Target[],
  blocks: readonly Box[],
): { id: number; aim: Vec3 } | null {
  let nearest: { id: number; aim: Vec3 } | null = null;
  let nearestDistance = Infinity;

  for (const target of targets) {
    const aim = centerOf(target);
    const distance = Math.hypot(aim.x - from.x, aim.y - from.y, aim.z - from.z);

    if (distance <= DRONE.range && distance < nearestDistance && clearLine(from, aim, blocks)) {
      nearest = { id: target.id, aim };
      nearestDistance = distance;
    }
  }

  return nearest;
}

/** Whether another drone fired a moment ago: then it is not this one's turn. */
function someoneElseFired(drones: readonly Drone[], index: number): boolean {
  return drones.some(
    (other, i) => i !== index && other.cooldown > DRONE.fireInterval - DRONE.volleyGap,
  );
}

/** One drone per route, spread evenly round `owner` (their feet), ready to fire. */
export function createDrones(owner: Vec3, facing = 0): Drone[] {
  return DRONE_ROUTES.map((route, id) => {
    const angle = wrapAngle((id / DRONE_ROUTES.length) * Math.PI * 2);

    return {
      id,
      position: placeOn(route, angle, { position: owner, facing, alive: true }, []),
      angle,
      facing,
      target: null,
      cooldown: 0,
    };
  });
}

/**
 * One fixed step for every drone: it flies on round its owner, closes on its place, and shoots
 * the nearest enemy in reach when it is its turn. Returns the shots fired this step (at most one:
 * they take turns), for the engine to launch.
 */
export function stepDrones(
  drones: readonly Drone[],
  owner: DroneOwner,
  targets: readonly Target[],
  level: Colliders,
  dt: number,
): { drones: Drone[]; shots: Shot[] } {
  const next: Drone[] = [...drones];
  const shots: Shot[] = [];
  const closing = 1 - Math.exp(-DRONE.follow * dt);

  for (const [index, drone] of drones.entries()) {
    const route = DRONE_ROUTES[drone.id];
    const angle = owner.alive ? wrapAngle(drone.angle + route.speed * dt) : drone.angle;
    const place = placeOn(route, angle, owner, level.blocks);
    const position = {
      x: drone.position.x + (place.x - drone.position.x) * closing,
      y: drone.position.y + (place.y - drone.position.y) * closing,
      z: drone.position.z + (place.z - drone.position.z) * closing,
    };

    const mark = owner.alive ? nearestTarget(position, targets, level.blocks) : null;
    let cooldown = Math.max(0, drone.cooldown - dt);

    // Each drone sees the others as they already are this step, so two never fire at once.
    if (mark && cooldown === 0 && !someoneElseFired(next, index)) {
      shots.push({ origin: position, target: mark.aim });
      cooldown = DRONE.fireInterval;
    }

    next[index] = {
      ...drone,
      position,
      angle,
      facing: mark
        ? Math.atan2(mark.aim.x - position.x, mark.aim.z - position.z)
        : wrapAngle(owner.facing),
      target: mark ? mark.id : null,
      cooldown,
    };
  }

  return { drones: next, shots };
}
