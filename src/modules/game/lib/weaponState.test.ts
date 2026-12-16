import { describe, expect, it } from 'vitest';
import {
  callOffReloads,
  changeWeapon,
  coolDown,
  countDown,
  putAway,
  READY_WEAPON,
  READY_WEAPONS,
  refill,
  weaponStateOf,
  type WeaponState,
  type WeaponStates,
} from '@/modules/game/lib/weaponState';

const STEP = 1 / 60;

/** Frozen all the way down: a function that changed it in place would throw. */
function frozen<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const inner of Object.values(value)) {
      frozen(inner);
    }
    Object.freeze(value);
  }

  return value;
}

/** Two weapons part-way through a fight: one cooling down and reloading, one with a click kept. */
const MID_FIGHT: WeaponStates = frozen({
  a: { cooldown: 0.5, pending: false, magazine: { rounds: 1, loading: 0.7 } },
  b: { cooldown: 0, pending: true, magazine: null },
});

describe('weaponStateOf', () => {
  it('is ready and full for a weapon that has never fired', () => {
    expect(weaponStateOf(READY_WEAPONS, 'a')).toEqual({
      cooldown: 0,
      pending: false,
      magazine: null,
    });
    expect(weaponStateOf(MID_FIGHT, 'c')).toBe(READY_WEAPON);
  });

  it("is the weapon's own record", () => {
    expect(weaponStateOf(MID_FIGHT, 'a')).toBe(MID_FIGHT.a);
  });
});

describe('changeWeapon', () => {
  it('changes what it is told of one weapon, the rest of it and the others as they were', () => {
    const changed = changeWeapon(MID_FIGHT, 'a', { cooldown: 2 });

    expect(changed.a).toEqual({ ...MID_FIGHT.a, cooldown: 2 });
    expect(changed.b).toBe(MID_FIGHT.b);
    expect(MID_FIGHT.a.cooldown).toBe(0.5);
  });

  it('starts a weapon that has never fired from ready', () => {
    expect(changeWeapon(READY_WEAPONS, 'c', { cooldown: 3 })).toEqual({
      c: { ...READY_WEAPON, cooldown: 3 },
    });
  });
});

describe('countDown', () => {
  it('takes a step off, and what is left under a millionth of a second is none', () => {
    expect(countDown(0.5, 0.1)).toBeCloseTo(0.4);
    expect(countDown(0.1 + 1e-7, 0.1)).toBe(0);
    expect(countDown(0, STEP)).toBe(0);
  });

  it('reaches 0 in the whole number of steps an interval is, not a step later', () => {
    // Counted with Math.max(0, …) a tenth of a second at 60 Hz stopped a hair over 0 after six
    // steps, and a weapon firing 600 a minute fired every seventh.
    for (const [interval, steps] of [
      [0.05, 3],
      [0.1, 6],
      [0.2, 12],
      [3, 180],
    ]) {
      let left = interval;
      let counted = 0;
      while (left > 0) {
        left = countDown(left, STEP);
        counted += 1;
      }

      expect(counted).toBe(steps);
    }
  });
});

describe('coolDown', () => {
  it("counts every weapon's cooldown down, in her hand or not, and nothing else", () => {
    const cooled = coolDown(MID_FIGHT, 0.2);

    expect(cooled.a).toEqual({ ...MID_FIGHT.a, cooldown: 0.3 });
    expect(cooled.b).toBe(MID_FIGHT.b);
  });

  it('is the same record when nothing is cooling down', () => {
    const ready = frozen({ b: MID_FIGHT.b });

    expect(coolDown(ready, STEP)).toBe(ready);
    expect(coolDown(READY_WEAPONS, STEP)).toBe(READY_WEAPONS);
  });
});

describe('putAway', () => {
  it('calls its reload off, its rounds as they were, and leaves the others', () => {
    expect(putAway(MID_FIGHT, 'a')).toEqual({
      a: { ...MID_FIGHT.a, magazine: { rounds: 1, loading: null } },
      b: MID_FIGHT.b,
    });
  });

  it('drops a press kept for it, so it does not fire as it comes back', () => {
    expect(putAway(MID_FIGHT, 'b').b).toEqual({ ...MID_FIGHT.b, pending: false });
  });

  it('keeps its cooldown running', () => {
    expect(putAway(MID_FIGHT, 'a').a.cooldown).toBe(MID_FIGHT.a.cooldown);
  });

  it('changes nothing for one neither reloading nor keeping a press, or never fired', () => {
    const idle = frozen({ a: { ...MID_FIGHT.a, magazine: { rounds: 1, loading: null } } });

    expect(putAway(idle, 'a')).toBe(idle);
    expect(putAway(idle, 'c')).toBe(idle);
  });
});

describe('callOffReloads', () => {
  it('calls every reload off, the rounds and the cooldowns as they were', () => {
    const calledOff = callOffReloads(MID_FIGHT);

    expect(calledOff.a).toEqual({ ...MID_FIGHT.a, magazine: { rounds: 1, loading: null } });
    expect(calledOff.b).toBe(MID_FIGHT.b);
  });
});

describe('refill', () => {
  it('fills every magazine, and leaves the cooldowns and kept presses running', () => {
    const back = refill(MID_FIGHT);

    expect(Object.values(back).map(({ magazine }) => magazine)).toEqual([null, null]);
    expect(back.a.cooldown).toBe(MID_FIGHT.a.cooldown);
    expect(back.b.pending).toBe(true);
  });
});

describe('a record', () => {
  it('is its own: changing one weapon never changes another, nor the record it came from', () => {
    const shared: WeaponState = frozen({ ...READY_WEAPON });
    const two = frozen({ a: shared, b: shared });
    const fired = changeWeapon(two, 'a', { cooldown: 1, magazine: { rounds: 0, loading: 0 } });

    expect(fired.b).toBe(shared);
    expect(two.a).toEqual(READY_WEAPON);
  });
});
