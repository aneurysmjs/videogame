import { chance } from '@/modules/game/lib/hash';
import type { Vec3 } from '@/modules/game/lib/level';
import { length } from '@/modules/game/lib/vec3';

/**
 * A grenade's smoke trail, as pure functions: where along its way it leaves a puff, and how a
 * puff looks as it ages. The view keeps the puffs (a pool of a few dozen) and draws them.
 *
 * A puff is left every `TRAIL.spacing` metres it goes while it flies fast (`trails`), so a slow
 * grenade leaves few and one rolling or at rest none, whatever the frame rate. Each grows, rises a
 * little and fades over `TRAIL.lasts`; once its grenade is gone (burst, or lost), its puffs fade
 * out in `TRAIL.goes`, so the trail goes with it.
 */
export const TRAIL = {
  /** Metres a grenade goes between two puffs. */
  spacing: 0.4,
  /** The most puffs left in one frame: a long frame leaves no more. */
  most: 8,
  /** It leaves a trail only going faster than this, metres a second: in flight, not rolling. */
  slowest: 5,
  /** Seconds a puff lasts. */
  lasts: 0.6,
  /** Seconds the puffs of a grenade that is gone take to fade out. */
  goes: 0.15,
  /** Across, metres, as it is left and at its end. */
  size: { from: 0.14, to: 0.42 },
  /** How solid it is at most. */
  opacity: 0.35,
  /** Metres it rises over its life. */
  rise: 0.15,
} as const;

/** Where puffs are left along a way, and what is carried to the next. */
export interface Drops {
  /** Metres from the way's start of each puff left on it. */
  at: number[];
  /** Metres gone since the last puff, at the way's end. */
  carry: number;
}

/**
 * The puffs left going `travelled` metres, `carry` metres since the last: one every
 * `TRAIL.spacing`, at most `TRAIL.most`.
 */
export function dropsAlong(travelled: number, carry: number): Drops {
  const at: number[] = [];
  let next = TRAIL.spacing - carry;

  while (next <= travelled && at.length < TRAIL.most) {
    at.push(next);
    next += TRAIL.spacing;
  }
  if (at.length === 0) {
    return { at, carry: carry + travelled };
  }

  return { at, carry: at.length < TRAIL.most ? travelled - (next - TRAIL.spacing) : 0 };
}

/** Whether a grenade going at `velocity` leaves a trail: only flying fast. */
export function trails(velocity: Vec3): boolean {
  return length(velocity) > TRAIL.slowest;
}

export interface TrailPuffParams {
  /** Seconds since it was left. */
  age: number;
  /** Its own number: puffs differ by it. */
  seed: number;
  /** Seconds since its grenade went, or `null` while it is there. */
  goneFor: number | null;
}

/** A puff of the trail, as it is drawn. */
export interface PuffLook {
  /** Across, metres. */
  size: number;
  opacity: number;
  /** Metres above where it was left. */
  rise: number;
}

/** How a puff looks `age` seconds after it was left, or `null` once it has faded out. */
export function trailPuff({ age, seed, goneFor }: TrailPuffParams): PuffLook | null {
  const going = goneFor === null ? 1 : 1 - goneFor / TRAIL.goes;

  if (age >= TRAIL.lasts || going <= 0) {
    return null;
  }

  const t = age / TRAIL.lasts;
  // Some puffs a little bigger than others, so the trail is not a row of beads.
  const own = 0.8 + 0.4 * chance([seed]);

  return {
    size: own * (TRAIL.size.from + (TRAIL.size.to - TRAIL.size.from) * Math.sqrt(t)),
    opacity: TRAIL.opacity * Math.min(1, age / 0.05) * (1 - t) * going,
    rise: TRAIL.rise * t,
  };
}
