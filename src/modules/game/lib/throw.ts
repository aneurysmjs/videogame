import { type ArcFlight, flightAhead, GRENADE } from '@/modules/game/lib/grenades';
import { castRay } from '@/modules/game/lib/hitscan';
import type { Box, Level, Vec3 } from '@/modules/game/lib/level';
import { type Trigger, weaponPoseFor } from '@/modules/game/lib/shooting';
import { add, scale, unit } from '@/modules/game/lib/vec3';
import { type Hold, muzzleOf } from '@/modules/game/lib/weapon';

/**
 * A grenade thrown by hand, as pure functions, beside the charged salvo (`lib/salvo.ts`): the
 * trigger held aims it, and letting go of it throws it. It is the weapon's behaviour, kept apart
 * from what it throws: the step tells it whether the weapon may fire, and it says whether the
 * grenade is still in her hand, leaves it, or bursts there (`stepThrow`); the grenade itself is a
 * launcher's (`lib/grenades.ts`), and the physics engine flies it.
 *
 * Where it leaves from and how fast (`throwFrom`, `throwVelocity`) are worked out each step she
 * aims, and the arc she sees is that very throw's (`landingOf`), so the arc and the throw cannot
 * differ. How long she has held it is her weapon's record's (`WeaponState.charge`): a reload, a
 * switch and her going down call a throw off as they do a charge.
 */

/** What makes a weapon one she throws, and how. */
export interface ThrowTuning {
  /** Degrees over the crosshair's line that it leaves at. */
  loft: number;
  /**
   * Whether its fuse runs from the press (it cooks): it leaves with what is left, and one held too
   * long bursts in her hand. Not: its fuse runs from the throw. Its file's alone.
   */
  cook: boolean;
}

/** What of a throw the editor changes (`Tuning.throws`, its rows `TUNING_FIELDS.throws`). */
export const THROW_SETTINGS = ['loft'] as const satisfies readonly (keyof ThrowTuning)[];

export type ThrowSettings = Pick<ThrowTuning, (typeof THROW_SETTINGS)[number]>;

/** Every throw as the editor changes it, by its weapon's id: only the weapons she throws. */
export type ThrowSettingTunings = Record<string, ThrowSettings>;

/** The settings the editor changes, of a throw. */
export function throwSettingsOf({ loft }: ThrowTuning): ThrowSettings {
  return { loft };
}

export const THROW = {
  /** Degrees over level a throw leaves at, at most: lofted past straight up, it would go back. */
  steepest: 89,
  /** Seconds of fuse under this left are none: counted a step at a time, it stops a hair over 0. */
  spent: 1e-6,
} as const;

export interface StepThrowParams {
  /** Whether its fuse runs from the press (`ThrowTuning.cook`), and how long it is. */
  cook: boolean;
  fuse: number;
  /** The trigger for this step: released while she is down. */
  trigger: Trigger;
  /**
   * The weapon may fire now (its lifecycle's `canFire`), and the physics engine is in: with her up,
   * not reloading, switching nor waiting for its rate, with a round in it. Not, and nothing is aimed.
   */
  able: boolean;
  dt: number;
}

/** What becomes of the grenade in a step: she still holds it (or none), throws it, or it bursts. */
export interface ThrowStep {
  /** Seconds she has held it, aiming; `null`: she aims none (never began, called off, or gone). */
  held: number | null;
  /** The seconds left on its fuse as it leaves her hand in this step; `null`: it does not. */
  thrown: number | null;
  /** Its fuse ran out in her hand in this step: it bursts there. */
  bursts: boolean;
}

/** Nothing aimed, and nothing thrown. */
const NO_THROW: ThrowStep = { held: null, thrown: null, bursts: false };

/**
 * A throw held `before` seconds (`null`: none) one step on:
 *
 * - **It begins on a press**, while the weapon may fire: a press while it may not is lost, and a
 *   trigger held through a wait begins none. So a second throw takes a second press.
 * - **Held, she aims**, for as long as she likes.
 * - **Let go of** (`Trigger.released`), it is thrown in that step.
 * - **The button taken away** (Escape, another window: not held, and not let go of) calls it off,
 *   and so does the weapon no longer able to fire: nothing is thrown, nothing spent.
 * - **Cooking**, its fuse runs from the step of the press, as a thrown one's does from the step it
 *   is thrown in: it leaves with what is left, and bursts at the same moment wherever it is. The
 *   step it would run out in, still in her hand, it bursts there.
 */
