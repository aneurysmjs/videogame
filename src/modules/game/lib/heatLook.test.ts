import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import type { Heat } from '@/modules/game/lib/heat';
import { HEAT_LOOK, heatGlow, heatPuff, smokeDue } from '@/modules/game/lib/heatLook';

const { smoke } = HEAT_LOOK;

const overheated = (level: number): Heat => ({ level, overheated: true });
const heating = (level: number): Heat => ({ level, overheated: false });

describe('smokeDue', () => {
  it('leaves no smoke from a weapon cold, or hot but not overheated', () => {
    expect(smokeDue({ heat: null, was: false, carry: 0.5, elapsed: 1 })).toEqual({
      count: 0,
      carry: 0,
    });
    expect(smokeDue({ heat: heating(0.99), was: false, carry: 0, elapsed: 1 })).toEqual({
      count: 0,
      carry: 0,
    });
  });

  it('vents a burst as it overheats, and only then', () => {
    const vents = smokeDue({ heat: overheated(1), was: false, carry: 0, elapsed: 0 });
    const goesOn = smokeDue({ heat: overheated(1), was: true, carry: 0, elapsed: 0 });

    expect(vents.count).toBe(smoke.burst);
    expect(goesOn.count).toBe(0);
  });

  it('smokes as many puffs a second as it is hot, whatever the frames', () => {
    const puffsIn = (level: number, frames: number) => {
      let carry = 0;
      let count = 0;
      for (let n = 0; n < frames; n++) {
        const due = smokeDue({ heat: overheated(level), was: true, carry, elapsed: 1 / frames });
        count += due.count;
        carry = due.carry;
      }

      return count;
    };

    expect(puffsIn(1, 60)).toBe(smoke.rate);
    expect(puffsIn(1, 144)).toBe(smoke.rate);
    expect(puffsIn(0.5, 60)).toBe(smoke.rate / 2);
    expect(puffsIn(0.1, 60)).toBe(smoke.rate / 10);
  });

  it('leaves no more than its most in one long frame, besides the burst', () => {
    expect(smokeDue({ heat: overheated(1), was: true, carry: 0, elapsed: 5 })).toEqual({
      count: smoke.most,
      carry: 0,
    });
    expect(smokeDue({ heat: overheated(1), was: false, carry: 0, elapsed: 5 }).count).toBe(
      smoke.most + smoke.burst,
    );
  });

  it('carries what is not yet a puff to the next frame', () => {
    const due = smokeDue({ heat: overheated(1), was: true, carry: 0, elapsed: STEP });

    expect(due.count).toBe(0);
    expect(due.carry).toBeCloseTo(smoke.rate * STEP, 9);
  });
});

describe('heatPuff', () => {
  const lifeOf = (seed: number, heat = 1) =>
    [0, 0.25, 0.5, 0.75].map((share) => heatPuff({ age: share * smoke.lasts, seed, heat })!);

  it('grows, rises and wanders off as it ages, and is gone once it has lasted', () => {
    const life = lifeOf(7);

    for (let n = 1; n < life.length; n++) {
      expect(life[n].size).toBeGreaterThan(life[n - 1].size);
      expect(life[n].rise).toBeGreaterThan(life[n - 1].rise);
      expect(Math.hypot(life[n].x, life[n].z)).toBeGreaterThan(
        Math.hypot(life[n - 1].x, life[n - 1].z),
      );
    }
    expect(life[0]).toMatchObject({ rise: 0, age: 0 });
    expect(Math.hypot(life[0].x, life[0].z)).toBe(0);
    expect(life[3].rise).toBeLessThan(smoke.rise.most);
    expect(heatPuff({ age: smoke.lasts, seed: 7, heat: 1 })).toBeNull();
  });

  it('comes in quickly, then fades as it goes', () => {
    const [left, early, middle, late] = lifeOf(7);

    expect(left.opacity).toBe(0);
    expect(early.opacity).toBeGreaterThan(middle.opacity);
    expect(middle.opacity).toBeGreaterThan(late.opacity);
    expect(early.opacity).toBeLessThanOrEqual(smoke.opacity);
  });

  it('is thinner left by a weapon all but cold', () => {
    const hot = heatPuff({ age: 0.2, seed: 3, heat: 1 })!;
    const cool = heatPuff({ age: 0.2, seed: 3, heat: 0 })!;

    expect(cool.opacity / hot.opacity).toBeCloseTo(smoke.thinnest, 9);
    expect(cool.size).toBe(hot.size);
  });

  it('rises each its own way, so a burst left at once spreads into a plume', () => {
    const rises = [1, 2, 3, 4, 5, 6].map(
      (seed) => heatPuff({ age: smoke.lasts / 2, seed, heat: 1 })!.rise,
    );

    expect(new Set(rises).size).toBe(rises.length);
    expect(Math.min(...rises)).toBeGreaterThanOrEqual(smoke.rise.least * 0.75);
    expect(Math.max(...rises)).toBeLessThanOrEqual(smoke.rise.most * 0.75);
  });

  it('is the same for the same puff, and puffs differ', () => {
    const one = heatPuff({ age: 0.5, seed: 1, heat: 1 });

    expect(heatPuff({ age: 0.5, seed: 1, heat: 1 })).toEqual(one);
    expect(heatPuff({ age: 0.5, seed: 2, heat: 1 })).not.toEqual(one);
  });
});

describe('heatGlow', () => {
  it('does not glow cold or barely warm, and glows brighter the hotter, full at full heat', () => {
    const glows = [0.2, HEAT_LOOK.glow.from, 0.6, 0.8, 1].map((level) => heatGlow(heating(level)));

    expect(heatGlow(null)).toBe(0);
    expect(glows.slice(0, 2)).toEqual([0, 0]);
    expect(glows[2]).toBeGreaterThan(0);
    expect(glows[3]).toBeGreaterThan(glows[2]);
    expect(glows[4]).toBe(1);
  });

  it('glows as hot as it is overheated, dimming as it cools', () => {
    expect(heatGlow(overheated(1))).toBe(1);
    expect(heatGlow(overheated(0.7))).toBe(heatGlow(heating(0.7)));
    expect(heatGlow(overheated(0.3))).toBe(0);
  });
});
