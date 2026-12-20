import { describe, expect, it } from 'vitest';
import { dropsAlong, ROCKET_TRAIL, TRAIL, trailPuff, trails } from '@/modules/game/lib/trail';

describe('dropsAlong', () => {
  it('leaves a puff every spacing it goes, carrying what is left to the next frame', () => {
    const first = dropsAlong(1, 0);

    expect(first.at).toEqual([TRAIL.spacing, TRAIL.spacing * 2]);
    expect(first.carry).toBeCloseTo(1 - TRAIL.spacing * 2, 9);

    const next = dropsAlong(0.3, first.carry);
    expect(next.at).toHaveLength(1);
    expect(next.at[0]).toBeCloseTo(TRAIL.spacing - first.carry, 9);
  });

  it('leaves as many whatever the frames it goes in', () => {
    const whole = dropsAlong(2.6, 0).at.length;
    let carry = 0;
    let inSteps = 0;
    for (let n = 0; n < 20; n++) {
      const drops = dropsAlong(0.13, carry);
      inSteps += drops.at.length;
      carry = drops.carry;
    }

    expect(inSteps).toBe(whole);
  });

  it('leaves none standing still, and no more than its most in one long frame', () => {
    expect(dropsAlong(0, 0.1)).toEqual({ at: [], carry: 0.1 });
    expect(dropsAlong(100, 0).at).toHaveLength(TRAIL.most);
  });
});

describe('trails', () => {
  it('trails only flying fast, not rolling', () => {
    expect(trails({ x: 20, y: 5, z: 0 })).toBe(true);
    expect(trails({ x: 2, y: 0, z: 1 })).toBe(false);
  });
});

describe('trailPuff', () => {
  it('grows, rises and fades over its life, then is gone', () => {
    const young = trailPuff({ age: 0.1, seed: 3, goneFor: null })!;
    const old = trailPuff({ age: 0.5, seed: 3, goneFor: null })!;

    expect(old.size).toBeGreaterThan(young.size);
    expect(old.rise).toBeGreaterThan(young.rise);
    expect(old.opacity).toBeLessThan(young.opacity);
    expect(young.opacity).toBeLessThanOrEqual(TRAIL.opacity);
    expect(trailPuff({ age: TRAIL.lasts, seed: 3, goneFor: null })).toBeNull();
  });

  it('fades out at once with its grenade gone', () => {
    const there = trailPuff({ age: 0.1, seed: 3, goneFor: null })!;
    const going = trailPuff({ age: 0.1, seed: 3, goneFor: TRAIL.goes / 2 })!;

    expect(going.opacity).toBeCloseTo(there.opacity / 2, 9);
    expect(trailPuff({ age: 0.1, seed: 3, goneFor: TRAIL.goes })).toBeNull();
  });

  it('makes some puffs bigger than others', () => {
    const sizes = [1, 2, 3, 4, 5].map((seed) => trailPuff({ age: 0.2, seed, goneFor: null })!.size);

    expect(new Set(sizes).size).toBe(sizes.length);
  });
});

describe("a rocket's trail", () => {
  it('leaves its puffs as its style spaces them, thicker, and lingering longer', () => {
    const drops = dropsAlong(3.5 * ROCKET_TRAIL.spacing, 0, ROCKET_TRAIL).at;
    expect(drops).toHaveLength(3);
    expect(drops[2]).toBeCloseTo(3 * ROCKET_TRAIL.spacing, 9);
    expect(dropsAlong(100, 0, ROCKET_TRAIL).at).toHaveLength(ROCKET_TRAIL.most);

    const rocket = trailPuff({ age: 1, seed: 3, goneFor: null, style: ROCKET_TRAIL })!;
    expect(rocket.opacity).toBeGreaterThan(0);
    expect(rocket.size).toBeGreaterThan(TRAIL.size.to);
    expect(trailPuff({ age: 1, seed: 3, goneFor: null })).toBeNull();
    expect(
      trailPuff({ age: ROCKET_TRAIL.lasts, seed: 3, goneFor: null, style: ROCKET_TRAIL }),
    ).toBeNull();
  });
});
