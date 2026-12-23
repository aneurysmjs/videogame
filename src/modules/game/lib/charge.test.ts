import { describe, expect, it } from 'vitest';
import {
  chargeFilled,
  chargeSettingsOf,
  type ChargeStep,
  LOCK_HOLD,
  lockOn,
  type LockOnParams,
  stepCharge,
  type StepChargeParams,
} from '@/modules/game/lib/charge';
import { STEP } from '@/modules/game/lib/clock';
import { enemyBox, type Target } from '@/modules/game/lib/enemies';
import { TEST_CHARGE } from '@/modules/game/lib/fixtures';
import { at, type Vec3 } from '@/modules/game/lib/level';
import type { Trigger } from '@/modules/game/lib/shooting';
import { sub, unit } from '@/modules/game/lib/vec3';

const PULLED: Trigger = { held: true, pressed: true };
const HELD: Trigger = { held: true, pressed: false };
const LET_GO: Trigger = { held: false, pressed: false, released: true };
/** The button taken away by the game (the mouse let go of): no longer held, never released. */
const TAKEN: Trigger = { held: false, pressed: false };

/** Steps of `STEP` a charge of `TEST_CHARGE` takes to fill: 30, for half a second. */
const STEPS_TO_FULL = Math.round(TEST_CHARGE.duration / STEP);

/** The parameters of one step on the test charge: a step's seconds, the weapon able to fire. */
function params(trigger: Trigger, changes: Partial<StepChargeParams> = {}): StepChargeParams {
  return { tuning: TEST_CHARGE, trigger, able: true, dt: STEP, ...changes };
}

interface HeldFor {
  /** Where it stands after the last step. */
  last: ChargeStep;
  /** The steps it fired in, counted from 1 for the press. */
  firedAt: number[];
}

/** A press, then the trigger held for `steps` steps in all, the press counted. */
function holdFor(steps: number, changes: Partial<StepChargeParams> = {}): HeldFor {
  let charged: number | null = null;
  let last: ChargeStep = { charged: null, fires: false };
  const firedAt: number[] = [];

  for (let step = 1; step <= steps; step++) {
    last = stepCharge(charged, params(step === 1 ? PULLED : HELD, changes));
    charged = last.charged;
    if (last.fires) {
      firedAt.push(step);
    }
  }

  return { last, firedAt };
}

describe('stepCharge', () => {
  it('begins on a press and fills by each step, its first counted', () => {
    expect(stepCharge(null, params(PULLED))).toEqual({ charged: STEP, fires: false });
    expect(stepCharge(STEP, params(HELD))).toEqual({ charged: 2 * STEP, fires: false });
  });

  it('fires by itself once full, in the very step it fills, and only then', () => {
    expect(holdFor(STEPS_TO_FULL - 1)).toEqual({
      last: { charged: expect.closeTo((STEPS_TO_FULL - 1) * STEP, 9), fires: false },
      firedAt: [],
    });
    expect(holdFor(STEPS_TO_FULL).firedAt).toEqual([STEPS_TO_FULL]);
    expect(holdFor(STEPS_TO_FULL).last).toEqual({ charged: null, fires: true });
  });

  it('fires once however long it is held: a new press begins the next', () => {
    // Held on for a second and more after it fired: nothing more fires, nothing charges.
    expect(holdFor(STEPS_TO_FULL * 3).firedAt).toEqual([STEPS_TO_FULL]);
    expect(holdFor(STEPS_TO_FULL * 3).last).toEqual({ charged: null, fires: false });
    expect(stepCharge(null, params(PULLED)).charged).toBe(STEP);
  });

  it('is called off by letting go before it is full: nothing fires, and it starts again empty', () => {
    const half = holdFor(STEPS_TO_FULL / 2).last.charged;

    for (const trigger of [LET_GO, TAKEN]) {
      expect(stepCharge(half, params(trigger))).toEqual({ charged: null, fires: false });
    }
    // The next press starts from empty, not from where it was let go of.
    expect(stepCharge(null, params(PULLED)).charged).toBe(STEP);
  });

  it('fires when it is let go of in the very step it fills: the full charge wins', () => {
    const almost = holdFor(STEPS_TO_FULL - 1).last.charged;

    expect(stepCharge(almost, params(LET_GO))).toEqual({ charged: null, fires: true });
    expect(stepCharge(almost, params(TAKEN))).toEqual({ charged: null, fires: true });
  });

  it('never begins on a trigger held from before: a press is needed', () => {
    expect(stepCharge(null, params(HELD))).toEqual({ charged: null, fires: false });
    expect(stepCharge(null, params(LET_GO))).toEqual({ charged: null, fires: false });
  });

  it('charges nothing and fires nothing while the weapon may not fire, and calls a charge off', () => {
    const almost = holdFor(STEPS_TO_FULL - 1).last.charged;

    // Put away, she went down, it reloads or cools down: the charge is dropped unfired.
    expect(stepCharge(almost, params(HELD, { able: false }))).toEqual({
      charged: null,
      fires: false,
    });
    expect(stepCharge(null, params(PULLED, { able: false }))).toEqual({
      charged: null,
      fires: false,
    });
  });

  it('counts its time by the steps, and fires on time for any whole number of them', () => {
    // A charge of 1.2 s is 72 steps: counted a step at a time it comes a hair short, and fires on
    // the 72nd all the same.
    const tuning = { duration: 1.2, aimArea: 0 };

    expect(holdFor(71, { tuning }).firedAt).toEqual([]);
    expect(holdFor(72, { tuning }).firedAt).toEqual([72]);
  });

  it('follows its duration as tuned now', () => {
    const longer = { duration: TEST_CHARGE.duration * 2, aimArea: 0 };

    expect(holdFor(STEPS_TO_FULL, { tuning: longer }).firedAt).toEqual([]);
    expect(holdFor(STEPS_TO_FULL * 2, { tuning: longer }).firedAt).toEqual([STEPS_TO_FULL * 2]);
  });
});

