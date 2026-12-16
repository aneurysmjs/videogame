import type { Target } from '@/modules/game/lib/enemies';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { rayEntersBox } from '@/modules/game/lib/ray';
import { add, unit } from '@/modules/game/lib/vec3';
import { aimWeapon, type Hold, muzzleOf, type WeaponTuning } from '@/modules/game/lib/weapon';
import type { WeaponState } from '@/modules/game/lib/weaponState';

/**
 * Shooting as plain data plus pure functions: aiming, firing, projectiles flying and hitting.
 * No three.js: the engine works out the camera ray through the crosshair, calls these at the fixed
 * physics step, and draws whatever `Flight` her shots are in.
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
 * The player's shooting: how far her shots go is hers; how fast they fly is her weapon's
 * (`WeaponTuning.speed`), and how fast it fires its `fire.rate`, whichever she carries.
 */
export const SHOOTING = {
  /** How far one of her shots that hits nothing flies before it is gone: past the map's edge. */
  reach: 90,
  impactLifetime: 0.3,
  /** How far away the aim can find a target when the crosshair is on open sky. */
  maxRange: 120,
} as const;

export const EMPTY_FLIGHT: Flight = { projectiles: [], impacts: [], nextId: 1 };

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
  let nearest: number = SHOOTING.maxRange;

  for (const block of [...level.blocks, ...targets]) {
    const hit = rayEntersBox(origin, direction, block);

    if (hit !== null && hit >= minDistance && hit < nearest) {
      nearest = hit;
    }
  }

  if (direction.y < 0) {
    const floor = -origin.y / direction.y;

    if (floor >= minDistance && floor < nearest) {
      nearest = floor;
    }
  }

  return add(origin, direction, nearest);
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
 * The muzzle for the player standing at `feet` and shooting at `target`: the end of their weapon
 * (their `hold`, from `content/player.json`), held in front of wherever they aim (they turn to
 * face the shot) and pointed straight at the target.
 */
export function muzzleFor(feet: Vec3, target: Vec3, hold: Hold): Vec3 {
  const dx = target.x - feet.x;
  const dz = target.z - feet.z;
  const facing = Math.hypot(dx, dz) > 1e-6 ? Math.atan2(dx, dz) : 0;

  return muzzleOf(aimWeapon({ feet, facing, target, hold }), hold);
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
  let nearest = Infinity;
  let hitTarget: number | null = null;

  for (const block of level.blocks) {
    const hit = rayEntersBox(projectile.position, direction, block);

    if (hit !== null && hit <= travel && hit < nearest) {
      nearest = hit;
    }
  }

  for (const target of targets) {
    const hit = rayEntersBox(projectile.position, direction, target);

    if (hit !== null && hit <= travel && hit < nearest) {
      nearest = hit;
      hitTarget = target.id;
    }
  }

  if (direction.y < 0) {
    const floor = -projectile.position.y / direction.y;

    if (floor <= travel && floor < nearest) {
      nearest = Math.max(0, floor);
      hitTarget = null;
    }
  }

  return nearest === Infinity
    ? null
    : { position: add(projectile.position, direction, nearest), target: hitTarget };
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

export interface StepShootingParams {
  /**
   * Her gun as it is now (`lib/weaponState.ts`): its cooldown, already counted down for this step
   * (`coolDown`), and a press kept for when it is ready.
   */
  gun: WeaponState;
  trigger: Trigger;
  shot: Shot | null;
  level: Colliders;
  dt: number;
  /** What her weapon's shots do: how fast they fly. */
  weapon: WeaponTuning;
  /** The fewest seconds from one shot to the next: what her weapon's fire rate leaves. */
  interval: number;
  targets?: readonly Target[];
}

/** Seconds one of the player's shots flies before it is gone: `SHOOTING.reach` at its speed. */
export function shotLifetime(weapon: WeaponTuning): number {
  return SHOOTING.reach / weapon.speed;
}

/**
 * The shooting after a step: her shots in flight, her gun as it left it, the shot's direction if it
 * fired, and the ids of the targets hit.
 */
export interface ShootingStep extends FlightStep<Flight> {
  /** Her gun after it: waiting its interval if it fired, a press kept for later or spent. */
  gun: WeaponState;
  fired: Vec3 | null;
}

/**
 * One fixed step of shooting: what is in flight moves (`stepFlight`), then her gun fires if the
 * trigger asks and it is ready, its shot at the `weapon`'s speed. Holding the button fires every
 * `interval`; a click is never lost, even one shorter than a step or one made while cooling
 * down. Its cooldown is counted down before, with her other weapons' (`coolDown`): here it is only
 * read, and set again as it fires. Returns the shot's direction when it fired, and the ids of the
 * targets hit.
 */
export function stepShooting(
  flight: Flight,
  { gun, trigger, shot, level, dt, weapon, interval, targets = [] }: StepShootingParams,
): ShootingStep {
  const flown = stepFlight(flight, { level, dt, targets, lifetime: shotLifetime(weapon) });
  let next = flown.state;
  let { cooldown } = gun;
  let pending = gun.pending || trigger.pressed;
  let fired: Vec3 | null = null;

  if ((trigger.held || pending) && cooldown === 0 && shot) {
    const launched = launch(next, shot, weapon.speed);

    if (launched.direction) {
      next = launched.state;
      cooldown = interval;
      pending = false;
      fired = launched.direction;
    }
  }

  const same = cooldown === gun.cooldown && pending === gun.pending;

  return {
    state: next,
    gun: same ? gun : { ...gun, cooldown, pending },
    fired,
    hits: flown.hits,
  };
}
