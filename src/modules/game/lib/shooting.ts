import type { Target } from '@/modules/game/lib/enemies';
import { castRay, type HitscanTuning, type RayHit } from '@/modules/game/lib/hitscan';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { add, sub, unit } from '@/modules/game/lib/vec3';
import {
  aimWeapon,
  type Hold,
  muzzleOf,
  type WeaponPose,
  type WeaponTuning,
} from '@/modules/game/lib/weapon';

/**
 * Shooting as plain data plus pure functions: aiming, firing, projectiles flying and hitting, and
 * a hitscan gun's shot hitting at once. No three.js: the engine works out the camera ray through
 * the crosshair, calls these at the fixed physics step, and draws her `Shots` (what is in flight,
 * the impacts, the tracers) and the enemies' and drones' `Flight`s. Every line through the level
 * is the hitscan engine's (`castRay`, `lib/hitscan.ts`).
 */

export interface Projectile {
  id: number;
  position: Vec3;
  /** Units per second; constant (no gravity: these are tracers, not grenades). */
  velocity: Vec3;
  age: number;
}

/** Where a projectile hit something, kept briefly so the engine can draw a flash. */
export interface Impact {
  id: number;
  position: Vec3;
  age: number;
}

/** Projectiles in flight and the impacts they left: the player's shots, or the enemies' bolts. */
export interface Flight {
  projectiles: readonly Projectile[];
  impacts: readonly Impact[];
  nextId: number;
}

/**
 * A shot that hit at once (a hitscan gun's), as it is drawn for a moment: from the muzzle it left
 * to what it hit, or as far as it reaches. Its hit was the step's when it was fired: this is only
 * looked at (`engine/tracers.ts`), and no rule reads it.
 */
export interface Tracer {
  id: number;
  from: Vec3;
  to: Vec3;
  /** Seconds since it was fired. */
  age: number;
}

/**
 * Her shots: those in flight (a gun with no hitscan's), the impacts every one of them left, and
 * the tracers of those that hit at once.
 */
export interface Shots extends Flight {
  tracers: readonly Tracer[];
}

/** The trigger for one step: is the button held, and was it pressed since the last step? */
export interface Trigger {
  held: boolean;
  pressed: boolean;
  /**
   * The player let go of the button since the last step: what sends a charged salvo
   * (`lib/salvo.ts`). Not set when the game took the button away (the mouse let go of, the focus
   * lost): the button is then just no longer held, and a charge is called off.
   */
  released?: boolean;
}

/** A shot to take: from the muzzle toward the aimed-at point. */
export interface Shot {
  origin: Vec3;
  target: Vec3;
}

/**
 * The player's shooting: how far her flying shots go is hers; how fast they fly is her weapon's
 * (`WeaponTuning.speed`), how far a hitscan gun's shot reaches its own (`HitscanTuning.range`),
 * and how fast it fires its `fire.rate`, whichever she carries.
 */
export const SHOOTING = {
  /**
   * How far one of her shots that hits nothing flies before it is gone, from a gun with no
   * hitscan (a hitscan gun's reaches its `range`): past the map's edge.
   */
  reach: 90,
  impactLifetime: 0.3,
  /**
   * Seconds a hitscan shot's tracer is kept to be drawn: it runs from the muzzle to what the shot
   * hit within it (`engine/tracers.ts`).
   */
  tracerLifetime: 0.08,
  /** How far away the aim can find a target when the crosshair is on open sky. */
  maxRange: 120,
} as const;

export const EMPTY_FLIGHT: Flight = { projectiles: [], impacts: [], nextId: 1 };

export const EMPTY_SHOTS: Shots = { ...EMPTY_FLIGHT, tracers: [] };

export interface AimPointParams {
  origin: Vec3;
  direction: Vec3;
  level: Colliders;
  minDistance: number;
  targets?: readonly Box[];
}

/**
 * Where on a ray (unit `direction`) the first thing it hits is: a block, a target or the floor, no
 * closer than `minDistance` and no further than `SHOOTING.maxRange`.
 *
 * Used for the camera ray through the crosshair, with `minDistance` = the camera's distance to
 * the point it turns about, so the aim lands on what is *beyond* the character. Otherwise pointing low could
 * pick the ground between the camera and the character, and you'd shoot backwards.
 */
export function aimPoint({
  origin,
  direction,
  level,
  minDistance,
  targets = [],
}: AimPointParams): Vec3 {
  const hit = castRay({
    origin,
    direction,
    near: minDistance,
    far: SHOOTING.maxRange,
    // Aiming hits no one: an enemy is only something the crosshair is on, as a block is.
    blocks: [...level.blocks, ...targets],
  });

  return hit ? hit.point : add(origin, direction, SHOOTING.maxRange);
}

/**
 * How a kind of projectile looks (the player's thin yellow tracers, the enemies' fat bolts): data,
 * from its definition (`content/`), drawn by `engine/shots.ts`.
 */
export interface ShotStyle {
  color: string;
  impactColor: string;
  /** Thickness and length of the projectile. */
  width: number;
  length: number;
  impactSize: number;
}

