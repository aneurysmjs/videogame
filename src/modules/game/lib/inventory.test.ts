import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { TEST_HEAVY_SWITCH, TEST_SWITCH } from '@/modules/game/lib/fixtures';
import {
  carries,
  drawnSwitch,
  inHand,
  type Inventory,
  onKey,
  pick,
  settleSwitch,
  type Slots,
  stepSwitch,
  switchPhaseOf,
  switchShare,
  type SwitchTunings,
  switchTimes,
  type WeaponKey,
} from '@/modules/game/lib/inventory';

/** Her gun, launcher and laser by id; nothing on 3. */
const SLOTS: Slots = {
  hers: { weapon: { id: 'gun' } },
  launcher: { weapon: { id: 'launcher' } },
  grenadeLauncher: null,
  laser: { weapon: { id: 'laser' } },
};

/** Her gun and laser switch as `TEST_SWITCH` (up in 15 steps, away in 10), her launcher slower. */
const SWITCHES: SwitchTunings = {
  gun: TEST_SWITCH,
  launcher: TEST_HEAVY_SWITCH,
  laser: TEST_SWITCH,
};

/** Her gun up in her hands. */
const UP: Inventory = Object.freeze({ armed: 1, switching: null });

interface RunParams {
  /** The key pressed at each step, by step. */
  picks?: Record<number, WeaponKey>;
  switches?: SwitchTunings;
  steps: number;
}

/** `steps` steps from her gun up, picks as `picks` say: the inventory after each. */
function run({ picks = {}, switches = SWITCHES, steps }: RunParams): Inventory[] {
  const after: Inventory[] = [];
  let inventory = UP;

  for (let n = 0; n < steps; n++) {
    const key = picks[n];
    if (key !== undefined) {
      inventory = pick(inventory, { slots: SLOTS, key, alive: true });
    }
    inventory = stepSwitch(inventory, { slots: SLOTS, switches, dt: STEP });
    after.push(inventory);
  }

  return after;
}

/** The first step after which the switch is over. */
const overAt = (inventories: readonly Inventory[]) =>
  inventories.findIndex(({ switching }) => switching === null);

describe('her slots', () => {
  it('holds a weapon on each key she carries one on, her gun on 1 always', () => {
    expect(onKey(SLOTS, 2)).toBe(SLOTS.launcher);
    expect(onKey(SLOTS, 3)).toBeNull();
    expect(carries(SLOTS, 4)).toBe(true);
    expect(carries(SLOTS, 3)).toBe(false);
    // A key with nothing on it is her gun in her hand.
    expect(inHand(SLOTS, 3)).toBe(SLOTS.hers);
  });
});

describe('switchTimes', () => {
  it('is one over each speed, and none without a switch', () => {
    expect(switchTimes(TEST_SWITCH)).toEqual({ equip: 0.25, unequip: 1 / 6 });
    expect(switchTimes(null)).toEqual({ equip: 0, unequip: 0 });
  });
});

describe('pick', () => {
  it('picks the weapon on the key at once, and begins the switch with the one in her hands up', () => {
    expect(pick(UP, { slots: SLOTS, key: 2, alive: true })).toEqual({
      armed: 2,
      switching: { drawn: 1, up: 1 },
    });
  });

  it('is refused, the very same inventory, while she is down, for the key picked, and for one with nothing on it', () => {
    expect(pick(UP, { slots: SLOTS, key: 2, alive: false })).toBe(UP);
    expect(pick(UP, { slots: SLOTS, key: 1, alive: true })).toBe(UP);
    expect(pick(UP, { slots: SLOTS, key: 3, alive: true })).toBe(UP);
  });

  it('goes on with the switch under way: the weapon in her hands stays where it is', () => {
    const going: Inventory = { armed: 2, switching: { drawn: 1, up: 0.4 } };

    expect(pick(going, { slots: SLOTS, key: 4, alive: true })).toEqual({
      armed: 4,
      switching: { drawn: 1, up: 0.4 },
    });
  });
});

