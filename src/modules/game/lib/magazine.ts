/**
 * A weapon's magazine, as pure functions: how many rounds are left in it, and its reload. It is
 * the weapon's behaviour, kept apart from what the weapon fires: the step asks it whether the
 * weapon in her hand may fire (`canFire`), makes the shot, the rocket or the grenade itself
 * (`stepShooting`, `fireRocket`, `launchGrenade`, which know nothing of rounds), then tells it
 * whether a round left (`handleMagazine`).
 *
 * A weapon with no magazine (`WeaponDefinition.magazine`) fires without one. A magazine is
 * reloaded whole: it is full again `reload` seconds after the reload began, and nothing fires
 * meanwhile. A reload begins on the reload key when it is not full, and by itself whenever it is
 * empty in her hand (the last round gone, or taken up empty). Putting the weapon away calls a
 * reload off (`putAway`), and so does going down (`callOffReloads`); a respawn fills them all
 * (`FULL_MAGAZINES`). Only her weapons have one: an enemy never reloads.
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

/** Her magazines, by weapon id. A weapon not in it has a full one. */
export type Magazines = Readonly<Record<string, Magazine>>;

/** Every magazine full: at the start of a game, and as she comes back. */
export const FULL_MAGAZINES: Magazines = {};

/** A weapon's magazine as it is now, and what it holds full: what the HUD reports. */
export interface MagazineReport {
  magazine: Magazine;
  tuning: MagazineTuning;
}

/** Weapon `id`'s magazine: full when it is not kept, and never more rounds than it holds now. */
export function magazineOf(magazines: Magazines, id: string, tuning: MagazineTuning): Magazine {
  const kept = magazines[id];

  if (!kept) {
    return { rounds: tuning.rounds, loading: null };
  }

  return kept.rounds > tuning.rounds ? { ...kept, rounds: tuning.rounds } : kept;
}

/** Whether a weapon with `magazine` can fire now: it has a round, and is not reloading. */
export function canFire(magazine: Magazine): boolean {
  return magazine.rounds > 0 && magazine.loading === null;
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

export interface HandleMagazineParams {
  tuning: MagazineTuning;
  /** A round left the weapon in this step. */
  fired: boolean;
  /** The reload key was pressed. */
  reload: boolean;
  /** The trigger was pressed in this step (not only held). */
  pressed: boolean;
}

/** A magazine after the weapon fired, or did not. */
export interface HandledMagazine {
  magazine: Magazine;
  /** A reload began in this step. */
  started: boolean;
  /** The trigger was pressed on an empty magazine: it clicks. */
  dry: boolean;
}

/**
 * After the weapon in her hand fired, or did not: a round spent, and a reload begun when it is
 * empty, or asked for while it is not full. A trigger pressed on an empty magazine is a dry
 * click, reloading or not.
 */
export function handleMagazine(
  magazine: Magazine,
  { tuning, fired, reload, pressed }: HandleMagazineParams,
): HandledMagazine {
  const rounds = fired ? Math.max(0, magazine.rounds - 1) : magazine.rounds;
  const wanted = rounds === 0 || (reload && rounds < tuning.rounds);
  const started = magazine.loading === null && wanted;

  return {
    magazine: { rounds, loading: started ? 0 : magazine.loading },
    started,
    dry: pressed && !fired && magazine.rounds === 0,
  };
}

/** Weapon `id` put away: a reload it was in is called off, and its rounds stay as they were. */
export function putAway(magazines: Magazines, id: string): Magazines {
  const kept = magazines[id];

  return kept && kept.loading !== null
    ? { ...magazines, [id]: { ...kept, loading: null } }
    : magazines;
}

/** Every reload called off (she went down), the rounds as they were. */
export function callOffReloads(magazines: Magazines): Magazines {
  return Object.fromEntries(
    Object.entries(magazines).map(([id, kept]) => [id, { ...kept, loading: null }]),
  );
}
