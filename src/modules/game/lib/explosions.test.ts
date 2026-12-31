import { describe, expect, it } from 'vitest';
import type { Target } from '@/modules/game/lib/enemies';
import {
  addExplosion,
  ageExplosions,
  blastSafe,
  blastShare,
  blastShoves,
  blastWounds,
  EXPLOSION,
  exposureOf,
  sightLinesOf,
  type Heft,
  NO_EXPLOSIONS,
} from '@/modules/game/lib/explosions';
import { TEST_GRENADES, TEST_ROCKETS } from '@/modules/game/lib/fixtures';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { MOVEMENT } from '@/modules/game/lib/physics';
import { length, ZERO } from '@/modules/game/lib/vec3';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A box `size` across, its middle at `middle`. */
function boxAt(middle: Vec3, size = 1): Box {
  const half = size / 2;

  return {
    min: vec(middle.x - half, middle.y - half, middle.z - half),
    max: vec(middle.x + half, middle.y + half, middle.z + half),
  };
}

/** Someone to hit: a box 1 m across, its middle at `middle`. */
function targetAt(id: number, middle: Vec3): Target {
  return { id, ...boxAt(middle) };
}

/** Someone standing on the floor at (x, 0, 0): 80 cm across, 1.8 m tall. */
function standingAt(id: number, x: number): Target {
  return { id, min: vec(x - 0.4, 0, -0.4), max: vec(x + 0.4, 1.8, 0.4) };
}

/** A barricade a metre high across the way at x 1 to 1.6; a wall 2.6 m high there. */
const BARRICADE: Box = { min: vec(1, 0, -3), max: vec(1.6, 1, 3) };
const WALL: Box = { min: vec(1, 0, -3), max: vec(1.6, 2.6, 3) };

/** A grenade on the floor 3 m short of the barricade: someone behind it shows only their head. */
const ON_THE_FLOOR = vec(-3, 0.1, 0);

describe('addExplosion and ageExplosions', () => {
  it('keeps each a moment, a step older each step, then lets it go', () => {
    const one = addExplosion(NO_EXPLOSIONS, { at: vec(1, 0, 2), radius: 6, weapon: 'lobber' });
    const two = addExplosion(one, { at: vec(3, 1, 0), radius: 3.5, weapon: 'launcher' });

    expect(two.going).toEqual([
      { id: 1, at: vec(1, 0, 2), radius: 6, weapon: 'lobber', age: 0, among: [] },
      { id: 2, at: vec(3, 1, 0), radius: 3.5, weapon: 'launcher', age: 0, among: [] },
    ]);
    expect(two.nextId).toBe(3);

    // Half way through, and then as old as it is shown for: gone.
    const half = ageExplosions(two, EXPLOSION.shown / 2);
    expect(half.going.map(({ id, age }) => ({ id, age }))).toEqual([
      { id: 1, age: EXPLOSION.shown / 2 },
      { id: 2, age: EXPLOSION.shown / 2 },
    ]);
    expect(ageExplosions(half, EXPLOSION.shown / 2).going).toEqual([]);
  });
});