/**
 * How the player standing at `feet` and shooting at `target` holds their weapon (their `hold`):
 * from where it turns, held in front of wherever they aim (they turn to face the shot), pointed
 * straight at the target.
 */
export function weaponPoseFor(feet: Vec3, target: Vec3, hold: Hold): WeaponPose {
  const dx = target.x - feet.x;
  const dz = target.z - feet.z;
  const facing = Math.hypot(dx, dz) > 1e-6 ? Math.atan2(dx, dz) : 0;

  return aimWeapon({ feet, facing, target, hold });
}

/**
 * The muzzle for the player standing at `feet` and shooting at `target`: the end of their weapon
 * (their `hold`, from `content/characters/<id>.json`), held as `weaponPoseFor` says.
 */
export function muzzleFor(feet: Vec3, target: Vec3, hold: Hold): Vec3 {
  return muzzleOf(weaponPoseFor(feet, target, hold), hold);
}

export interface SweepParams {
  level: Colliders;
  targets: readonly Target[];
  dt: number;
}

/** Where a projectile hit something, and which target (`null`: a block or the floor). */
export interface SweepHit {
  position: Vec3;
  target: number | null;
}

/**
 * Move one projectile along its path for `dt`. Returns where it hit something (a block, a target
 * or the floor) if it did, and which target if it was one; a swept test, so even a fast
 * projectile can't pass through a thin block or a target.
 */
export function sweepProjectile(
  projectile: Pick<Projectile, 'position' | 'velocity'>,
  { level, targets, dt }: SweepParams,
): SweepHit | null {
  const direction = unit(projectile.velocity);

  if (!direction) {
    return null;
  }

  const travel =
    Math.hypot(projectile.velocity.x, projectile.velocity.y, projectile.velocity.z) * dt;
  // What it would hit if it were there at once: its step's travel is its range.
  const hit = castRay({
    origin: projectile.position,
    direction,
    far: travel,
    blocks: level.blocks,
    targets,
  });

  return hit && { position: hit.point, target: hit.target };
}

export interface StepFlightParams {
  level: Colliders;
  dt: number;
  targets?: readonly Target[];
  /** Seconds a projectile that hits nothing flies before it is gone. */
  lifetime: number;
}

/** A flight after a step, and the ids of the targets hit in it. */
export interface FlightStep<S extends Flight> {
  state: S;
  hits: number[];
}

/**
 * One fixed step of flight: impacts age, projectiles move, and those that hit a block, a target or
 * the floor become impacts. Returns the ids of the targets hit (one per projectile, so a target hit
 * twice is listed twice). Projectiles older than `lifetime` are dropped.
 */
export function stepFlight<S extends Flight>(
  state: S,
  { level, dt, targets = [], lifetime }: StepFlightParams,
): FlightStep<S> {
  let nextId = state.nextId;
  const impacts: Impact[] = state.impacts
    .map((impact) => ({ ...impact, age: impact.age + dt }))
    .filter((impact) => impact.age < SHOOTING.impactLifetime);
  const projectiles: Projectile[] = [];
  const hits: number[] = [];

  for (const projectile of state.projectiles) {
    const hit = sweepProjectile(projectile, { level, targets, dt });

    if (hit) {
      impacts.push({ id: nextId++, position: hit.position, age: 0 });
      if (hit.target !== null) {
        hits.push(hit.target);
      }
      continue;
    }

    const age = projectile.age + dt;

    if (age < lifetime) {
      projectiles.push({
        ...projectile,
        position: add(projectile.position, projectile.velocity, dt),
        age,
      });
    }
  }

  return { state: { ...state, projectiles, impacts, nextId }, hits };
}

/** A flight with the projectile launched, and the direction it went (`null`: none was). */
export interface Launched<S extends Flight> {
  state: S;
  direction: Vec3 | null;
}

/** Send a projectile from `shot.origin` toward `shot.target` at `speed`. */
export function launch<S extends Flight>(state: S, shot: Shot, speed: number): Launched<S> {
  const direction = unit({
    x: shot.target.x - shot.origin.x,
    y: shot.target.y - shot.origin.y,
    z: shot.target.z - shot.origin.z,
  });

  if (!direction) {
    return { state, direction: null };
  }

  const projectile: Projectile = {
    id: state.nextId,
    position: shot.origin,
    velocity: { x: direction.x * speed, y: direction.y * speed, z: direction.z * speed },
    age: 0,
  };

  return {
    state: { ...state, projectiles: [...state.projectiles, projectile], nextId: state.nextId + 1 },
    direction,
  };
}

export interface FireHitscanParams {
  /** How far it reaches. */
  hitscan: HitscanTuning;
  level: Colliders;
  /** Who it can hit: the enemies up. */
  targets: readonly Target[];
}

/** Her shots with a hitscan shot fired, its direction (`null`: none was), and who it hit. */
export interface Scanned {
  state: Shots;
  direction: Vec3 | null;
  hits: number[];
}

