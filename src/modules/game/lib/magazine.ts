/**
 * A weapon's magazine, as pure functions: how many rounds are left in it, and its reload. It is
 * the weapon's behaviour, kept apart from what the weapon fires: her weapons' lifecycle
 * (`lib/weaponState.ts`) reads it to say whether the weapon in her hand may fire (`canFire`),
 * spends a round as it fires (`fire`), and begins a reload (`reload`); the shot, the rocket or the
 * grenade itself (`stepShooting`, `fireRocket`, `launchGrenade`) knows nothing of rounds.
 *
 * A weapon with no magazine (`WeaponDefinition.magazine`) fires without one. A magazine is
 * reloaded whole: it is full again `reload` seconds after the reload began (`loadMagazine`), and
 * nothing fires meanwhile. A reload begins on the reload key when it is not full, and by itself
 * whenever it is empty in her hand (the last round gone, or taken up empty). Each of her weapons
 * keeps its own (`WeaponState.magazine`): putting it away calls a reload off (`unequip`), and so
 * does going down (`unequipAll`); a respawn fills them all (`refill`). Only her weapons have one:
 * an enemy never reloads.
 */

/** How many rounds a weapon fires before it reloads, and how long reloading takes. */
export interface MagazineTuning {
  /** Rounds a full magazine holds. */
  rounds: number;
  /** Seconds to fill it again, whole. */
  reload: number;
}

/** Every weapon's magazine, by its id: only the weapons that have one. */
export type MagazineTunings = Record<string, MagazineTuning>;

/** A magazine as it is now. */
export interface Magazine {
  /** Rounds left in it. */
  rounds: number;
  /**
   * Seconds into a reload, or `null` while it is not reloading. Counted up, not down, so a reload
   * time tuned shorter or longer meanwhile is the one it waits for.
   */
  loading: number | null;
}

/** A weapon's magazine as it is now, and what it holds full: what the HUD reports. */
export interface MagazineReport {
  magazine: Magazine;
  tuning: MagazineTuning;
}

/**
 * A weapon's magazine as `tuning` has it now: full when none is `kept` (`WeaponState.magazine`),
 * and never more rounds than it holds now.
 */
export function magazineOf(kept: Magazine | null, tuning: MagazineTuning): Magazine {
  if (!kept) {
    return { rounds: tuning.rounds, loading: null };
  }

  return kept.rounds > tuning.rounds ? { ...kept, rounds: tuning.rounds } : kept;
}

/** How far a reload has gone, 0 to 1, or `null` while it is not reloading. */
export function reloadShare(magazine: Magazine, tuning: MagazineTuning): number | null {
  if (magazine.loading === null) {
    return null;
  }

  return tuning.reload > 0 ? Math.min(1, magazine.loading / tuning.reload) : 1;
}

export interface LoadMagazineParams {
  tuning: MagazineTuning;
  dt: number;
}

/** A magazine after a step's reloading. */
export interface LoadedMagazine {
  magazine: Magazine;
  /** It filled up in this step. */
  reloaded: boolean;
}

/** The magazine `dt` seconds on: a reload that has run its time fills it. */
export function loadMagazine(
  magazine: Magazine,
  { tuning, dt }: LoadMagazineParams,
): LoadedMagazine {
  if (magazine.loading === null) {
    return { magazine, reloaded: false };
  }

  const loading = magazine.loading + dt;
  // Counted up a step at a time, it would stop a hair short of the time.
  if (loading >= tuning.reload - 1e-6) {
    return { magazine: { rounds: tuning.rounds, loading: null }, reloaded: true };
  }

  return { magazine: { ...magazine, loading }, reloaded: false };
}
