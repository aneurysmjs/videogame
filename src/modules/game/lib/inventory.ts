/**
 * Her inventory (phase 10 of the owner's weapon spec): the weapons she carries, each on a key, which
 * of them she has picked, and the switch from one to another, as plain data and pure functions.
 * What a weapon is and does is its own (`TunedWeapon`), and what it has been through its record's
 * (`lib/weaponState.ts`): the inventory knows only which is on which key, and how far a switch has
 * gone. The step puts the two together (`stepArming`, `lib/step/parts/weapon.ts`): a pick here,
 * then the weapon put away let go of there (`unequip`).
 *
 * **A switch takes time, in the rules**: the weapon in her hands goes away at its own speed
 * (`SwitchTuning.unequip`), then the one picked comes up at its own (`equip`), each counted in the
 * step's seconds, never a clock. It is kept as the weapon in her hands and how far up it is
 * (`WeaponSwitch`), so another key pressed half way needs no rule of its own: whatever is in her
 * hands goes down from where it is, unless it is the one picked, which comes back up from there. A
 * weapon with no switch goes and comes at once, and a switch of no time ends in the step it was
 * picked in. What is drawn of it reads it and is never read (`drawnSwitch`).
 *
 * **Q takes up her other weapon** (`otherKey`): the key it gives is picked as a key pressed is, so
 * the same switch, at the same speeds, takes her there.
 */

/** Which of her weapons: the key it is on (her loadout's first on 1, and so on). */
export type WeaponKey = 1 | 2 | 3 | 4;

/** Her keys, in order. */
export const WEAPON_KEYS: readonly WeaponKey[] = [1, 2, 3, 4];

/** What a key holds, as far as the inventory reads it: a weapon, by its id. */
export interface Slotted {
  weapon: { id: string };
}

/**
 * Her weapons, each on a key, as she carries them (her loadout, `GameSetup.carried`): the first on
 * key 1, the next on 2, and so on. Key 1 always holds one; a key past the last holds none. What a
 * weapon fires is its own: any may be on any key.
 */
export type Carried<W extends Slotted = Slotted> = readonly W[];

/** What she carries on `key`, or `null`: a key past her last weapon holds none. */
export function onKey<W extends Slotted>(carried: Carried<W>, key: WeaponKey): W | null {
  return carried[key - 1] ?? null;
}

/** The weapon on `key`: her first when she carries nothing there. */
export function inHand<W extends Slotted>(carried: Carried<W>, key: WeaponKey): W {
  return onKey(carried, key) ?? carried[0];
}

/** Whether she carries a weapon on `key`: on key 1 always, on the others as far as she has them. */
export function carries(carried: Carried, key: WeaponKey): boolean {
  return onKey(carried, key) !== null;
}

/**
 * How fast a weapon is switched to and from (`WeaponDefinition.switch`, the defaults of
 * `Tuning.switches[id]`), in times a second: higher is faster. It comes up from away in 1 / `equip`
 * seconds and goes away from up in 1 / `unequip`.
 */
export interface SwitchTuning {
  equip: number;
  unequip: number;
}

/** Every weapon's switch, by its id: those that have one. */
export type SwitchTunings = Record<string, SwitchTuning>;

/** Seconds a weapon takes to come up from away, and to go away from up. */
export interface SwitchTimes {
  equip: number;
  unequip: number;
}

/** Without a switch, a weapon comes and goes at once. */
const AT_ONCE: SwitchTimes = { equip: 0, unequip: 0 };

/** The seconds `tuning` gives: 1 over each speed; none without one. */
export function switchTimes(tuning: SwitchTuning | null | undefined): SwitchTimes {
  return tuning ? { equip: 1 / tuning.equip, unequip: 1 / tuning.unequip } : AT_ONCE;
}

/** A switch under way: the weapon in her hands now, and how far up it is. */
export interface WeaponSwitch {
  /**
   * The key of the weapon in her hands: the one going away (not the one picked), or the one picked
   * coming up.
   */
  drawn: WeaponKey;
  /** How far up it is: 1 up, 0 away. */
  up: number;
}

/** Which of her weapons she has picked, and the switch to it while it is not up yet. */
export interface Inventory {
  /** The key she picked last: the weapon she fires once it is up (`GameState.armed`). */
  armed: WeaponKey;
  /** `null`: the weapon picked is up, in her hands. */
  switching: WeaponSwitch | null;
}

export interface PickParams {
  carried: Carried;
  /** The key pressed. */
  key: WeaponKey;
  /** She is up. */
  alive: boolean;
}

/**
 * She picks the weapon on `key`: from now on it is the one she has (`armed`), and a switch to it
 * begins, or the one under way goes on toward it. Whatever is in her hands goes away from where it
 * is, or, when it is the one picked, comes back up from there. Refused (the very same inventory)
 * while she is down, for the key already picked, and for a key she carries nothing on.
 */
