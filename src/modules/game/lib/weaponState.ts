import {
  climb,
  type Handling,
  type HandlingTuning,
  type HandlingTunings,
  recover,
} from '@/modules/game/lib/handling';
import { type Heat, type HeatTunings, isOverheated, warm } from '@/modules/game/lib/heat';
import type { SwitchPhase } from '@/modules/game/lib/inventory';
import {
  canRefill,
  loadMagazine,
  type Magazine,
  magazineOf,
  type MagazineTuning,
  type MagazineTunings,
} from '@/modules/game/lib/magazine';

/**
 * Her weapons as they are now, a record each (phase 2 of the owner's weapon spec, its "weapon
 * runtime state"), and the lifecycle each goes through (phase 3), as plain data and pure
 * functions. What a weapon is (its configuration: its definition with the tuning over it,
 * `TunedWeapon`) is the same for whoever holds it, and nothing in a game changes it; what one
 * weapon has been through is its own record here, by its id, and only the step changes it, by
 * returning a new one.
 *
 * Time is the step's: a record counts seconds down a step at a time, and holds no clock. A weapon
 * with no record has never fired: ready, its magazine full, cold (`READY_WEAPONS`). What it has to
 * fire with is its record's too (phase 5): its magazine's rounds and spare rounds, and its heat; and
 * so is how far its firing has thrown her aim off (phase 9): its recoil and spread. Which of them is in
 * her hand is the game's (`GameState.armed`), not a weapon's. An enemy's weapon has none: its
 * holder keeps when it fires (`Enemy.cooldown`, `Enemy.burst`) and what is left in its magazine
 * (`Enemy.magazine`).
 *
 * **The lifecycle** (`WeaponPhase`) is read off a record, never kept beside it, so the two cannot
 * disagree. Its operations each take a record and what it is read with (`WeaponContext`) and give
 * the record after: `update` (time passes), `canFire` / `fire`, `canReload` / `reload`,
 * `unequip`, and `holdCharge` (a charge kept: `lib/charge.ts`). Which key she has picked, and how
 * far a switch to it has gone, are her inventory's (`lib/inventory.ts`, phase 10): a weapon reads
 * its part in a switch off it (`equipping`,
 * `unequipping`), and keeps none of it. A transition its phase does not allow gives back the very
 * record it was given. When the trigger asks for a shot
 * is the firing engine's, by the weapon's mode (`pullTrigger`, `lib/fire.ts`: what it asks is kept
 * here, `ask`); what a shot is, each weapon's own (`stepShooting`, `fireRocket`, `launchGrenade`,
 * `stepSalvo`, the laser's beam): they ask the lifecycle whether the weapon may fire, and tell it
 * when it did.
 */

/** One of her weapons as it is now. */
export interface WeaponState {
  /**
   * Seconds until it may fire again: after each shot, rocket or grenade, the seconds its fire rate
   * leaves between two (`intervalOf`). Counted down whether it is in her hand or not (`update`).
   */
  cooldown: number;
  /**
   * The shots asked of it and not fired yet, each fired as soon as it may (`pullTrigger`,
   * `lib/fire.ts`): a press kept while it could not fire (an automatic weapon's: one at most), or
   * what is left of a burst. 0 for every other.
   */
  pending: number;
  /**
   * Its magazine as it is now (`lib/magazine.ts`): `null` while it is full, however many rounds it
   * holds now (`magazineOf`), and for a weapon without one.
   */
  magazine: Magazine | null;
  /**
   * Its heat as it is now (`lib/heat.ts`): `null` while it is cold, and for a weapon without one.
   * A beam heats its weapon while it is on (`update`); overheated, it fires nothing until cold.
   */
  heat: Heat | null;
  /**
   * How far its firing has thrown her aim off now (`lib/handling.ts`): its recoil's offset from the
   * crosshair and what it added to the spread. `null` while settled, and for a weapon without a
   * handling. A shot adds to it (`recoil`); it comes back once the weapon stops firing (`update`).
   */
  handling: Handling | null;
  /**
   * Seconds its trigger has been held charging it (`lib/charge.ts`): a weapon that fires on a
   * charge of its own fires by itself once it is full. `null` while it is not charging, and for
   * every other weapon. Counted by the step (`stepCharge`), kept here (`holdCharge`), and dropped
   * when it is let go of or fires.
   */
  charge: number | null;
}