/** The line a hitscan shot takes: which way, what it meets first, and where it ends. */
export interface ScanLine {
  /** A unit vector, from the muzzle toward what was aimed at. */
  direction: Vec3;
  /** The first block, target or floor on it within its range; `null`: none. */
  hit: RayHit | null;
  /** Where it ends: what it met, or the end of its range. */
  to: Vec3;
}

/**
 * The line a hitscan shot fired as `shot` takes (`castRay`): from its muzzle toward what it is aimed
 * at, to the first block, target or floor within its `range`. `null` for a shot that points
 * nowhere. Her shot is fired along it (`fireHitscan`), and a charging weapon's warning laser is
 * shown along it (`GameState.charging`), so the laser is where the shot would go.
 */
export function scanLine(
  shot: Shot,
  { hitscan, level, targets }: FireHitscanParams,
): ScanLine | null {
  const direction = unit(sub(shot.target, shot.origin));

  if (!direction) {
    return null;
  }

  const hit = castRay({
    origin: shot.origin,
    direction,
    far: hitscan.range,
    blocks: level.blocks,
    targets,
  });

  return { direction, hit, to: hit ? hit.point : add(shot.origin, direction, hitscan.range) };
}

/**
 * Fire a hitscan shot: from `shot.origin` toward `shot.target`, it hits the first block, target or
 * floor on its way within its `range`, at once (`scanLine`). It leaves a tracer from the muzzle to
 * what it hit (or to its range: nothing hit) and, on something, an impact. Returns the target hit,
 * if one was. A shot that points nowhere is not fired.
 */
export function fireHitscan(
  state: Shots,
  shot: Shot,
  { hitscan, level, targets }: FireHitscanParams,
): Scanned {
  const line = scanLine(shot, { hitscan, level, targets });

  if (!line) {
    return { state, direction: null, hits: [] };
  }

  const { direction, hit } = line;
  const tracer: Tracer = {
    id: state.nextId,
    from: shot.origin,
    to: line.to,
    age: 0,
  };

  return {
    state: {
      ...state,
      tracers: [...state.tracers, tracer],
      impacts: hit
        ? [...state.impacts, { id: state.nextId + 1, position: hit.point, age: 0 }]
        : state.impacts,
      nextId: state.nextId + (hit ? 2 : 1),
    },
    direction,
    hits: hit && hit.target !== null ? [hit.target] : [],
  };
}

/** Seconds one of the player's shots flies before it is gone: `SHOOTING.reach` at its speed. */
export function shotLifetime(weapon: WeaponTuning): number {
  return SHOOTING.reach / weapon.speed;
}

export interface FlyShotsParams {
  level: Colliders;
  dt: number;
  /** What her gun's shots do: how fast those that fly fly. */
  weapon: WeaponTuning;
  targets?: readonly Target[];
}

/**
 * One fixed step of her gun's shots in flight: they move (`stepFlight`), and the tracers age. Once
 * a step, whatever her gun fires in it (`fireShot`). Gives the ids of the targets hit.
 */
export function flyShots(
  shots: Shots,
  { level, dt, weapon, targets = [] }: FlyShotsParams,
): FlightStep<Shots> {
  const flown = stepFlight(shots, { level, dt, targets, lifetime: shotLifetime(weapon) });

  return {
    state: {
      ...flown.state,
      tracers: flown.state.tracers
        .map((tracer) => ({ ...tracer, age: tracer.age + dt }))
        .filter((tracer) => tracer.age < SHOOTING.tracerLifetime),
    },
    hits: flown.hits,
  };
}

export interface FireShotParams {
  level: Colliders;
  /** What her gun's shots do: how fast those that fly fly. */
  weapon: WeaponTuning;
  /**
   * How far the shot reaches if it hits at once (the gun in her hand has a hitscan); `null`: it
   * flies, at the weapon's speed.
   */
  hitscan?: HitscanTuning | null;
  targets?: readonly Target[];
}

/** Her shots with one fired: its direction (`null`: none was), and whom it hit at once. */
export interface ShotFired extends FlightStep<Shots> {
  fired: Vec3 | null;
}

/**
 * Her gun fires `shot`: at once with a `hitscan` (`fireHitscan`), else flying at the `weapon`'s
 * speed from the next step on. Given only when the trigger asks for one and her gun may fire: when,
 * and what firing does to its cooldown, its shots kept and its magazine, are the firing engine's
 * and its lifecycle's (`pullTrigger`, `lib/fire.ts`; `canFire`, `fire`, `lib/weaponState.ts`), not
 * this. A shot that points nowhere is not fired.
 */
export function fireShot(
  shots: Shots,
  shot: Shot,
  { level, weapon, hitscan = null, targets = [] }: FireShotParams,
): ShotFired {
  if (hitscan) {
    const scanned = fireHitscan(shots, shot, { hitscan, level, targets });

    return { state: scanned.state, fired: scanned.direction, hits: scanned.hits };
  }

  const launched = launch(shots, shot, weapon.speed);

  return { state: launched.state, fired: launched.direction, hits: [] };
}