describe('blastShare', () => {
  it('is all of it at the centre, falling evenly to its edge’s share, and nothing past it', () => {
    const { blastRadius: radius, edgeDamage } = TEST_ROCKETS;

    expect(blastShare(0, TEST_ROCKETS)).toBe(1);
    expect(blastShare(radius / 2, TEST_ROCKETS)).toBeCloseTo(1 - (1 - edgeDamage) / 2, 9);
    expect(blastShare(radius, TEST_ROCKETS)).toBeCloseTo(edgeDamage, 9);
    expect(blastShare(radius + 0.01, TEST_ROCKETS)).toBe(0);
    // The spec's falloff: from its maximum to nothing.
    expect(blastShare(TEST_GRENADES.blastRadius / 4, TEST_GRENADES)).toBeCloseTo(0.75, 9);
  });

  it('is all of it within an inner radius, and falls evenly from there to its edge’s share', () => {
    const { blastRadius: radius, edgeDamage } = TEST_ROCKETS;
    const inner = radius / 2;
    const blast = { ...TEST_ROCKETS, innerRadius: inner };

    expect(blastShare(0, blast)).toBe(1);
    expect(blastShare(inner / 2, blast)).toBe(1);
    expect(blastShare(inner, blast)).toBe(1);
    // Half way from the inner radius to the edge: half way down to the edge's share.
    expect(blastShare((inner + radius) / 2, blast)).toBeCloseTo((1 + edgeDamage) / 2, 9);
    expect(blastShare(radius, blast)).toBeCloseTo(edgeDamage, 9);
    expect(blastShare(radius + 0.01, blast)).toBe(0);
  });

  it('keeps more of it on the way along a quadratic curve, and the same at both ends', () => {
    const { blastRadius: radius } = TEST_GRENADES;
    const blast = { ...TEST_GRENADES, falloff: 'quadratic' } as const;
    const inner = { ...blast, innerRadius: radius / 3 };

    expect(blastShare(0, blast)).toBe(1);
    // Nothing left at its edge: three quarters half way out.
    expect(blastShare(radius / 2, blast)).toBeCloseTo(0.75, 9);
    expect(blastShare(radius, blast)).toBeCloseTo(0, 9);
    expect(blastShare(radius, { ...blast, edgeDamage: 0.25 })).toBeCloseTo(0.25, 9);
    expect(blastShare(radius + 0.01, blast)).toBe(0);
    // From an inner radius, the same curve over what is left of the way.
    expect(blastShare(radius / 3, inner)).toBe(1);
    expect(blastShare((radius * 2) / 3, inner)).toBeCloseTo(0.75, 9);
  });

  it('is what it always was, to the bit, with neither, or with both as they are when absent', () => {
    const plain = { ...TEST_ROCKETS, innerRadius: 0, falloff: 'linear' } as const;

    for (let n = 0; n <= 100; n++) {
      const distance = (TEST_ROCKETS.blastRadius * n) / 100;
      const before = 1 - (1 - TEST_ROCKETS.edgeDamage) * (distance / TEST_ROCKETS.blastRadius);

      expect(blastShare(distance, TEST_ROCKETS)).toBe(before);
      expect(blastShare(distance, plain)).toBe(before);
    }
  });

  it('is all of it out to the radius with an inner radius at it or past it', () => {
    const { blastRadius: radius } = TEST_ROCKETS;

    for (const innerRadius of [radius, radius + 1]) {
      for (const falloff of ['linear', 'quadratic'] as const) {
        const blast = { ...TEST_ROCKETS, innerRadius, falloff };

        expect(blastShare(radius / 2, blast)).toBe(1);
        expect(blastShare(radius, blast)).toBe(1);
        expect(blastShare(radius + 0.01, blast)).toBe(0);
      }
    }
  });

  it('reaches only its centre with a radius of 0', () => {
    for (const falloff of ['linear', 'quadratic'] as const) {
      const blast = { ...TEST_ROCKETS, blastRadius: 0, falloff };

      expect(blastShare(0, blast)).toBe(1);
      expect(blastShare(0.01, blast)).toBe(0);
    }
  });
});

describe('exposureOf', () => {
  it('sees all of someone in the open, and none of someone behind a wall', () => {
    expect(exposureOf({ at: ON_THE_FLOOR, box: standingAt(1, 3), blocks: [] })).toBe(1);
    expect(exposureOf({ at: ON_THE_FLOOR, box: standingAt(1, 3), blocks: [WALL] })).toBe(0);
  });

  it('sees only the head of someone behind a barricade, from the floor short of it', () => {
    expect(exposureOf({ at: ON_THE_FLOOR, box: standingAt(1, 3), blocks: [BARRICADE] })).toBe(
      1 / 3,
    );
  });
});