/** Her weapons as they are now, by weapon id: one not in it is ready, its magazine full. */
export type WeaponStates = Readonly<Record<string, WeaponState>>;

/** A weapon that has never fired: ready, its magazine full, cold. */
export const READY_WEAPON: WeaponState = {
  cooldown: 0,
  pending: 0,
  magazine: null,
  heat: null,
  handling: null,
  charge: null,
};

/** Every weapon ready, full and cold: as a game starts. */
export const READY_WEAPONS: WeaponStates = {};

/** Weapon `id` as it is now. */
export function weaponStateOf(weapons: WeaponStates, id: string): WeaponState {
  return weapons[id] ?? READY_WEAPON;
}

/**
 * `weapons` with weapon `id`'s record now `weapon`: the very same `weapons` when that is the
 * record it has (a transition refused, or nothing to change), so nothing is made for nothing.
 */
export function setWeapon(weapons: WeaponStates, id: string, weapon: WeaponState): WeaponStates {
  return weapon === weaponStateOf(weapons, id) ? weapons : { ...weapons, [id]: weapon };
}

/**
 * Where a weapon is in its lifecycle, read off its record and what holds it (`weaponPhase`):
 *
 * - `unequipped`: not in her hand, or she is down. It neither fires nor reloads; its cooldown
 *   runs on.
 * - `ready`: in her hand, free to fire (with a round in it) or to reload.
 * - `firing`: it fires over time: a salvo of it is on its way out (its grenades leave at the
 *   salvo's own pace, its cooldown aside, and nothing cuts it short), or its beam is on (it stays
 *   on while the trigger is held, its cooldown aside).
 * - `charging`: its trigger is held on a charge (`lib/charge.ts`): it fires by itself once full,
 *   and let go of first, it is `ready` again, nothing fired.
 * - `reloading`: its magazine fills: it does not fire.
 * - `overheated`: its beam was on until it was too hot, and it does not fire until it has cooled
 *   right down (`lib/heat.ts`). It cools on in her hand or not.
 * - `coolingDown`: it fired, and its fire rate keeps it from firing again yet. It may reload.
 * - `equipping`: she picked it, and it is not up yet (the weapon in her hands still going away, or
 *   it coming up: `lib/inventory.ts`). It neither fires nor reloads, and a press on it is lost.
 * - `unequipping`: it is in her hands going away, another picked. It neither fires nor reloads: it
 *   was let go of as she picked the other (`unequip`).
 *
 * A switch takes time in the rules since phase 10 (each weapon's `switch`); its raising and lowering
 * between stances (lowered, ready, aimed) are still drawn only (`WEAPON.raise`, `WEAPON.lower`). One
 * shot, rocket or grenade is a step: the weapon goes from `ready` to `coolingDown` in it. A beam
 * coming on is a shot too: from `ready` to `firing`, and `coolingDown` once it goes off, if its rate
 * says so. A charged shot goes from `ready` to `charging` on a press, and from `charging` to
 * `coolingDown` (or `reloading`, its last round gone) in the step it comes to full.
 */
export type WeaponPhase =
  | 'unequipped'
  | 'equipping'
  | 'unequipping'
  | 'ready'
  | 'firing'
  | 'charging'
  | 'reloading'
  | 'overheated'
  | 'coolingDown';

/** What a weapon's lifecycle is read with, besides its record. */
export interface WeaponContext {
  /** Its magazine as tuned now (`TunedWeapon.magazine`); `null`: it has none. */
  magazine: MagazineTuning | null;
  /** Seconds from one of its shots to the next: what its fire rate leaves (`intervalOf`). */
  interval: number;
  /** It is in her hand, and she is up. */
  held: boolean;
  /**
   * It fires over time: a salvo of it is on its way out (`GameState.salvo`), or its beam is on
   * (`GameState.laser`).
   */
  sending: boolean;
  /**
   * Its part in the switch under way (`switchPhaseOf`, `lib/inventory.ts`): picked and coming up,
   * or going away; `null` with none, or none of its own.
   */
  switching: SwitchPhase | null;
  /**
   * It fills by itself, in her hand or not (`recharge`): a charge she plants. Putting it away does
   * not call that off. No, unless given.
   */
  recharges?: boolean;
}

