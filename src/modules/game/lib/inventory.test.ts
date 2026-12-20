import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { TEST_HEAVY_SWITCH, TEST_SWITCH } from '@/modules/game/lib/fixtures';
import {
  carries,
  drawnSwitch,
  inHand,
  type Carried,
  type Inventory,
  onKey,
  otherKey,
  pick,
  settleSwitch,
  stepSwitch,
  switchPhaseOf,
  switchShare,
  type SwitchTunings,
  switchTimes,
  type WeaponKey,
} from '@/modules/game/lib/inventory';

/** Her gun, launcher and laser by id, on keys 1 to 3; nothing on 4. */
const CARRIED: Carried = [
  { weapon: { id: 'gun' } },
  { weapon: { id: 'launcher' } },
  { weapon: { id: 'laser' } },
];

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
      inventory = pick(inventory, { carried: CARRIED, key, alive: true });
    }
    inventory = stepSwitch(inventory, { carried: CARRIED, switches, dt: STEP });
    after.push(inventory);
  }

  return after;
}

/** The first step after which the switch is over. */
const overAt = (inventories: readonly Inventory[]) =>
  inventories.findIndex(({ switching }) => switching === null);

describe('her keys', () => {
  it('holds her weapons on her keys in the order she carries them, her first on 1 always', () => {
    expect(onKey(CARRIED, 1)).toBe(CARRIED[0]);
    expect(onKey(CARRIED, 3)).toBe(CARRIED[2]);
    expect(onKey(CARRIED, 4)).toBeNull();
    expect(carries(CARRIED, 3)).toBe(true);
    expect(carries(CARRIED, 4)).toBe(false);
    // A key past her last weapon is her first in her hand.
    expect(inHand(CARRIED, 4)).toBe(CARRIED[0]);
  });

  it('puts any weapon on any key: one carried alone is on key 1, and the rest hold none', () => {
    const laserAlone: Carried = [{ weapon: { id: 'laser' } }];

    expect(onKey(laserAlone, 1)).toBe(laserAlone[0]);
    expect(carries(laserAlone, 2)).toBe(false);
    expect(pick(UP, { carried: laserAlone, key: 2, alive: true })).toBe(UP);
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
    expect(pick(UP, { carried: CARRIED, key: 2, alive: true })).toEqual({
      armed: 2,
      switching: { drawn: 1, up: 1 },
    });
  });

  it('is refused, the very same inventory, while she is down, for the key picked, and for one with nothing on it', () => {
    expect(pick(UP, { carried: CARRIED, key: 2, alive: false })).toBe(UP);
    expect(pick(UP, { carried: CARRIED, key: 1, alive: true })).toBe(UP);
    expect(pick(UP, { carried: CARRIED, key: 4, alive: true })).toBe(UP);
  });

  it('goes on with the switch under way: the weapon in her hands stays where it is', () => {
    const going: Inventory = { armed: 2, switching: { drawn: 1, up: 0.4 } };

    expect(pick(going, { carried: CARRIED, key: 3, alive: true })).toEqual({
      armed: 3,
      switching: { drawn: 1, up: 0.4 },
    });
  });
});