export function pick(inventory: Inventory, { carried, key, alive }: PickParams): Inventory {
  if (!alive || key === inventory.armed || !carries(carried, key)) {
    return inventory;
  }

  return { armed: key, switching: inventory.switching ?? { drawn: inventory.armed, up: 1 } };
}

export interface OtherKeyParams {
  carried: Carried;
  /**
   * The key she had picked before `armed` (`GameState.previousArmed`): `null` until her first
   * switch.
   */
  previous: WeaponKey | null;
}

/**
 * The key Q takes up, her other weapon: the one she had picked before `armed` (with two, the one
 * not in her hand), or, before her first switch, the next key after `armed` she carries a weapon
 * on (back round to 1 past her last). `null` when she carries one weapon. It goes through `pick`
 * as a key pressed does, so it is refused while she is down, and a switch under way goes on
 * toward it: the one in her hands, picked again, comes back up from where it is.
 */
export function otherKey(
  armed: WeaponKey,
  { carried, previous }: OtherKeyParams,
): WeaponKey | null {
  if (previous !== null && previous !== armed && carries(carried, previous)) {
    return previous;
  }
  const after = WEAPON_KEYS.indexOf(armed) + 1;
  const round = [...WEAPON_KEYS.slice(after), ...WEAPON_KEYS.slice(0, after - 1)];

  return round.find((key) => carries(carried, key)) ?? null;
}

/** Under a millionth of a second left is none (as `countDown`, `lib/weaponState.ts`). */
const NONE_LEFT = 1e-6;

export interface StepSwitchParams {
  carried: Carried;
  /** Every weapon's switch as tuned now, by its id: those that have one. */
  switches: SwitchTunings;
  dt: number;
}

/**
 * The inventory `dt` seconds on: the weapon in her hands goes away at its own speed while it is not
 * the one picked, and the one picked then comes up at its own, what is left of `dt` once the first
 * is away carried over to the second. The switch ends (`null`) once the one picked is up: in the
 * step it was picked in, when neither takes any time. The very same inventory with no switch.
 */
export function stepSwitch(
  inventory: Inventory,
  { carried, switches, dt }: StepSwitchParams,
): Inventory {
  const { armed, switching } = inventory;
  if (switching === null) {
    return inventory;
  }

  const timesOf = (key: WeaponKey) => switchTimes(switches[inHand(carried, key).weapon.id]);
  let { drawn, up } = switching;
  let left = dt;

  if (drawn !== armed) {
    const { unequip } = timesOf(drawn);
    const needed = up * unequip;
    if (needed - left >= NONE_LEFT) {
      return { armed, switching: { drawn, up: up - left / unequip } };
    }
    left -= needed;
    drawn = armed;
    up = 0;
  }

  const { equip } = timesOf(armed);
  const needed = (1 - up) * equip;
  if (needed - left >= NONE_LEFT) {
    return { armed, switching: { drawn, up: up + left / equip } };
  }

  return { armed, switching: null };
}

/** Where a weapon is in a switch: going away from her hands, or picked and coming up. */
export type SwitchPhase = 'equipping' | 'unequipping';

/**
 * Where the weapon on `key` is in the switch under way: `unequipping` while it is in her hands and
 * not the one picked, `equipping` while it is the one picked and not up yet (still waiting for the
 * other to go away, too), `null` otherwise, and with no switch.
 */
export function switchPhaseOf({ armed, switching }: Inventory, key: WeaponKey): SwitchPhase | null {
  if (switching === null) {
    return null;
  }
  if (key === armed) {
    return 'equipping';
  }

  return key === switching.drawn ? 'unequipping' : null;
}

/** She went down: the switch is over at once, the weapon picked hers when she comes back. */
export function settleSwitch(inventory: Inventory): Inventory {
  return inventory.switching === null ? inventory : { armed: inventory.armed, switching: null };
}

/** The weapon in her hands, and how far up it is: 1 up, 0 away. */
export interface Drawn {
  key: WeaponKey;
  up: number;
}

export interface DrawnSwitchParams extends Omit<StepSwitchParams, 'dt'> {
  /** Seconds the drawing is ahead of the last step (`GameFrame.owed`). */
  ahead: number;
}

/**
 * What is drawn of the switch: the weapon in her hands and how far up it is, the rules' switch run
 * on by the time the drawing is ahead of the last step (as shots are drawn). Drawing only: the rules
 * never read it.
 */
export function drawnSwitch(
  inventory: Inventory,
  { carried, switches, ahead }: DrawnSwitchParams,
): Drawn {
  const { armed, switching } = stepSwitch(inventory, { carried, switches, dt: ahead });

  return switching ? { key: switching.drawn, up: switching.up } : { key: armed, up: 1 };
}

/**
 * How far the switch to the weapon picked has gone, 0 to 1, or `null` with none under way: the
 * first half the weapon in her hands going away, the second the one picked coming up (the HUD's).
 */
export function switchShare({ armed, switching }: Inventory): number | null {
  if (switching === null) {
    return null;
  }

  return switching.drawn === armed ? 0.5 + switching.up / 2 : (1 - switching.up) / 2;
}
