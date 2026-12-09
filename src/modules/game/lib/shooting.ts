import type { Level, Vec3 } from '@/modules/game/lib/level';
import { rayEntersBox } from '@/modules/game/lib/ray';

/**
 * Shooting as plain data plus pure functions: aiming, firing, projectiles flying and hitting.
 * No three.js: the engine works out the camera ray through the cursor, calls these at the fixed
 * physics step, and draws whatever `ShootingState` holds.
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

export interface ShootingState {
  projectiles: readonly Projectile[];
  impacts: readonly Impact[];
  /** Seconds until the weapon can fire again. */
  cooldown: number;
  /** A click that came while cooling down: it fires as soon as the weapon is ready. */
  pending: boolean;
  nextId: number;
}

/** The trigger for one step: is the button held, and was it pressed since the last step? */
export interface Trigger {
  held: boolean;
  pressed: boolean;
}

/** A shot to take: from the muzzle toward the aimed-at point. */
export interface Shot {
  origin: Vec3;
  target: Vec3;
}

export const SHOOTING = {
  projectileSpeed: 60,
  /** Seconds between shots while the button is held: about 8 per second. */
  fireInterval: 0.12,
  /** A projectile that hits nothing is gone after this long (90 units: past the map's edge). */
  projectileLifetime: 1.5,
  impactLifetime: 0.3,
  /** How far away the aim can find a target when the cursor points at open sky. */
  maxRange: 120,
  /** The muzzle: chest height, a little in front of the character, toward the target. */
  muzzleHeight: 1.25,
  muzzleForward: 0.5,
} as const;

export const INITIAL_SHOOTING: ShootingState = {
  projectiles: [],
  impacts: [],
  cooldown: 0,
  pending: false,
  nextId: 1,
};

function add(a: Vec3, b: Vec3, scale = 1): Vec3 {
  return { x: a.x + b.x * scale, y: a.y + b.y * scale, z: a.z + b.z * scale };
}

function normalize(v: Vec3): Vec3 | null {
  const length = Math.hypot(v.x, v.y, v.z);

  return length < 1e-6 ? null : { x: v.x / length, y: v.y / length, z: v.z / length };
}

/**
 * Where on a ray (unit `direction`) the first thing it hits is: a block or the floor, no closer
 * than `minDistance` and no further than `SHOOTING.maxRange`.
 *
 * Used for the camera ray through the cursor, with `minDistance` = the camera's distance to the
 * character, so the aim lands on what is *beyond* the character. Otherwise pointing low could
 * pick the ground between the camera and the character, and you'd shoot backwards.
 */
export function aimPoint(origin: Vec3, direction: Vec3, level: Level, minDistance: number): Vec3 {
  let nearest: number = SHOOTING.maxRange;

  for (const block of level.blocks) {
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

/** The muzzle for a character standing at `feet` and shooting at `target`. */
export function muzzleFor(feet: Vec3, target: Vec3): Vec3 {
  const flat = normalize({ x: target.x - feet.x, y: 0, z: target.z - feet.z }) ?? {
    x: 0,
    y: 0,
    z: 0,
  };

  return {
    x: feet.x + flat.x * SHOOTING.muzzleForward,
    y: feet.y + SHOOTING.muzzleHeight,
    z: feet.z + flat.z * SHOOTING.muzzleForward,
  };
}

/**
 * Move one projectile along its path for `dt`. Returns where it hit something (a block or the
 * floor) if it did; a swept test, so even a fast projectile can't pass through a thin block.
 */
function sweep(projectile: Projectile, level: Level, dt: number): Vec3 | null {
  const direction = normalize(projectile.velocity);

  if (!direction) {
    return null;
  }

  const travel =
    Math.hypot(projectile.velocity.x, projectile.velocity.y, projectile.velocity.z) * dt;
  let nearest = Infinity;

  for (const block of level.blocks) {
    const hit = rayEntersBox(projectile.position, direction, block);

    if (hit !== null && hit <= travel && hit < nearest) {
      nearest = hit;
    }
  }

  if (direction.y < 0) {
    const floor = -projectile.position.y / direction.y;

    if (floor <= travel && floor < nearest) {
      nearest = Math.max(0, floor);
    }
  }

  return nearest === Infinity ? null : add(projectile.position, direction, nearest);
}

/**
 * One fixed step of shooting: age and move what is in flight, turn hits into impacts, then fire if
 * the trigger asks and the weapon is ready. Holding the button fires every `fireInterval`; a click
 * is never lost, even one shorter than a step or one made while cooling down. Returns the shot's
 * direction when it fired, so the engine can turn the character to face it.
 */
export function stepShooting(
  state: ShootingState,
  { trigger, shot }: { trigger: Trigger; shot: Shot | null },
  level: Level,
  dt: number,
): { state: ShootingState; fired: Vec3 | null } {
  let nextId = state.nextId;
  const impacts: Impact[] = state.impacts
    .map((impact) => ({ ...impact, age: impact.age + dt }))
    .filter((impact) => impact.age < SHOOTING.impactLifetime);
  const projectiles: Projectile[] = [];

  for (const projectile of state.projectiles) {
    const hit = sweep(projectile, level, dt);

    if (hit) {
      impacts.push({ id: nextId++, position: hit, age: 0 });
      continue;
    }

    const age = projectile.age + dt;

    if (age < SHOOTING.projectileLifetime) {
      projectiles.push({
        ...projectile,
        position: add(projectile.position, projectile.velocity, dt),
        age,
      });
    }
  }

  let cooldown = Math.max(0, state.cooldown - dt);
  let pending = state.pending || trigger.pressed;
  let fired: Vec3 | null = null;

  if ((trigger.held || pending) && cooldown === 0 && shot) {
    const direction = normalize({
      x: shot.target.x - shot.origin.x,
      y: shot.target.y - shot.origin.y,
      z: shot.target.z - shot.origin.z,
    });

    if (direction) {
      projectiles.push({
        id: nextId++,
        position: shot.origin,
        velocity: {
          x: direction.x * SHOOTING.projectileSpeed,
          y: direction.y * SHOOTING.projectileSpeed,
          z: direction.z * SHOOTING.projectileSpeed,
        },
        age: 0,
      });
      cooldown = SHOOTING.fireInterval;
      pending = false;
      fired = direction;
    }
  }

  return { state: { projectiles, impacts, cooldown, pending, nextId }, fired };
}
