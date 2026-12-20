import { chance } from '@/modules/game/lib/hash';
import type { Vec3 } from '@/modules/game/lib/level';
import { length } from '@/modules/game/lib/vec3';

/**
 * A smoke trail, as pure functions: where along its way it leaves a puff, and how a puff looks as
 * it ages. The view keeps the puffs (a pool of a few dozen) and draws them.
 *
 * A grenade's (`TRAIL`): a puff is left every `TRAIL.spacing` metres it goes while it flies fast
 * (`trails`), so a slow grenade leaves few and one rolling or at rest none, whatever the frame
 * rate. Each grows, rises a little and fades over `TRAIL.lasts`; once its grenade is gone (burst,
 * or lost), its puffs fade out in `TRAIL.goes`, so the trail goes with it.
 *
 * A rocket's (`ROCKET_TRAIL`): left the same way while its motor burns, thicker, and lingering
 * where it was left after the rocket has gone, as a motor's smoke does.
 */

/** How a trail is left and looks: a grenade's, or a rocket's. */
export interface TrailStyle {
  /** Metres between two puffs. */
  spacing: number;
  /** The most puffs left in one frame: a long frame leaves no more. */
  most: number;
  /** Seconds a puff lasts. */
  lasts: number;
  /** Across, metres, as it is left and at its end. */
  size: { from: number; to: number };
  /** How solid it is at most. */
  opacity: number;
  /** Metres it rises over its life. */
  rise: number;
}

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

/** A rocket's trail: its motor's smoke, thick and lingering. */
export const ROCKET_TRAIL = {
  spacing: 0.35,
  most: 12,
  lasts: 1.8,
  size: { from: 0.4, to: 1 },
  opacity: 0.4,
  rise: 0.35,
} as const satisfies TrailStyle;

/** Where puffs are left along a way, and what is carried to the next. */
export interface Drops {
  /** Metres from the way's start of each puff left on it. */
  at: number[];
  /** Metres gone since the last puff, at the way's end. */
  carry: number;
}

/**
 * The puffs left going `travelled` metres, `carry` metres since the last: one every
 * `style.spacing`, at most `style.most`. A grenade's, unless another style is given.
 */
export function dropsAlong(travelled: number, carry: number, style: TrailStyle = TRAIL): Drops {
  const { spacing, most } = style;
  const at: number[] = [];
  let next = spacing - carry;

  while (next <= travelled && at.length < most) {
    at.push(next);
    next += spacing;
  }
  if (at.length === 0) {
    return { at, carry: carry + travelled };
  }

  return { at, carry: at.length < most ? travelled - (next - spacing) : 0 };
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
  /** Seconds since its grenade went, or `null` while it is there (a rocket's: always). */
  goneFor: number | null;
  /** A grenade's, unless another is given. */
  style?: TrailStyle;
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
export function trailPuff({ age, seed, goneFor, style = TRAIL }: TrailPuffParams): PuffLook | null {
  const going = goneFor === null ? 1 : 1 - goneFor / TRAIL.goes;

  if (age >= style.lasts || going <= 0) {
    return null;
  }

  const t = age / style.lasts;
  // Some puffs a little bigger than others, so the trail is not a row of beads.
  const own = 0.8 + 0.4 * chance([seed]);

  return {
    size: own * (style.size.from + (style.size.to - style.size.from) * Math.sqrt(t)),
    opacity: style.opacity * Math.min(1, age / 0.05) * (1 - t) * going,
    rise: style.rise * t,
  };
}
