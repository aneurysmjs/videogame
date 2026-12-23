import type { Target } from '@/modules/game/lib/enemies';
import { castRay } from '@/modules/game/lib/hitscan';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import type { Trigger } from '@/modules/game/lib/shooting';
import { dot, length, sub, unit } from '@/modules/game/lib/vec3';

/**
 * A shot charged, as pure functions: the trigger held fills a weapon's charge, and full, the weapon
 * fires by itself, once; let go of first, it fires nothing and starts again from empty. It is the
 * weapon's behaviour, kept apart from what the weapon fires, as a salvo is (`lib/salvo.ts`): the
 * step tells it whether the weapon may fire, and it says how far charged the weapon is and whether
 * it fires in this step (`stepCharge`). What the shot is stays the weapon's (a hitscan's, through
 * `stepShooting`), and so do its round, its cooldown and its reload (`fire`, `lib/weaponState.ts`).
 *
 * Its weapon fires on a `charge` (`lib/fire.ts`), as a salvo's does, and has a `charge` of its own
 * in place of a salvo (`fireProblems`). The two read the trigger the other way round: a salvo goes
 * as it is let go of, and a charge is called off by it.
 *
 * Charging, it may lock onto an enemy (`lockOn`): one in sight within its aim area round the
 * crosshair draws its laser, and its shot when it fires, to the middle of its body. Only the
 * laser and the shot go to it: the camera, and so her aim, stay where she put them.
 *
 * Time is the step's: the seconds charged are counted a step at a time and kept in the weapon's
 * record (`WeaponState.charge`), never a clock. Everything it decides comes from the trigger and
 * the record, so whoever runs the step (the page, or a server given the same trigger) charges and
 * fires the same.
 */

/** How a weapon's warning laser looks while it charges: its file's alone (colours are no sliders). */
export interface ChargeLaser {
  /** Its colour, `#rrggbb`: the beam, its glow and the spot where it lands. */
  color: string;
  /** Metres: how thick its core is drawn. Its glow is a few times wider. */
  width: number;
}

/** What makes a weapon fire on a charge, and how it shows it (`WeaponDefinition.charge`). */
export interface ChargeTuning {
  /** Seconds the trigger is held, from empty, for the weapon to fire. */
  duration: number;
  /**
   * Degrees round the crosshair in which it locks onto an enemy in sight (`lockOn`): its laser
   * and its shot go to the middle of that enemy's body. Higher locks from further off the
   * crosshair; 0, never.
   */
  aimArea: number;
  /**
   * The laser it shows while it charges, from its muzzle along her aim to the first thing there
   * (`GameState.charging`): her warning to whoever it is on, and what the enemies get out of the
   * way of. Its file's alone. None: it charges unseen.
   */
  laser?: ChargeLaser;
}

/** Every charge, by its weapon's id: only the weapons that fire on one. */
export type ChargeTunings = Record<string, ChargeTuning>;

/**
 * What of a weapon's charge the editor changes (`Tuning.charges`, its rows `TUNING_FIELDS.charges`):
 * how long it takes. Its laser is its file's alone.
 */
export const CHARGE_SETTINGS = [
  'duration',
  'aimArea',
] as const satisfies readonly (keyof ChargeTuning)[];

export type ChargeSettings = Pick<ChargeTuning, (typeof CHARGE_SETTINGS)[number]>;

/** Every weapon's charge as the editor changes it, by its id: only the weapons that fire on one. */
export type ChargeSettingTunings = Record<string, ChargeSettings>;

/** The settings the editor changes, of `charge`. */
export function chargeSettingsOf({ duration, aimArea }: ChargeTuning): ChargeSettings {
  return { duration, aimArea };
}

/**
 * Seconds charged under this short of its `duration` is full: counted a step at a time, a charge
 * of a whole number of steps would stop a hair short of it, and fire a step late (`countDown`'s
 * millionth, `lib/weaponState.ts`).
 */
const FULL_WITHIN = 1e-6;

/** How far `charged` seconds fill a charge of `tuning`, 0 to 1 (`null`, none: 0). */
export function chargeFilled(charged: number | null, { duration }: ChargeSettings): number {
  if (charged === null) {
    return 0;
  }

  return duration > 0 ? Math.min(1, Math.max(0, charged / duration)) : 1;
}

export interface StepChargeParams {
  /** How long it takes to fill, as tuned now. */
  tuning: ChargeSettings;
  /** The trigger for this step: released while she is down. */
  trigger: Trigger;
  /**
   * The weapon may fire now (its lifecycle's `canFire`): in her hand and up, with her up, not
   * reloading nor cooling down, with a round in it. Not, and nothing charges.
   */
  able: boolean;
  dt: number;
}

/** A charge after a step. */
export interface ChargeStep {
  /** Seconds charged now; `null`: it is not charging (it never began, was let go of, or fired). */
  charged: number | null;
  /** It came to full in this step: the weapon fires in it, once, and is empty again. */
  fires: boolean;
}

/** Nothing charging, and nothing fired. */
const UNCHARGED: ChargeStep = { charged: null, fires: false };

