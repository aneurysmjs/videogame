import { add, scale, sub, UP, unit } from '@/modules/game/lib/vec3';
import type { WeaponPose } from '@/modules/game/lib/weapon';

/**
 * A weapon's recoil, as pure functions. It is only seen: the weapon kicks back in her hands and
 * its muzzle tips up (on game time, as the weapon is drawn), and the view tips up (on real time,
 * as the camera goes, through the camera the frame is drawn from, as a blast's shake does). No
 * rule reads it: the aim stays on the crosshair, the next shot goes where it is, and nothing
 * already fired moves. Both come back by `settle`, so the weapon is drawn where the rules have
 * it again before the next shot (`hold.test.ts`).
 */

/** How a weapon kicks as it fires. */
export interface RecoilTuning {
  /** Metres the weapon jumps back along its barrel. */
  kick: number;
  /** Degrees its muzzle tips up. */
  climb: number;
  /** Degrees the view tips up. */
  view: number;
  /** Seconds for the weapon and the view to come back. */
  settle: number;
}

/** Every weapon's recoil, by its id: only the weapons that have one. */
export type RecoilTunings = Record<string, RecoilTuning>;

/**
 * How much of a kick is left `since` seconds after the shot: all of it at once (a shot is
 * sudden), easing back to none by `settle`.
 */
export function kickLeft(since: number, settle: number): number {
  if (since < 0 || settle <= 0 || since >= settle) {
    return 0;
  }

  const left = 1 - since / settle;

  return left * left;
}

/** How far a weapon is kicked now: back along its barrel, and its muzzle tipped up. */
export interface Kick {
  /** Metres. */
  back: number;
  /** Radians. */
  climb: number;
}

export const NO_KICK: Kick = { back: 0, climb: 0 };

/** How far a weapon with `recoil` is kicked `since` seconds after its shot. */
export function kickOf(recoil: RecoilTuning, since: number): Kick {
  const left = kickLeft(since, recoil.settle);

  return left === 0
    ? NO_KICK
    : { back: recoil.kick * left, climb: ((recoil.climb * Math.PI) / 180) * left };
}

/** Radians the view is tipped up `since` real seconds after a shot of a weapon with `recoil`. */
export function viewKickOf(recoil: RecoilTuning, since: number): number {
  return ((recoil.view * Math.PI) / 180) * kickLeft(since, recoil.settle);
}

/**
 * A weapon held as `pose`, kicked: its held end back along its barrel, its barrel turned up
 * (toward the sky, square to the barrel) about it. A barrel pointing straight up or down is only
 * pushed back.
 */
export function kickedPose(pose: WeaponPose, { back, climb }: Kick): WeaponPose {
  if (back === 0 && climb === 0) {
    return pose;
  }

  const along = pose.direction;
  const pivot = add(pose.pivot, along, -back);
  const up = unit(sub(UP, scale(along, along.y)));

  if (!up || climb === 0) {
    return { pivot, direction: along };
  }

  return {
    pivot,
    direction: unit(add(scale(along, Math.cos(climb)), up, Math.sin(climb))) ?? along,
  };
}