describe('otherKey (Q)', () => {
  /** Her gun and laser alone, on keys 1 and 2: a pick of two. */
  const TWO: Carried = [CARRIED[0], CARRIED[2]];

  it('is the other of two: key 2 before her first switch, then the one not in her hand', () => {
    expect(otherKey(1, { carried: TWO, previous: null })).toBe(2);
    expect(otherKey(2, { carried: TWO, previous: 1 })).toBe(1);
    expect(otherKey(1, { carried: TWO, previous: 2 })).toBe(2);
  });

  it('is none with one weapon: there is no other', () => {
    expect(otherKey(1, { carried: [CARRIED[0]], previous: null })).toBeNull();
  });

  it('is the one she had before with more than two, whatever key it is on', () => {
    expect(otherKey(3, { carried: CARRIED, previous: 1 })).toBe(1);
    expect(otherKey(1, { carried: CARRIED, previous: 3 })).toBe(3);
  });

  it('is the next key she carries a weapon on with none before, back round to 1 past her last', () => {
    expect(otherKey(1, { carried: CARRIED, previous: null })).toBe(2);
    expect(otherKey(3, { carried: CARRIED, previous: null })).toBe(1);
    // Nothing on 4: the one before is no weapon, so the next is taken.
    expect(otherKey(3, { carried: CARRIED, previous: 4 })).toBe(1);
    expect(otherKey(2, { carried: CARRIED, previous: 2 })).toBe(3);
  });

  it('takes her back through the switch under way: the one going away comes back up from there', () => {
    const going: Inventory = { armed: 2, switching: { drawn: 1, up: 0.4 } };
    const key = otherKey(going.armed, { carried: CARRIED, previous: 1 });
    expect(key).toBe(1);
    const back = pick(going, { carried: CARRIED, key: key as WeaponKey, alive: true });

    expect(back).toEqual({ armed: 1, switching: { drawn: 1, up: 0.4 } });
    // Up in 15 steps from away: 60% of it is 9 steps.
    const steps = Array.from({ length: 9 }).reduce<Inventory>(
      (inventory) => stepSwitch(inventory, { carried: CARRIED, switches: SWITCHES, dt: STEP }),
      back,
    );
    expect(steps).toEqual({ armed: 1, switching: null });
  });

  it('is refused as a key pressed is while she is down', () => {
    const key = otherKey(UP.armed, { carried: CARRIED, previous: null });
    expect(key).toBe(2);

    expect(pick(UP, { carried: CARRIED, key: key as WeaponKey, alive: false })).toBe(UP);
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
    expect(stepSwitch(UP, { carried: CARRIED, switches: SWITCHES, dt: STEP })).toBe(UP);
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
    const steps = run({ picks: { 0: 2, 5: 3 }, steps: 30 });

    expect(steps[8].switching?.drawn).toBe(1);
    expect(steps[9].switching?.drawn).toBe(3);
    expect(overAt(steps)).toBe(24);
  });

  it('takes the one coming up back down from where it is before another comes up', () => {
    // Her launcher 15 steps up of 30 (half), then her laser picked: the launcher away from half
    // way in 10 of its 20, then her laser up in 15.
    const steps = run({ picks: { 0: 2, 25: 3 }, steps: 60 });

    expect(steps[24].switching).toEqual({ drawn: 2, up: expect.closeTo(0.5, 9) });
    expect(steps[25].switching).toEqual({ drawn: 2, up: expect.closeTo(0.5 - 1 / 20, 9) });
    expect(steps[33].switching?.drawn).toBe(2);
    expect(steps[34].switching?.drawn).toBe(3);
    expect(overAt(steps)).toBe(49);
  });

  it('counts in steps alone: the same whatever else happens between them', () => {
    expect(run({ picks: { 0: 3 }, steps: 40 })).toEqual(run({ picks: { 0: 3 }, steps: 40 }));
  });
});

describe('switchPhaseOf', () => {
  it('is unequipping for the one going away, equipping for the one picked, and nothing else', () => {
    const going: Inventory = { armed: 2, switching: { drawn: 1, up: 0.5 } };
    const coming: Inventory = { armed: 2, switching: { drawn: 2, up: 0.5 } };

    expect(switchPhaseOf(going, 1)).toBe('unequipping');
    expect(switchPhaseOf(going, 2)).toBe('equipping');
    expect(switchPhaseOf(going, 3)).toBeNull();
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

    expect(drawnSwitch(going, { carried: CARRIED, switches: SWITCHES, ahead: 0 })).toEqual({
      key: 1,
      up: 0.5,
    });
    expect(drawnSwitch(going, { carried: CARRIED, switches: SWITCHES, ahead: STEP / 2 })).toEqual({
      key: 1,
      up: expect.closeTo(0.45, 9),
    });
    expect(drawnSwitch(UP, { carried: CARRIED, switches: SWITCHES, ahead: STEP })).toEqual({
      key: 1,
      up: 1,
    });
  });

  it('never changes the switch it is drawn from', () => {
    const going: Inventory = Object.freeze({
      armed: 2,
      switching: Object.freeze({ drawn: 1, up: 0.5 }),
    });

    drawnSwitch(going, { carried: CARRIED, switches: SWITCHES, ahead: 1 });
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
