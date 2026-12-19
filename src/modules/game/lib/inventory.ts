/**
 * Her inventory (phase 10 of the owner's weapon spec): the weapons she carries, each on a key, which
 * of them she has picked, and the switch from one to another, as plain data and pure functions.
 * What a weapon is and does is its own (`TunedWeapon`), and what it has been through its record's
 * (`lib/weaponState.ts`): the inventory knows only which is on which key, and how far a switch has
 * gone. The step puts the two together (`lib/game.ts`): a pick here, then the weapon put away let go
 * of there (`unequip`).
 *
 * **A switch takes time, in the rules**: the weapon in her hands goes away at its own speed
 * (`SwitchTuning.unequip`), then the one picked comes up at its own (`equip`), each counted in the
 * step's seconds, never a clock. It is kept as the weapon in her hands and how far up it is
 * (`WeaponSwitch`), so another key pressed half way needs no rule of its own: whatever is in her
 * hands goes down from where it is, unless it is the one picked, which comes back up from there. A
 * weapon with no switch goes and comes at once, and a switch of no time ends in the step it was
 * picked in. What is drawn of it reads it and is never read (`drawnSwitch`).
 */

/** Which of her weapons: the key it is on. */
export type WeaponKey = 1 | 2 | 3 | 4;

/** Her keys, in order. */
export const WEAPON_KEYS: readonly WeaponKey[] = [1, 2, 3, 4];

/** What a slot holds, as far as the inventory reads it: a weapon, by its id. */
export interface Slotted {
  weapon: { id: string };
}

/**
 * Her slots: the weapon on each key, as she carries it (`PlayerDefinition`'s `weapon`, `launcher`,
 * `grenadeLauncher` and `laser`). Key 1 always holds one; a key she carries nothing on is `null`.
 */
export interface Slots<W extends Slotted = Slotted> {
  /** Her weapon on key 1, as she carries it: where she holds it, its muzzle, its shots. */
  hers: W;
  /** Her launcher on key 2, as she carries it (`PlayerDefinition.launcher`), or `null`. */
  launcher: W | null;
  /** Her grenade launcher on key 3 (`PlayerDefinition.grenadeLauncher`), or `null`. */
  grenadeLauncher: W | null;
  /** Her laser on key 4 (`PlayerDefinition.laser`), or `null`. */
  laser: W | null;
}

/**
 * The slot each key is: the one place a key is tied to a slot (her definition's field for each is
 * the registry's, `HER_SLOTS` in `lib/weaponRegistry.ts`).
 */
export const SLOT_ON_KEY: Readonly<Record<WeaponKey, keyof Slots>> = {
  1: 'hers',
  2: 'launcher',
  3: 'grenadeLauncher',
  4: 'laser',
};

/** What she carries on `key`, or `null`: her gun on 1 always, the others if she has them. */
export function onKey<W extends Slotted>(slots: Slots<W>, key: WeaponKey): W | null {
  return slots[SLOT_ON_KEY[key]];
}

/** The weapon on `key`: her gun when she carries nothing there. */
export function inHand<W extends Slotted>(slots: Slots<W>, key: WeaponKey): W {
  return onKey(slots, key) ?? slots.hers;
}

/** Whether she carries a weapon on `key`: her gun always, the others if her definition names one. */
export function carries(slots: Slots, key: WeaponKey): boolean {
  return onKey(slots, key) !== null;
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
  slots: Slots;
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
export function pick(inventory: Inventory, { slots, key, alive }: PickParams): Inventory {
  if (!alive || key === inventory.armed || !carries(slots, key)) {
    return inventory;
  }

  return { armed: key, switching: inventory.switching ?? { drawn: inventory.armed, up: 1 } };
}

/** Under a millionth of a second left is none (as `countDown`, `lib/weaponState.ts`). */
const NONE_LEFT = 1e-6;

export interface StepSwitchParams {
  slots: Slots;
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
  { slots, switches, dt }: StepSwitchParams,
): Inventory {
  const { armed, switching } = inventory;
  if (switching === null) {
    return inventory;
  }

  const timesOf = (key: WeaponKey) => switchTimes(switches[inHand(slots, key).weapon.id]);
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
  { slots, switches, ahead }: DrawnSwitchParams,
): Drawn {
  const { armed, switching } = stepSwitch(inventory, { slots, switches, dt: ahead });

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
