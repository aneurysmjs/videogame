import { chance } from '@/modules/game/lib/hash';
import type { Heat } from '@/modules/game/lib/heat';

/**
 * How a weapon's heat is seen, as pure functions: drawing only, no rule reads it. Its muzzle glows
 * as it heats past `HEAT_LOOK.glow.from`, brightest at full, so the heat building shows before it
 * locks; overheated, it smokes. It vents a burst of smoke as it overheats, then smokes on, as much
 * as it is still hot: thick at first, thinning out as it cools, and none once it fires again. Each
 * puff leaves the muzzle small and pale, then grows, rises, curls aside and darkens as it fades.
 *
 * A view (`engine/heatView.ts`) keeps the puffs and draws them, and the glow, at the muzzle of the
 * weapon in her hand. Its time is the game's: slowed with it, still while it is paused.
 */
export const HEAT_LOOK = {
  glow: {
    /** The heat it begins to glow at, 0 to 1: brighter from there up to full. */
    from: 0.45,
  },
  smoke: {
    /** Puffs a second overheated at full heat: fewer as it cools, as many times fewer as it is. */
    rate: 30,
    /** Puffs at once as it overheats. */
    burst: 10,
    /** The most puffs in one frame besides the burst: a long frame leaves no more. */
    most: 6,
    /** Seconds a puff lasts. */
    lasts: 1.8,
    /** Across, metres, as it leaves the muzzle and at its end. */
    size: { from: 0.08, to: 0.55 },
    /** How solid it is at most, left at full heat. */
    opacity: 0.5,
    /** How solid it is at most left as the weapon is all but cold, as a share of `opacity`. */
    thinnest: 0.35,
    /** Metres it rises over its life: each puff its own, so a burst spreads into a plume. */
    rise: { least: 0.55, most: 1.1 },
    /** Metres it wanders aside at most over its life, and how far it turns as it does (radians). */
    drift: 0.45,
    curl: 1.5,
    /** Metres about the muzzle it leaves from. */
    spread: 0.05,
  },
} as const;

/** Puffs owed this close under a whole one are one: sums of a frame's share fall a hair short. */
const NEAR = 1e-9;

export interface SmokeDueParams {
  /** The weapon's heat now: `null`, cold. */
  heat: Heat | null;
  /** Whether it was overheated as the last puffs were left: overheating now vents a burst. */
  was: boolean;
  /** Puffs owed from before, less than one each. */
  carry: number;
  /** Seconds since. */
  elapsed: number;
}

/** How many puffs to leave now, and what is owed to the next frame. */
export interface SmokeDue {
  count: number;
  carry: number;
}

/**
 * The puffs a weapon at `heat` leaves over `elapsed` seconds: none unless it is overheated; a
 * burst as it overheats, then `HEAT_LOOK.smoke.rate` a second times its heat, at most `most` in a
 * frame, whatever the frame rate.
 */
export function smokeDue({ heat, was, carry, elapsed }: SmokeDueParams): SmokeDue {
  const { rate, burst, most } = HEAT_LOOK.smoke;

  if (!heat?.overheated) {
    return { count: 0, carry: 0 };
  }

  const owed = carry + rate * heat.level * elapsed;
  const count = Math.min(Math.floor(owed + NEAR), most);

  return {
    count: count + (was ? 0 : burst),
    carry: count < most ? Math.max(0, owed - count) : 0,
  };
}

export interface HeatPuffParams {
  /** Seconds since it was left. */
  age: number;
  /** Its own number: puffs differ by it. */
  seed: number;
  /** The weapon's heat as it was left, 0 to 1: a cooler one leaves a thinner puff. */
  heat: number;
}

/** A puff of a weapon's smoke, as it is drawn. */
export interface HeatPuffLook {
  /** Across, metres. */
  size: number;
  opacity: number;
  /** Metres above where it was left. */
  rise: number;
  /** Metres aside from where it was left, along x and along z. */
  x: number;
  z: number;
  /** How far it is through its life, 0 to 1: pale as it leaves, dark as it goes. */
  age: number;
}

/** How a puff looks `age` seconds after it was left, or `null` once it has faded out. */
export function heatPuff({ age, seed, heat }: HeatPuffParams): HeatPuffLook | null {
  const { lasts, size, opacity, thinnest, rise, drift, curl } = HEAT_LOOK.smoke;

  if (age >= lasts) {
    return null;
  }

  const t = age / lasts;
  // Some puffs bigger than others, each wandering off its own way, so it is no column of beads.
  const own = 0.75 + 0.5 * chance([seed]);
  const away = drift * (0.4 + 0.6 * chance([seed, 1])) * t;
  const turn = Math.PI * 2 * chance([seed, 2]) + curl * t;
  const climb = rise.least + (rise.most - rise.least) * chance([seed, 3]);

  return {
    size: own * (size.from + (size.to - size.from) * Math.sqrt(t)),
    opacity:
      opacity * (thinnest + (1 - thinnest) * heat) * Math.min(1, age / 0.08) * (1 - t) ** 1.5,
    // Quick out of the muzzle, slowing as it cools.
    rise: climb * (1 - (1 - t) ** 2),
    x: Math.cos(turn) * away,
    z: Math.sin(turn) * away,
    age: t,
  };
}

/** How bright a weapon at `heat` glows at its muzzle, 0 (not at all) to 1 (at full heat). */
export function heatGlow(heat: Heat | null): number {
  const { from } = HEAT_LOOK.glow;
  const share = heat ? (heat.level - from) / (1 - from) : 0;

  return share <= 0 ? 0 : Math.min(1, share) ** 1.5;
}
