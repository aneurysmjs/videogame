import { PHYSICS } from '@/modules/game/lib/bodies';
import type { Vec3 } from '@/modules/game/lib/level';
import { ROCKET, type RocketBallistics, rocketImpulse } from '@/modules/game/lib/rockets';
import { add, facingAlong, length, scale, sub, unit } from '@/modules/game/lib/vec3';

/**
 * A rocket's flight worked out ahead, as plain data plus pure functions. Where one fired a way
 * goes (`predictFlight`) is the flight the physics engine's world gives it (its motor and the air
 * as `rocketImpulse` says, the world's gravity on it, its nose held into its flight), in open air
 * with nothing in its way. From it come the launcher's sight (`sightedTarget`: where to point the
 * tube so that the rocket, falling as it flies, passes through the point aimed at, as a rocketeer
 * allows for the drop) and how long a rocket takes to get somewhere (`flightTime`), to lead a
 * target by.
 */

export const SIGHT = {
  /** How many times the sight is worked out again, raised by what it missed by, at most. */
  tries: 6,
  /** Metres: a path that passes this near the point is on it. */
  close: 0.01,
  /** Metres over the floor: a point nearer than this is above or below the tube, and no drop is allowed for. */
  near: 0.5,
  /** Seconds: no flight is worked out further than this (one that never gets to its range). */
  longest: 10,
} as const;

export interface PredictFlightParams {
  from: Vec3;
  /** Which way it leaves the tube: a unit vector. */
  direction: Vec3;
}

/**
 * Where a rocket of `ballistics` fired from `from` along `direction` is at the end of each of the
 * world's steps, until its range runs out (or it has fallen past the map): what the world would
 * do with it in open air. Pushed as the rules push it, then pulled down by the world's gravity
 * over the step, as the world's solver does it: in as many substeps as it has iterations, each
 * pulling it, then moving it at its speed then.
 */
export function predictFlight(
  ballistics: RocketBallistics,
  { from, direction }: PredictFlightParams,
): Vec3[] {
  const { speed, launcher } = ballistics;
  const dt = PHYSICS.timestep;
  const fall = PHYSICS.gravity * launcher.gravityScale * dt;
  // How much of a step's fall in speed its place falls by, over the step: in `s` substeps,
  // (1 + 2 + … + s) / s² of it.
  const substeps = PHYSICS.solverIterations;
  const sunk = (fall * (substeps + 1)) / (2 * substeps);
  const steps = Math.ceil(SIGHT.longest / dt);
  const path: Vec3[] = [];
  let position = from;
  let velocity = scale(direction, speed);
  let flown = 0;

  for (let n = 0; n < steps && flown < launcher.range && position.y >= ROCKET.lost; n++) {
    // Its fins hold its nose into its flight.
    const nose = facingAlong(unit(velocity) ?? direction);
    const impulse = rocketImpulse(
      { orientation: nose, velocity, age: n * dt },
      { definition: ballistics, dt },
    );
    const pushed = add(velocity, impulse, 1 / launcher.mass);
    velocity = add(pushed, { x: 0, y: -fall, z: 0 });
    const next = add(position, add(pushed, { x: 0, y: -sunk, z: 0 }), dt);
    flown += length(sub(next, position));
    position = next;
    path.push(position);
  }

  return path;
}

/** How far over the floor a path got toward a point, and how high it was there. */
interface Reached {
  along: number;
  height: number;
}

interface ReachedParams {
  origin: Vec3;
  /** The way to the point over the floor: a unit vector, its `y` 0. */
  way: Vec3;
  /** How far the point is over the floor. */
  flat: number;
}

/**
 * Where `path`, from `origin`, comes `flat` metres over the floor along `way`, and how high it is
 * there: or, if it ends before it does, how far it got and how high it ended.
 */
function reached(path: readonly Vec3[], { origin, way, flat }: ReachedParams): Reached {
  let last: Reached = { along: 0, height: origin.y };

  for (const point of path) {
    const along = (point.x - origin.x) * way.x + (point.z - origin.z) * way.z;
    if (along >= flat) {
      const share = along > last.along ? (flat - last.along) / (along - last.along) : 1;

      return { along: flat, height: last.height + (point.y - last.height) * share };
    }
    last = { along, height: point.y };
  }

  return last;
}

export interface SightParams {
  /** Where it leaves the tube. */
  origin: Vec3;
  /** What it is aimed at. */
  target: Vec3;
}

/**
 * Where to point the tube so that a rocket of `ballistics` from `origin` passes through `target`:
 * the target raised by what the rocket falls on the way (lowered, should it climb). Worked out
 * from its flight (`predictFlight`), raised by what it missed by and worked out again until it is
 * on it. A target past its range is allowed for as far as it goes: it bursts on the line to it.
 * One right above or below the tube is aimed at as it is.
 */
export function sightedTarget(ballistics: RocketBallistics, { origin, target }: SightParams): Vec3 {
  const flat = Math.hypot(target.x - origin.x, target.z - origin.z);
  if (flat < SIGHT.near) {
    return target;
  }

  const way = { x: (target.x - origin.x) / flat, y: 0, z: (target.z - origin.z) / flat };
  let aim = target;
  for (let n = 0; n < SIGHT.tries; n++) {
    const direction = unit(sub(aim, origin)) ?? way;
    const got = reached(predictFlight(ballistics, { from: origin, direction }), {
      origin,
      way,
      flat,
    });
    if (got.along <= 0) {
      return aim;
    }
    // The line to the target, as far as it got: raising the aim raises its path there by as much,
    // a share of the way out.
    const line = origin.y + ((target.y - origin.y) * got.along) / flat;
    const miss = line - got.height;
    if (Math.abs(miss) < SIGHT.close) {
      return aim;
    }
    aim = { ...aim, y: aim.y + (miss * flat) / got.along };
  }

  return aim;
}

/**
 * Seconds a rocket of `ballistics` takes to fly `distance` metres along its way: coasting out of
 * the tube, faster once its motor lights. As far as its range at most: past it, the time to it.
 */
export function flightTime(ballistics: RocketBallistics, distance: number): number {
  // Straight on: its sight sends it so that it comes down on the line it was aimed along.
  const level = { ...ballistics, launcher: { ...ballistics.launcher, gravityScale: 0 } };
  const path = predictFlight(level, {
    from: { x: 0, y: 0, z: 0 },
    direction: { x: 1, y: 0, z: 0 },
  });
  const dt = PHYSICS.timestep;
  let last = 0;

  for (const [index, { x }] of path.entries()) {
    if (x >= distance) {
      return (index + (x > last ? (distance - last) / (x - last) : 1)) * dt;
    }
    last = x;
  }

  return path.length * dt;
}

/** Metres a second a rocket of `ballistics` goes on average over `distance`: what to lead by. */
export function averageSpeed(ballistics: RocketBallistics, distance: number): number {
  const time = flightTime(ballistics, distance);

  return time > 0 ? distance / time : ballistics.speed;
}