/** Where `weapon` is in its lifecycle now. */
export function weaponPhase(
  weapon: WeaponState,
  { held, sending, switching }: WeaponContext,
): WeaponPhase {
  if (!held) {
    return 'unequipped';
  }
  if (switching !== null) {
    return switching;
  }
  if (weapon.magazine !== null && weapon.magazine.loading !== null) {
    return 'reloading';
  }
  // Before its beam: the step it overheats, its beam is still on as the last step left it.
  if (isOverheated(weapon.heat)) {
    return 'overheated';
  }
  if (sending) {
    return 'firing';
  }
  if (weapon.charge !== null) {
    return 'charging';
  }

  return weapon.cooldown > 0 ? 'coolingDown' : 'ready';
}

/** Rounds in its magazine now, or `null` for a weapon without one. */
function roundsOf(weapon: WeaponState, { magazine }: WeaponContext): number | null {
  return magazine && magazineOf(weapon.magazine, magazine).rounds;
}

/** The phases in which a weapon is up in her hand: ready, firing, charging or cooling down. */
const UP: readonly WeaponPhase[] = ['ready', 'firing', 'charging', 'coolingDown'];

/** The phases in which a weapon is not hers to use: put away, or in a switch. */
const AWAY: readonly WeaponPhase[] = ['unequipped', 'equipping', 'unequipping'];

/**
 * It is up in her hand, not reloading nor overheated, with a round in it (or no magazine): all it
 * needs to fire but the end of its cooldown. Only so does it come up at what the trigger is held
 * on, and a salvo go on.
 */
export function loaded(weapon: WeaponState, context: WeaponContext): boolean {
  return UP.includes(weaponPhase(weapon, context)) && roundsOf(weapon, context) !== 0;
}

/**
 * It is in her hand, and not in a switch, with its magazine out of rounds, reloading or not: a
 * press clicks.
 */
export function outOfRounds(weapon: WeaponState, context: WeaponContext): boolean {
  return !AWAY.includes(weaponPhase(weapon, context)) && roundsOf(weapon, context) === 0;
}

/**
 * It may fire now: ready, or firing over time (a salvo's grenades keep their own pace, a beam
 * stays on), or charging (it fires once full), with a round in it. Not put away, not while she is
 * down, not cooling down, reloading, overheated or empty.
 */
export function canFire(weapon: WeaponState, context: WeaponContext): boolean {
  const phase = weaponPhase(weapon, context);

  return (
    (phase === 'ready' || phase === 'firing' || phase === 'charging') && loaded(weapon, context)
  );
}

/**
 * It fired a shot, a rocket or a grenade, or its beam came on: it waits its interval, one of the
 * shots asked of it is spent, a round has left its magazine, and a charge it was in is spent.
 * Refused (the same record) when it may not fire.
 */
export function fire(weapon: WeaponState, context: WeaponContext): WeaponState {
  if (!canFire(weapon, context)) {
    return weapon;
  }

  const now = context.magazine && magazineOf(weapon.magazine, context.magazine);

  return {
    ...weapon,
    cooldown: context.interval,
    pending: Math.max(0, weapon.pending - 1),
    magazine: now ? { ...now, rounds: now.rounds - 1, loading: null } : weapon.magazine,
    charge: null,
  };
}

export interface RecoilParams {
  /** How it handles, as tuned now. */
  tuning: HandlingTuning;
  /** What its sideways kick is rolled from (`climb`). */
  roll: readonly number[];
}

/**
 * It fired a shot, and kicks: her aim climbs and wanders, and its spread grows (`climb`,
 * `lib/handling.ts`). The same record when that leaves it settled.
 */
export function recoil(weapon: WeaponState, { tuning, roll }: RecoilParams): WeaponState {
  const handling = climb(weapon.handling, { tuning, roll });

  return handling === weapon.handling ? weapon : { ...weapon, handling };
}