describe('sightLinesOf', () => {
  it('runs a line to their legs, middle and head, each cut or not: what exposure counts', () => {
    const box = standingAt(1, 3);
    const lines = sightLinesOf({ at: ON_THE_FLOOR, box, blocks: [BARRICADE] });
    const height = box.max.y - box.min.y;

    expect(lines.map(({ to }) => to.y)).toEqual(
      EXPLOSION.sightLines.map((share) => box.min.y + height * share),
    );
    expect(lines.every(({ from }) => from === ON_THE_FLOOR)).toBe(true);
    // The barricade cuts the legs' and the middle's; the head's goes over it.
    expect(lines.map(({ clear }) => clear)).toEqual([false, false, true]);
  });
});

describe('blastWounds', () => {
  const at = vec(0, 1, 0);
  const wounds = (targets: readonly Target[], blocks: readonly Box[] = []) =>
    blastWounds({ at, blast: TEST_ROCKETS, targets, blocks });

  it('takes all of its damage off whoever it bursts against, and throws them its hardest', () => {
    expect(wounds([targetAt(1, vec(0.3, 1, 0))])).toEqual([
      {
        id: 1,
        damage: TEST_ROCKETS.blastDamage,
        knock: vec(TEST_ROCKETS.knockback, MOVEMENT.knockLift, 0),
      },
    ]);
  });

  it('throws them away from it over the floor, and off it, as hard as it hurts them', () => {
    const { blastDamage, knockback } = TEST_ROCKETS;
    // Off to one side and behind, 3 m from the burst to their middle over the floor.
    const [wound] = wounds([targetAt(1, vec(-1.8, 1.5, 2.4))]);
    const share = wound.damage / blastDamage;

    expect(share).toBeGreaterThan(TEST_ROCKETS.edgeDamage);
    expect(share).toBeLessThan(1);
    expect(wound.knock.x).toBeCloseTo((-1.8 / 3) * knockback * share, 9);
    expect(wound.knock.z).toBeCloseTo((2.4 / 3) * knockback * share, 9);
    expect(wound.knock.y).toBeCloseTo(MOVEMENT.knockLift * share, 9);
  });

  it('throws one right over or under it only up, and nobody with no knockback', () => {
    const [over] = wounds([targetAt(1, vec(0, 2.2, 0))]);
    const [still] = blastWounds({
      at,
      blast: { ...TEST_ROCKETS, knockback: 0 },
      targets: [targetAt(1, vec(0.3, 1, 0))],
      blocks: [],
    });

    expect(over.knock.x).toBe(0);
    expect(over.knock.z).toBe(0);
    expect(over.knock.y).toBeGreaterThan(0);
    expect(still.knock).toEqual(ZERO);
    expect(still.damage).toBe(TEST_ROCKETS.blastDamage);
  });

  it('takes less further out, evenly down to its edge’s share, measured to the nearest of them', () => {
    const { blastRadius: radius, blastDamage, edgeDamage } = TEST_ROCKETS;
    // Their near sides half way out, and right at the edge.
    const half = wounds([targetAt(1, vec(radius / 2 + 0.5, 1, 0))])[0];
    const edge = wounds([targetAt(2, vec(radius + 0.5, 1, 0))])[0];

    expect(half.damage).toBeCloseTo(blastDamage * (1 - (1 - edgeDamage) / 2), 9);
    expect(edge.damage).toBeCloseTo(blastDamage * edgeDamage, 9);
  });

  it('does not reach past its radius', () => {
    expect(wounds([targetAt(1, vec(TEST_ROCKETS.blastRadius + 0.6, 1, 0))])).toEqual([]);
  });

  it('is shielded by a block that hides all of them', () => {
    const wall = { min: vec(1, 0, -2), max: vec(1.2, 3, 2) };

    expect(wounds([targetAt(1, vec(2, 1, 0))], [wall])).toEqual([]);
    expect(wounds([targetAt(1, vec(2, 1, 0))])).toHaveLength(1);
  });

  it('takes off as much as it sees of them, and throws them as much: a barricade, a third', () => {
    const behind = standingAt(1, 3);
    const blast = TEST_GRENADES;
    const [open] = blastWounds({ at: ON_THE_FLOOR, blast, targets: [behind], blocks: [] });
    const [covered] = blastWounds({
      at: ON_THE_FLOOR,
      blast,
      targets: [behind],
      blocks: [BARRICADE],
    });

    expect(open.damage).toBeCloseTo(blast.blastDamage * blastShare(3 - 0.4 + 3, blast), 6);
    expect(covered.damage).toBeCloseTo(open.damage / 3, 9);
    expect(covered.knock.x).toBeCloseTo(open.knock.x / 3, 9);
    expect(covered.knock.y).toBeCloseTo(open.knock.y / 3, 9);
  });
});

