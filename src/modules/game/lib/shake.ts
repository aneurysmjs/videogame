import { chance } from '@/modules/game/lib/hash';
import type { Vec3 } from '@/modules/game/lib/level';
import { length, sub } from '@/modules/game/lib/vec3';

/**
 * The camera shaking as a blast goes off near her, as pure functions. It is the camera's, so it
 * goes by real time, as the camera does: it is as quick in slow motion, and dies away while the
 * game is paused rather than holding the view tilted.
 *
 * A blast adds to how shaken the view is (`Shake.trauma`, at most 1), as much as it is felt where
 * she is (`feltAt`: all of it within its radius, nothing from `SHAKE.reach` radii off), and that
 * dies away in `SHAKE.settles` seconds. The view turns by at most the camera's `shake` (degrees),
 * times the trauma squared (a blast far off barely moves it), along a smooth noise.
 *
 * It only ever turns what is drawn: the aim is the camera's own, never shaken (`createGame`).
 */
export const SHAKE = {
  /** A blast is felt out to this many of its radii from it: a bigger one from further off. */
  reach: 3,
  /** Seconds a full shake takes to die away. */
  settles: 0.5,
  /** How quickly the view jerks about, times a second. */
  rate: 14,
  /** How far it rolls about the view's middle, of how far it turns. */
  roll: 0.5,
} as const;

/** How shaken the view is now. */
export interface Shake {
  /** 0, still, to 1, as shaken as it gets. */
  trauma: number;
  /** Real seconds it has run: where along its noise it is. */
  time: number;
}

export const STILL: Shake = { trauma: 0, time: 0 };

/** How much of a blast of `radius` is felt `distance` from it: 1 within its radius, 0 from `SHAKE.reach` radii off. */
export function feltAt(distance: number, radius: number): number {
  if (radius <= 0) {
    return 0;
  }

  const past = (distance - radius) / ((SHAKE.reach - 1) * radius);
  const left = 1 - Math.min(1, Math.max(0, past));

  return left * left;
}

export interface JoltParams {
  /** Where the blast went off. */
  at: Vec3;
  radius: number;
  /** Where she is. */
  from: Vec3;
}

/** The view shaken by a blast at `at`, as much as it is felt from `from`. */
export function jolt(shake: Shake, { at, radius, from }: JoltParams): Shake {
  return { ...shake, trauma: Math.min(1, shake.trauma + feltAt(length(sub(from, at)), radius)) };
}

/** The view `real` seconds on: its shaking dies away. */
export function settle(shake: Shake, real: number): Shake {
  if (shake.trauma <= 0) {
    return STILL;
  }

  return {
    trauma: Math.max(0, shake.trauma - real / SHAKE.settles),
    time: shake.time + real,
  };
}

/** How far the view is turned by the shake, radians: about its sides, its up, and its middle. */
export interface ShakeTurn {
  pitch: number;
  yaw: number;
  roll: number;
}

export const UNSHAKEN: ShakeTurn = { pitch: 0, yaw: 0, roll: 0 };

/** A smooth noise in [-1, 1] along `time`: rolled at each tick of `SHAKE.rate`, eased between. */
function noise(time: number, axis: number): number {
  const at = time * SHAKE.rate;
  const tick = Math.floor(at);
  const t = at - tick;
  const eased = t * t * (3 - 2 * t);
  const from = chance([axis, tick]) * 2 - 1;
  const to = chance([axis, tick + 1]) * 2 - 1;

  return from + (to - from) * eased;
}

/** How far `shake` turns the view, `strength` degrees at most (the camera's `shake`). */
export function shakeTurn(shake: Shake, strength: number): ShakeTurn {
  if (shake.trauma <= 0 || strength <= 0) {
    return UNSHAKEN;
  }

  const most = ((strength * Math.PI) / 180) * shake.trauma * shake.trauma;

  return {
    pitch: most * noise(shake.time, 1),
    yaw: most * noise(shake.time, 2),
    roll: most * SHAKE.roll * noise(shake.time, 3),
  };
}