describe('chargeFilled', () => {
  it('is how far a charge is filled, 0 to 1, and none is empty', () => {
    expect(chargeFilled(null, TEST_CHARGE)).toBe(0);
    expect(chargeFilled(0, TEST_CHARGE)).toBe(0);
    expect(chargeFilled(TEST_CHARGE.duration / 4, TEST_CHARGE)).toBeCloseTo(0.25, 9);
    expect(chargeFilled(TEST_CHARGE.duration * 2, TEST_CHARGE)).toBe(1);
  });
});

describe('chargeSettingsOf', () => {
  it('is what the editor changes of a charge: how long it takes and its aim area, never its laser', () => {
    expect(chargeSettingsOf(TEST_CHARGE)).toEqual({
      duration: TEST_CHARGE.duration,
      aimArea: TEST_CHARGE.aimArea,
    });
  });
});

describe('lockOn', () => {
  /** The camera behind her, a little up, and her muzzle before it. */
  const CAMERA: Vec3 = { x: 0, y: 2, z: 9 };
  const MUZZLE: Vec3 = { x: 0.2, y: 1.3, z: 5.4 };
  /** An enemy standing at (x, z), by its id. */
  const standing = (id: number, x: number, z = 0): Target => ({ id, ...enemyBox(at(x, z)) });
  /** The middle of the body of one standing at (x, z). */
  const middle = (x: number, z = 0): Vec3 => ({ x, y: enemyBox(at(x, z)).max.y / 2, z });
  /** Aiming from the camera at `point`, with `changes`: a 5° area, 30 m of reach, one enemy. */
  function aimingAt(point: Vec3, changes: Partial<LockOnParams> = {}): LockOnParams {
    return {
      sight: { origin: CAMERA, direction: unit(sub(point, CAMERA))! },
      muzzle: MUZZLE,
      area: 5,
      range: 30,
      blocks: [],
      targets: [standing(1, 0)],
      kept: null,
      ...changes,
    };
  }

  it('locks onto an enemy within its area round the crosshair, at the middle of its body', () => {
    // 0.6 m to the side of one 9 m off: under 4°.
    expect(lockOn(aimingAt({ ...middle(0), x: 0.6 }))).toEqual({ target: 1, point: middle(0) });
  });

  it('locks onto none outside its area, and none at all with no area', () => {
    // 1 m to the side: over 6°.
    expect(lockOn(aimingAt({ ...middle(0), x: 1 }))).toBeNull();
    expect(lockOn(aimingAt(middle(0), { area: 0 }))).toBeNull();
  });

  it('locks from further off the higher its area', () => {
    const aside = { ...middle(0), x: 1 };

    expect(lockOn(aimingAt(aside, { area: 5 }))).toBeNull();
    expect(lockOn(aimingAt(aside, { area: 8 }))?.target).toBe(1);
  });

  it('locks onto the one nearest the crosshair', () => {
    const two = [standing(1, -1), standing(2, 1)];

    expect(lockOn(aimingAt({ ...middle(0), x: 0.4 }, { area: 10, targets: two }))?.target).toBe(2);
    expect(lockOn(aimingAt({ ...middle(0), x: -0.4 }, { area: 10, targets: two }))?.target).toBe(1);
  });

  it(`holds its lock out to ${LOCK_HOLD} times its area, over one nearer, and lets go past it`, () => {
    const two = [standing(1, -1), standing(2, 1)];
    const held = { area: 10, targets: two, kept: 2 };

    // Nearer the first, still within 15° of the second it was locked onto.
    expect(lockOn(aimingAt({ ...middle(0), x: -0.4 }, held))?.target).toBe(2);
    // Past 15° of it: let go, and the nearest within the area taken.
    expect(lockOn(aimingAt({ ...middle(0), x: -2.5 }, held))?.target).toBe(1);
  });

  it('locks onto none behind cover, nor out of its reach', () => {
    const wall = { min: { x: -1, y: 0, z: 2.5 }, max: { x: 1, y: 3, z: 3.5 } };

    expect(lockOn(aimingAt(middle(0), { blocks: [wall] }))).toBeNull();
    // Its muzzle is 5.4 m from the enemy's middle.
    expect(lockOn(aimingAt(middle(0), { range: 5 }))).toBeNull();
  });

  it('locks onto the nearer of two in line: the further is behind it', () => {
    const inLine = [standing(1, 0, -4), standing(2, 0)];

    expect(lockOn(aimingAt(middle(0, -4), { targets: inLine }))?.target).toBe(2);
  });
});
