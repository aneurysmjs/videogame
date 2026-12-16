import type { Magazine } from '@/modules/game/lib/magazine';

/**
 * Her weapons as they are now, a record each (phase 2 of the owner's weapon spec, its "weapon
 * runtime state"), as plain data and pure functions. What a weapon is (its configuration: its
 * definition with the tuning over it, `TunedWeapon`) is the same for whoever holds it, and nothing
 * in a game changes it; what one weapon has been through is its own record here, by its id, and
 * only the step changes it, by returning a new one.
 *
 * Time is the step's: a record counts seconds down a step at a time, and holds no clock. A weapon
 * with no record has never fired: ready, its magazine full (`READY_WEAPONS`). Which of them is in
 * her hand is the game's (`GameState.armed`), not a weapon's. An enemy's weapon has none: its
 * holder keeps when it fires (`Enemy.cooldown`), and it never reloads.
 */

/** One of her weapons as it is now. */
export interface WeaponState {
  /**
   * Seconds until it may fire again: after each shot, rocket or grenade, the seconds its fire rate
   * leaves between two (`intervalOf`). Counted down whether it is in her hand or not (`coolDown`).
   */
  cooldown: number;
  /** A press that came while it cooled down, fired once it is ready: her gun's (`stepShooting`). */
  pending: boolean;
  /**
   * Its magazine as it is now (`lib/magazine.ts`): `null` while it is full, however many rounds it
   * holds now (`magazineOf`), and for a weapon without one.
   */
  magazine: Magazine | null;
}

/** Her weapons as they are now, by weapon id: one not in it is ready, its magazine full. */
export type WeaponStates = Readonly<Record<string, WeaponState>>;

/** A weapon that has never fired: ready, and its magazine full. */
export const READY_WEAPON: WeaponState = { cooldown: 0, pending: false, magazine: null };

/** Every weapon ready and full: as a game starts. */
export const READY_WEAPONS: WeaponStates = {};

/** Weapon `id` as it is now. */
export function weaponStateOf(weapons: WeaponStates, id: string): WeaponState {
  return weapons[id] ?? READY_WEAPON;
}

/** What changes of a weapon's record: the rest stays as it was. */
export type WeaponChange = Partial<WeaponState>;

/** `weapons` with weapon `id`'s record changed as `change` says. */
export function changeWeapon(
  weapons: WeaponStates,
  id: string,
  change: WeaponChange,
): WeaponStates {
  return { ...weapons, [id]: { ...weaponStateOf(weapons, id), ...change } };
}

/**
 * `seconds` left, `dt` later. Counted down a step at a time, it would stop a hair over 0: what is
 * left under a millionth of a second is none, or a click the moment it is ready is lost, and a
 * weapon whose interval is a whole number of steps fires a step late.
 */
export function countDown(seconds: number, dt: number): number {
  return seconds - dt < 1e-6 ? 0 : seconds - dt;
}

/** Every weapon's cooldown `dt` seconds on, in her hand or not: once a step, before any fires. */
export function coolDown(weapons: WeaponStates, dt: number): WeaponStates {
  return Object.values(weapons).some(({ cooldown }) => cooldown > 0)
    ? Object.fromEntries(
        Object.entries(weapons).map(([id, weapon]) => [
          id,
          weapon.cooldown > 0 ? { ...weapon, cooldown: countDown(weapon.cooldown, dt) } : weapon,
        ]),
      )
    : weapons;
}

/** `weapon` with its reload called off, if it was in one: its rounds as they were. */
function callOff(weapon: WeaponState): WeaponState {
  const { magazine } = weapon;

  return magazine !== null && magazine.loading !== null
    ? { ...weapon, magazine: { ...magazine, loading: null } }
    : weapon;
}

/**
 * Weapon `id` put away: a reload it was in is called off (its rounds stay as they were), and a
 * press kept for it is dropped, so it does not fire as it comes back.
 */
export function putAway(weapons: WeaponStates, id: string): WeaponStates {
  const kept = weapons[id];
  const calledOff = kept && callOff(kept);

  if (!kept || (!kept.pending && calledOff === kept)) {
    return weapons;
  }

  return { ...weapons, [id]: { ...calledOff, pending: false } };
}

/** Every reload called off (she went down), the rounds as they were. */
export function callOffReloads(weapons: WeaponStates): WeaponStates {
  return Object.fromEntries(Object.entries(weapons).map(([id, weapon]) => [id, callOff(weapon)]));
}

/** Every magazine full again (she came back), each cooldown running on as it was. */
export function refill(weapons: WeaponStates): WeaponStates {
  return Object.fromEntries(
    Object.entries(weapons).map(([id, weapon]) => [id, { ...weapon, magazine: null }]),
  );
}