describe('blastShoves', () => {
  const at = vec(0, 1, 0);
  const shoves = (things: readonly Heft[], blocks: readonly Box[] = []) =>
    blastShoves({ at, blast: TEST_ROCKETS, things, blocks });

  it('gives what it pushes an impulse away from it: twice as heavy, half as fast', () => {
    const [light, heavy] = shoves([
      { id: 1, at: vec(1, 1, 0), mass: 20 },
      { id: 2, at: vec(0, 1, -1), mass: 40 },
    ]);
    const share = blastShare(1, TEST_ROCKETS);

    expect(light.id).toBe(1);
    expect(light.impulse.x).toBeCloseTo(TEST_ROCKETS.blastPush * share, 9);
    expect(light.impulse.y).toBe(0);
    expect(heavy.impulse.z).toBeCloseTo(-TEST_ROCKETS.blastPush * share, 9);
    // The same impulse: what each goes is that over its own mass.
    expect(length(light.impulse) / 20).toBeCloseTo((2 * length(heavy.impulse)) / 40, 9);
  });

  it('never sends anything faster than `maxThrow` at its centre, however light', () => {
    // A kilogram: the impulse would send it at 200 m/s.
    const [beside, further] = shoves([
      { id: 1, at: vec(0.01, 1, 0), mass: 1 },
      { id: 2, at: vec(TEST_ROCKETS.blastRadius / 2, 1, 0), mass: 1 },
    ]);

    expect(length(beside.impulse)).toBeCloseTo(
      EXPLOSION.maxThrow * blastShare(0.01, TEST_ROCKETS),
      9,
    );
    expect(length(further.impulse)).toBeCloseTo(
      EXPLOSION.maxThrow * blastShare(TEST_ROCKETS.blastRadius / 2, TEST_ROCKETS),
      9,
    );
  });

  it('pushes one right at its centre straight up', () => {
    const [up] = shoves([{ id: 1, at, mass: 40 }]);

    expect(up.impulse).toEqual(vec(0, TEST_ROCKETS.blastPush, 0));
  });

  it('pushes nothing past its radius, behind a block, or with no push', () => {
    const wall = { min: vec(1, 0, -2), max: vec(1.2, 3, 2) };
    const near: Heft = { id: 1, at: vec(2, 1, 0), mass: 20 };

    expect(shoves([{ ...near, at: vec(TEST_ROCKETS.blastRadius + 0.1, 1, 0) }])).toEqual([]);
    expect(shoves([near], [wall])).toEqual([]);
    expect(
      blastShoves({ at, blast: { ...TEST_ROCKETS, blastPush: 0 }, things: [near], blocks: [] }),
    ).toEqual([]);
    expect(shoves([near])).toHaveLength(1);
  });
});

describe('blastSafe', () => {
  it('is whether every friend is out of the blast where it would burst', () => {
    const at = vec(0, 1, 0);
    const near = boxAt(vec(TEST_ROCKETS.blastRadius, 1, 0));
    const far = boxAt(vec(TEST_ROCKETS.blastRadius + 1, 1, 0));

    expect(blastSafe({ at, launcher: TEST_ROCKETS, friends: [far] })).toBe(true);
    expect(blastSafe({ at, launcher: TEST_ROCKETS, friends: [far, near] })).toBe(false);
    expect(blastSafe({ at, launcher: TEST_ROCKETS, friends: [] })).toBe(true);
  });
});