/**
 * The trigger asked `pending` shots of it that it has not fired yet (`pullTrigger`): kept for when
 * it may fire. Refused (the same record) when it is not in her hand or in a switch (a press then is
 * lost), and the same record when it kept as many already.
 */
export function ask(weapon: WeaponState, pending: number, context: WeaponContext): WeaponState {
  return AWAY.includes(weaponPhase(weapon, context)) || pending === weapon.pending
    ? weapon
    : { ...weapon, pending };
}

/**
 * Its charge is now `charged` seconds (`stepCharge`, `lib/charge.ts`; `null`: none, let go of or
 * fired). Refused (the same record) when it is not in her hand or in a switch, where nothing
 * charges, and the same record when it is charged as much already.
 */
export function holdCharge(
  weapon: WeaponState,
  charged: number | null,
  context: WeaponContext,
): WeaponState {
  return AWAY.includes(weaponPhase(weapon, context)) || charged === weapon.charge
    ? weapon
    : { ...weapon, charge: charged };
}

/**
 * It may begin a reload: it has a magazine that is not full, with spare rounds to fill it from (or
 * no reserve), up in her hand (not in a switch), and is neither reloading already nor sending a
 * salvo (which a reload never cuts short).
 */
export function canReload(weapon: WeaponState, context: WeaponContext): boolean {
  const phase = weaponPhase(weapon, context);
  const { magazine } = context;
  if (magazine === null || (phase !== 'ready' && phase !== 'coolingDown')) {
    return false;
  }
  const now = magazineOf(weapon.magazine, magazine);

  return now.rounds < magazine.rounds && canRefill(now);
}

/**
 * It begins a reload: whole, its rounds as they are until it is full (`update`). Refused (the same
 * record) when it may not reload.
 */
export function reload(weapon: WeaponState, context: WeaponContext): WeaponState {
  if (!canReload(weapon, context) || !context.magazine) {
    return weapon;
  }

  return { ...weapon, magazine: { ...magazineOf(weapon.magazine, context.magazine), loading: 0 } };
}

/**
 * It begins to fill again once it is empty, in her hand or not: the cooldown of a charge she plants
 * (`TunedWeapon.plant`), which the step starts as she has room for another. The same record while
 * it has a round, is filling already, or has nothing left to fill from.
 */
export function recharge(weapon: WeaponState, magazine: MagazineTuning | null): WeaponState {
  const now = magazine && magazineOf(weapon.magazine, magazine);

  return now && now.rounds === 0 && now.loading === null && canRefill(now)
    ? { ...weapon, magazine: { ...now, loading: 0 } }
    : weapon;
}

/**
 * `weapon` let go of: a reload it was in called off (its rounds stay as they were), the shots
 * asked of it dropped (a press kept, the rest of a burst), so it does not fire as it comes back,
 * and a charge it was in called off, nothing fired. Its cooldown runs on, and so does the reload of
 * one that `recharges`.
 */
function letGo(weapon: WeaponState, recharges = false): WeaponState {
  const { magazine, pending, charge } = weapon;
  const reloading = !recharges && magazine !== null && magazine.loading !== null;

  if (!reloading && pending === 0 && charge === null) {
    return weapon;
  }

  return {
    ...weapon,
    pending: 0,
    magazine: reloading ? { ...magazine, loading: null } : magazine,
    charge: null,
  };
}

/**
 * It is put away, another picked in its place: let go of (`letGo`), at once, as the switch begins.
 * Refused (the same record) when it is not in her hand.
 */
export function unequip(weapon: WeaponState, context: WeaponContext): WeaponState {
  return weaponPhase(weapon, context) === 'unequipped' ? weapon : letGo(weapon, context.recharges);
}

/** She went down: every weapon let go of (`letGo`), so none reloads, nor fires, while she is. */
export function unequipAll(weapons: WeaponStates): WeaponStates {
  return Object.fromEntries(Object.entries(weapons).map(([id, weapon]) => [id, letGo(weapon)]));
}

