import { describe, expect, it } from 'vitest';
import { TEST_HEAT } from '@/modules/game/lib/fixtures';
import { type Heat, isOverheated, warm } from '@/modules/game/lib/heat';

const STEP = 1 / 60;

describe('warm', () => {
  it("heats by a step's share of its beam time while the beam is on, from cold", () => {
    const { heat, overheated } = warm(null, { tuning: TEST_HEAT, on: true, dt: STEP });

    expect(heat?.level).toBeCloseTo(STEP / TEST_HEAT.beam);
    expect(heat?.overheated).toBe(false);
    expect(overheated).toBe(false);
  });

  it("cools by a step's share of its cooling time while the beam is off", () => {
    const hot: Heat = Object.freeze({ level: 0.5, overheated: false });

    expect(warm(hot, { tuning: TEST_HEAT, on: false, dt: STEP }).heat?.level).toBeCloseTo(
      0.5 - STEP / TEST_HEAT.cool,
    );
  });

  it('overheats at full, after exactly as many steps of beam as its beam time is, and says so once', () => {
    let heat: Heat | null = null;
    const said: number[] = [];

    for (let step = 1; step <= 70; step++) {
      const warmed = warm(heat, { tuning: TEST_HEAT, on: true, dt: STEP });
      heat = warmed.heat;
      if (warmed.overheated) {
        said.push(step);
      }
    }

    expect(said).toEqual([TEST_HEAT.beam / STEP]);
    expect(heat).toEqual({ level: 1, overheated: true });
  });

  it('stays overheated until it is cold, then is cold (`null`) after exactly its cooling time', () => {
    let heat: Heat | null = { level: 1, overheated: true };
    let steps = 0;

    while (heat !== null) {
      expect(isOverheated(heat)).toBe(true);
      heat = warm(heat, { tuning: TEST_HEAT, on: false, dt: STEP }).heat;
      steps += 1;
    }

    expect(steps).toBe(TEST_HEAT.cool / STEP);
  });

  it('heated part of the way and let go of, cools as it waits, never overheated', () => {
    const half: Heat = { level: 0.5, overheated: false };
    const cooled = warm(half, { tuning: TEST_HEAT, on: false, dt: 0.1 }).heat;

    expect(cooled).toEqual({ level: expect.closeTo(0.3), overheated: false });
    expect(isOverheated(cooled)).toBe(false);
  });

  it('is the very same heat cold, with the beam off', () => {
    expect(warm(null, { tuning: TEST_HEAT, on: false, dt: STEP })).toEqual({
      heat: null,
      overheated: false,
    });
  });
});

describe('isOverheated', () => {
  it('is only a heat that overheated, not one merely hot, nor cold', () => {
    expect(isOverheated(null)).toBe(false);
    expect(isOverheated({ level: 0.9, overheated: false })).toBe(false);
    expect(isOverheated({ level: 0.2, overheated: true })).toBe(true);
  });
});