export function stepThrow(
  before: number | null,
  { cook, fuse, trigger, able, dt }: StepThrowParams,
): ThrowStep {
  if (!able || (before === null && !trigger.pressed)) {
    return NO_THROW;
  }

  const held = before === null ? 0 : before + dt;
  const left = cook ? fuse - held : fuse;
  if (trigger.released && !trigger.held) {
    return { held: null, thrown: Math.max(0, left), bursts: false };
  }
  if (!trigger.held) {
    return NO_THROW;
  }

  return cook && left - dt < THROW.spent
    ? { held: null, thrown: null, bursts: true }
    : { held, thrown: null, bursts: false };
}

/** How much of its fuse a grenade held `held` seconds has burnt, 0 to 1: none, unless it cooks. */
export function cookedShare(held: number, { cook, fuse }: CookedShareParams): number {
  return cook && fuse > 0 ? Math.min(1, held / fuse) : 0;
}

export type CookedShareParams = Pick<StepThrowParams, 'cook' | 'fuse'>;

/**
 * `direction` (a unit vector) turned up by `loft` degrees, the same way over the floor, and never
 * past `THROW.steepest`. Straight up or down, it has no way over the floor, and stays as it is.
 */
export function lofted(direction: Vec3, loft: number): Vec3 {
  const ahead = unit({ ...direction, y: 0 });
  if (!ahead) {
    return direction;
  }
  const level = Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
  const steepest = (THROW.steepest * Math.PI) / 180;
  const up = Math.min(steepest, level + (loft * Math.PI) / 180);

  return { ...scale(ahead, Math.cos(up)), y: Math.sin(up) };
}

export interface ThrowVelocityParams {
  /** The way it is thrown (`lofted`): a unit vector. */
  direction: Vec3;
  /** Metres a second it is thrown at: its weapon's speed. */
  speed: number;
  /** How fast she is going: it carries off `inherit` of it, over the floor. */
  going: Vec3;
  inherit: number;
}

/** The velocity a throw leaves her hand with. */
export function throwVelocity({ direction, speed, going, inherit }: ThrowVelocityParams): Vec3 {
  return add(scale(direction, speed), { x: going.x, y: 0, z: going.z }, inherit);
}

export interface ThrowFromParams {
  /** Where she stands, and how she holds the grenade: it is at the end of the hold. */
  feet: Vec3;
  hold: Hold;
  /** The way it is thrown (`lofted`). */
  direction: Vec3;
  /** Metres: the ball it is. */
  radius: number;
  /** What her hand may be up against. */
  blocks: readonly Box[];
}

/** Where a throw leaves from, and what her hand is held toward as she aims. */
export interface ThrowOrigin {
  from: Vec3;
  /** A point along the throw: the grenade is drawn held toward it. */
  aim: Vec3;
}

/**
 * Where a throw that way leaves her hand: where the grenade is drawn in it. Up against a wall, on
 * her side of it: her arm reaches further than she stands off it, and a grenade made past it, or
 * in it, would be thrown through it.
 */
export function throwFrom({ feet, hold, direction, radius, blocks }: ThrowFromParams): ThrowOrigin {
  const shoulder = { ...feet, y: feet.y + hold.height };
  const aim = add(shoulder, direction, GRENADE.aimAlong);
  const pose = weaponPoseFor(feet, aim, hold);
  const wall = castRay({
    origin: pose.pivot,
    direction: pose.direction,
    far: hold.length + radius,
    blocks,
  });

  return {
    from: wall
      ? add(pose.pivot, pose.direction, Math.max(0, wall.distance - radius))
      : muzzleOf(pose, hold),
    aim,
  };
}

export interface LandingOfParams {
  from: Vec3;
  velocity: Vec3;
  /** Metres a second², down. */
  gravity: number;
  /** Metres: the ball it is. */
  radius: number;
  /** Seconds it flies at most: its fuse. */
  seconds: number;
  level: Pick<Level, 'halfExtent' | 'blocks'>;
  /** The people it may meet on its way, as the step has them. */
  targets: readonly Box[];
}

/**
 * The flight of a throw up to the first thing the ball touches: the floor, a block, someone, or the
 * map's edge (or as far as its fuse lasts). The physics engine flies the grenade: this says where it
 * first lands, within a few centimetres. What it does then, bouncing and rolling, is not predicted.
 */
export function landingOf({ level, targets, ...flight }: LandingOfParams): ArcFlight {
  return flightAhead({
    ...flight,
    halfExtent: level.halfExtent,
    blocks: [...level.blocks, ...targets],
  });
}