/**
 * Every magazine full again, its spare rounds too, every weapon cold, her aim settled and nothing
 * charging (she came back), each cooldown running on as it was.
 */
export function refill(weapons: WeaponStates): WeaponStates {
  return Object.fromEntries(
    Object.entries(weapons).map(([id, weapon]) => [
      id,
      { ...weapon, magazine: null, heat: null, handling: null, charge: null },
    ]),
  );
}

/**
 * `seconds` left, `dt` later. Counted down a step at a time, it would stop a hair over 0: what is
 * left under a millionth of a second is none, or a click the moment it is ready is lost, and a
 * weapon whose interval is a whole number of steps fires a step late.
 */
export function countDown(seconds: number, dt: number): number {
  return seconds - dt < 1e-6 ? 0 : seconds - dt;
}

export interface UpdateParams {
  /** Every weapon's magazine as tuned now, by its id: only the weapons that have one. */
  magazines: MagazineTunings;
  /** Every weapon's heat as tuned now, by its id: only the weapons that have one. */
  heats: HeatTunings;
  /** Every weapon's handling as tuned now, by its id: only the weapons that have one. */
  handlings: HandlingTunings;
  /**
   * The weapon whose beam was on through the last step (`GameState.laser`), by its id: it heats,
   * every other cools. `null`: no beam was on.
   */
  beam: string | null;
  dt: number;
}

/** Her weapons `dt` seconds on. */
export interface Updated {
  weapons: WeaponStates;
  /** A reload filled its magazine in this step. */
  reloaded: boolean;
  /** A weapon overheated in this step: its beam goes off in it. */
  overheated: boolean;
}

/**
 * Her weapons `dt` seconds on, once a step before any fires: every cooldown counted down, in her
 * hand or not, by one rule (`countDown`), every reload under way carried on, full once its time
 * has run (`loadMagazine`: the weapon in her hand reloads, and a charge she plants wherever it is), and every weapon with a heat
 * heated by the beam it had on through the last step, or cooled (`warm`): one that overheats
 * fires nothing from this step on, so its beam goes off in it. A beam's last step is counted in
 * the next one's `update`, so a beam of `beam` seconds is on for exactly as many steps. And every
 * weapon whose firing threw her aim off comes back (`recover`), once it has stopped firing: only
 * from a step it begins with its cooldown already out, so nothing comes back in the middle of a
 * burst. The very same `weapons` when nothing is cooling down, reloading, hot or thrown off.
 */
export function update(
  weapons: WeaponStates,
  { magazines, heats, handlings, beam, dt }: UpdateParams,
): Updated {
  let reloaded = false;
  let overheated = false;
  let changed = false;
  const next = Object.fromEntries(
    Object.entries(weapons).map(([id, weapon]) => {
      const tuning = magazines[id];
      const reloading = tuning && weapon.magazine !== null && weapon.magazine.loading !== null;
      const loadedNow = reloading
        ? loadMagazine(magazineOf(weapon.magazine, tuning), { tuning, dt })
        : null;
      const hot = heats[id];
      const warmed = hot ? warm(weapon.heat, { tuning: hot, on: id === beam, dt }) : null;
      // It came back only once it stopped firing; with no handling now, it is settled.
      const steady = handlings[id];
      const handling =
        weapon.handling === null || weapon.cooldown > 0
          ? weapon.handling
          : steady
            ? recover(weapon.handling, { tuning: steady, dt })
            : null;
      if (
        weapon.cooldown === 0 &&
        !loadedNow &&
        (!warmed || warmed.heat === weapon.heat) &&
        handling === weapon.handling
      ) {
        return [id, weapon];
      }

      changed = true;
      reloaded ||= loadedNow?.reloaded ?? false;
      overheated ||= warmed?.overheated ?? false;

      return [
        id,
        {
          ...weapon,
          cooldown: countDown(weapon.cooldown, dt),
          magazine: loadedNow ? loadedNow.magazine : weapon.magazine,
          heat: warmed ? warmed.heat : weapon.heat,
          handling,
        },
      ];
    }),
  );

  return { weapons: changed ? next : weapons, reloaded, overheated };
}
