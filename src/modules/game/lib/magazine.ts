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
 * does going down (`unequipAll`); a respawn fills them all (`refill`). An enemy that carries a
 * weapon with one keeps its own (`Enemy.magazine`, `lib/enemies.ts`): it fires its bursts out of
 * it, reloads it from nothing once it is empty, and comes back with it full.
 *
 * **Spare rounds** (phase 5 of the owner's weapon spec): a magazine with a `reserve` reloads from
 * it, as many as it lacks or as the reserve has left, taken as the reload ends; with none left it
 * reloads no more, and a press clicks. One without is filled from nothing, as often as asked. No
 * shipped weapon has one yet: there is nothing to pick spare rounds up from, and coming back after
 * going down, the one thing that fills them, would be the way to get more.
 */

/** How many rounds a weapon fires before it reloads, how long reloading takes, and its spare rounds. */
export interface MagazineTuning {
  /** Rounds a full magazine holds. */
  rounds: number;
  /** Seconds to fill it again, whole. */
  reload: number;
  /**
   * Spare rounds, full, to reload from: its file's alone, as a fire's burst is (the editor changes
   * `MAGAZINE_SETTINGS`). None: it reloads from nothing, as often as asked.
   */
  reserve?: number;
}

/** What of a magazine the editor changes (`Tuning.magazines`, its rows `TUNING_FIELDS.magazines`). */
export const MAGAZINE_SETTINGS = [
  'rounds',
  'reload',
] as const satisfies readonly (keyof MagazineTuning)[];

export type MagazineSettings = Pick<MagazineTuning, (typeof MAGAZINE_SETTINGS)[number]>;

/** Every weapon's magazine as the editor changes it, by its id: only the weapons that have one. */
export type MagazineSettingTunings = Record<string, MagazineSettings>;

/** The settings the editor changes, of `magazine`. */
export function magazineSettingsOf({ rounds, reload }: MagazineTuning): MagazineSettings {
  return { rounds, reload };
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
  /** Spare rounds left to reload from; none, for a magazine without a `reserve`. */
  spare?: number;
}

/** A weapon's magazine as it is now, and what it holds full: what the HUD reports. */
export interface MagazineReport {
  magazine: Magazine;
  tuning: MagazineTuning;
}

/** A full magazine as `tuning` has it: every round in it, and its reserve whole. */
function fullMagazine({ rounds, reserve }: MagazineTuning): Magazine {
  return reserve === undefined
    ? { rounds, loading: null }
    : { rounds, loading: null, spare: reserve };
}

/**
 * A weapon's magazine as `tuning` has it now: full when none is `kept` (`WeaponState.magazine`),
 * and never more rounds than it holds now.
 */
export function magazineOf(kept: Magazine | null, tuning: MagazineTuning): Magazine {
  if (!kept) {
    return fullMagazine(tuning);
  }

  return kept.rounds > tuning.rounds ? { ...kept, rounds: tuning.rounds } : kept;
}

/** Whether `magazine` has rounds to reload from: spare ones left, or no reserve to run out of. */
export function canRefill(magazine: Magazine): boolean {
  return magazine.spare === undefined || magazine.spare > 0;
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

/**
 * The magazine `dt` seconds on: a reload that has run its time fills it, from its spare rounds if
 * it has a reserve (as many as it lacks, or as are left).
 */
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
    const { spare } = magazine;
    if (spare === undefined) {
      return { magazine: { rounds: tuning.rounds, loading: null }, reloaded: true };
    }
    const taken = Math.min(Math.max(0, tuning.rounds - magazine.rounds), spare);

    return {
      magazine: { rounds: magazine.rounds + taken, loading: null, spare: spare - taken },
      reloaded: true,
    };
  }

  return { magazine: { ...magazine, loading }, reloaded: false };
}