describe('stepSwitch', () => {
  it('takes the one in her hands away at its speed, then brings the one picked up at its own', () => {
    // Her gun away in 10 steps, her launcher up in 30.
    const steps = run({ picks: { 0: 2 }, steps: 45 });

    expect(steps.slice(0, 9).every(({ switching }) => switching?.drawn === 1)).toBe(true);
    expect(steps[9].switching).toEqual({ drawn: 2, up: expect.closeTo(0, 9) });
    expect(overAt(steps)).toBe(39);
    expect(steps[38].switching?.up).toBeCloseTo(29 / 30, 9);
    expect(steps.every(({ armed }) => armed === 2)).toBe(true);
  });

  it('ends in the step it was picked in when it takes no time: a weapon without a switch', () => {
    const steps = run({ picks: { 0: 2 }, switches: {}, steps: 1 });

    expect(steps[0]).toEqual({ armed: 2, switching: null });
  });

  it('carries over to the one picked what is left of a step once the other is away', () => {
    // Away in a twelfth of a step past 10: the launcher is a twelfth of a step up already.
    const quick: SwitchTunings = { ...SWITCHES, gun: { equip: 4, unequip: 1 / (10.5 * STEP) } };
    const steps = run({ picks: { 0: 2 }, switches: quick, steps: 12 });

    expect(steps[9].switching?.drawn).toBe(1);
    expect(steps[10].switching).toEqual({ drawn: 2, up: expect.closeTo(0.5 / 30, 9) });
  });

  it('is the very same inventory with no switch under way', () => {
    expect(stepSwitch(UP, { slots: SLOTS, switches: SWITCHES, dt: STEP })).toBe(UP);
  });

  it('brings the one going away back up from where it is, picked again', () => {
    // Her gun 4 steps down of 10, then picked again: up from 0.6 in 6 steps (a quarter second whole).
    const steps = run({ picks: { 0: 2, 4: 1 }, steps: 20 });

    expect(steps[3].switching).toEqual({ drawn: 1, up: expect.closeTo(0.6, 9) });
    expect(steps[4].switching).toEqual({ drawn: 1, up: expect.closeTo(0.6 + 1 / 15, 9) });
    expect(overAt(steps)).toBe(9);
    expect(steps[9]).toEqual({ armed: 1, switching: null });
  });

  it('takes the one going away all the way down before a third comes up', () => {
    // Her gun away in 10, her laser up in 15: 25 steps, picked on the way.
    const steps = run({ picks: { 0: 2, 5: 4 }, steps: 30 });

    expect(steps[8].switching?.drawn).toBe(1);
    expect(steps[9].switching?.drawn).toBe(4);
    expect(overAt(steps)).toBe(24);
  });

  it('takes the one coming up back down from where it is before another comes up', () => {
    // Her launcher 15 steps up of 30 (half), then her laser picked: the launcher away from half
    // way in 10 of its 20, then her laser up in 15.
    const steps = run({ picks: { 0: 2, 25: 4 }, steps: 60 });

    expect(steps[24].switching).toEqual({ drawn: 2, up: expect.closeTo(0.5, 9) });
    expect(steps[25].switching).toEqual({ drawn: 2, up: expect.closeTo(0.5 - 1 / 20, 9) });
    expect(steps[33].switching?.drawn).toBe(2);
    expect(steps[34].switching?.drawn).toBe(4);
    expect(overAt(steps)).toBe(49);
  });

  it('counts in steps alone: the same whatever else happens between them', () => {
    expect(run({ picks: { 0: 4 }, steps: 40 })).toEqual(run({ picks: { 0: 4 }, steps: 40 }));
  });
});

describe('switchPhaseOf', () => {
  it('is unequipping for the one going away, equipping for the one picked, and nothing else', () => {
    const going: Inventory = { armed: 2, switching: { drawn: 1, up: 0.5 } };
    const coming: Inventory = { armed: 2, switching: { drawn: 2, up: 0.5 } };

    expect(switchPhaseOf(going, 1)).toBe('unequipping');
    expect(switchPhaseOf(going, 2)).toBe('equipping');
    expect(switchPhaseOf(going, 4)).toBeNull();
    expect(switchPhaseOf(coming, 1)).toBeNull();
    expect(switchPhaseOf(coming, 2)).toBe('equipping');
    expect(switchPhaseOf(UP, 1)).toBeNull();
  });
});

describe('settleSwitch', () => {
  it('ends the switch on the one picked, and is the very same inventory with none', () => {
    expect(settleSwitch({ armed: 2, switching: { drawn: 1, up: 0.5 } })).toEqual({
      armed: 2,
      switching: null,
    });
    expect(settleSwitch(UP)).toBe(UP);
  });
});

describe('drawnSwitch', () => {
  it('is the weapon in her hands and how far up, run on by what the drawing is ahead', () => {
    const going: Inventory = { armed: 2, switching: { drawn: 1, up: 0.5 } };

    expect(drawnSwitch(going, { slots: SLOTS, switches: SWITCHES, ahead: 0 })).toEqual({
      key: 1,
      up: 0.5,
    });
    expect(drawnSwitch(going, { slots: SLOTS, switches: SWITCHES, ahead: STEP / 2 })).toEqual({
      key: 1,
      up: expect.closeTo(0.45, 9),
    });
    expect(drawnSwitch(UP, { slots: SLOTS, switches: SWITCHES, ahead: STEP })).toEqual({
      key: 1,
      up: 1,
    });
  });

  it('never changes the switch it is drawn from', () => {
    const going: Inventory = Object.freeze({
      armed: 2,
      switching: Object.freeze({ drawn: 1, up: 0.5 }),
    });

    drawnSwitch(going, { slots: SLOTS, switches: SWITCHES, ahead: 1 });
    expect(going.switching).toEqual({ drawn: 1, up: 0.5 });
  });
});

describe('switchShare', () => {
  it('is the first half while the other goes away, the second while the one picked comes up', () => {
    expect(switchShare({ armed: 2, switching: { drawn: 1, up: 1 } })).toBe(0);
    expect(switchShare({ armed: 2, switching: { drawn: 1, up: 0.5 } })).toBe(0.25);
    expect(switchShare({ armed: 2, switching: { drawn: 2, up: 0.5 } })).toBe(0.75);
    expect(switchShare(UP)).toBeNull();
  });
});