/**
 * A charge of `charged` seconds (`null`: none) one step on:
 *
 * - **It begins on a press**, while the weapon may fire: a trigger held through a cooldown or a
 *   reload begins none, and neither does a press while the weapon may not fire, which is lost. So
 *   after a shot a new press is needed, once the weapon is ready again.
 * - **It fills while the trigger is held**, by this step's seconds, its first step counted.
 * - **Full, it fires**: in the step it comes to its `duration`, once, and it is empty again. That
 *   step's trigger is not read: let go of in the very step it comes to full, it fires all the same
 *   (it was held as long as it took).
 * - **Let go of before**, it is called off: nothing fires, and the next press starts from empty.
 * - **The weapon no longer able to fire** (put away, she went down, it emptied) calls it off too,
 *   before anything fires.
 */
export function stepCharge(
  charged: number | null,
  { tuning, trigger, able, dt }: StepChargeParams,
): ChargeStep {
  if (!able || (charged === null && !trigger.pressed)) {
    return UNCHARGED;
  }

  const filled = (charged ?? 0) + dt;
  if (filled >= tuning.duration - FULL_WITHIN) {
    return { charged: null, fires: true };
  }

  return trigger.held ? { charged: filled, fires: false } : UNCHARGED;
}

/**
 * How much wider than its aim area a lock holds, once made: an enemy locked onto stays locked out
 * to this many times the area, so a lock at its edge does not flicker on and off, and is kept
 * over another nearer the crosshair.
 */
export const LOCK_HOLD = 1.5;

/** A ray from the camera through the crosshair: where she aims. */
export interface Sight {
  origin: Vec3;
  /** A unit vector. */
  direction: Vec3;
}

export interface LockOnParams {
  /** Where she aims: the camera's ray through the crosshair. */
  sight: Sight;
  /** Her weapon's muzzle: whom it locks onto is in sight of it. */
  muzzle: Vec3;
  /** Its aim area, in degrees round the crosshair (`ChargeTuning.aimArea`). */
  area: number;
  /** Metres from the muzzle it reaches (its hitscan's range). */
  range: number;
  /** What hides an enemy from it: the level's blocks. */
  blocks: readonly Box[];
  /** The enemies up, as they stand now. */
  targets: readonly Target[];
  /** Whom it was locked onto in the last step, if anyone: held onto while it may. */
  kept: number | null;
}

/** An enemy locked onto, and where its laser and its shot go: the middle of its body. */
export interface Lock {
  target: number;
  point: Vec3;
}

/** The middle of `box`. */
function middleOf({ min, max }: Box): Vec3 {
  return { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
}

/** Radians between `direction` (a unit vector) and the way to `toward`; `null` if it is no way. */
function angleTo(direction: Vec3, toward: Vec3): number | null {
  const way = unit(toward);

  return way && Math.acos(Math.min(1, Math.max(-1, dot(direction, way))));
}

/**
 * Whom a charging weapon locks onto, and where (`Lock`), or `null`:
 *
 * - **An enemy within its aim area**: the way from the camera to the middle of its body is within
 *   `area` degrees of where she aims, so the area is a circle round the crosshair on the screen,
 *   as wide whatever the enemy's distance.
 * - **In sight and in reach**: from the muzzle, a ray to that middle meets the enemy before any
 *   block, another enemy or the floor, within `range`. One behind cover is not locked onto.
 * - **The one locked onto holds**, out to `LOCK_HOLD` times the area, before any other; otherwise
 *   the one nearest the crosshair.
 * - **No area, no lock**: 0 locks onto nothing.
 */
export function lockOn({
  sight,
  muzzle,
  area,
  range,
  blocks,
  targets,
  kept,
}: LockOnParams): Lock | null {
  if (area <= 0) {
    return null;
  }

  let nearest: Lock | null = null;
  let nearestAngle = Infinity;
  for (const target of targets) {
    const point = middleOf(target);
    const angle = angleTo(sight.direction, sub(point, sight.origin));
    const within = ((target.id === kept ? area * LOCK_HOLD : area) * Math.PI) / 180;
    if (
      angle === null ||
      angle > within ||
      !inSight({ muzzle, point, target, range, blocks, targets })
    ) {
      continue;
    }
    if (target.id === kept) {
      return { target: target.id, point };
    }
    if (angle < nearestAngle) {
      nearest = { target: target.id, point };
      nearestAngle = angle;
    }
  }

  return nearest;
}

interface InSightParams {
  muzzle: Vec3;
  /** The middle of `target`'s body. */
  point: Vec3;
  target: Target;
  range: number;
  blocks: readonly Box[];
  targets: readonly Target[];
}

/** Whether a ray from the muzzle to `point` meets `target` first, within `range`. */
function inSight({ muzzle, point, target, range, blocks, targets }: InSightParams): boolean {
  const toward = sub(point, muzzle);
  const direction = unit(toward);
  if (!direction || length(toward) > range) {
    return false;
  }

  return castRay({ origin: muzzle, direction, far: range, blocks, targets })?.target === target.id;
}
