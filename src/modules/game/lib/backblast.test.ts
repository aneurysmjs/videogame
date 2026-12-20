import { describe, expect, it } from 'vitest';
import {
  addBackblast,
  ageBackblasts,
  BACKBLAST,
  type BackblastCone,
  backblastHurts,
  backblastOf,
  backblastWounds,
  inBackblast,
  NO_BACKBLASTS,
} from '@/modules/game/lib/backblast';
import type { Target } from '@/modules/game/lib/enemies';
import { TEST_BACKBLAST_ROCKETS, TEST_ROCKETS } from '@/modules/game/lib/fixtures';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { ROCKET } from '@/modules/game/lib/rockets';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A tube on her shoulder at (0, 1.5, 0), pointed along −z: its backblast goes along +z. */
const CONE: BackblastCone = { from: vec(0, 1.5, 0), way: vec(0, 0, 1) };
const TUNING = TEST_BACKBLAST_ROCKETS;

/** Someone standing at (x, z): a box 0.6 m across and 1.8 m high. */
function standingAt(id: number, x: number, z: number): Target {
  return { id, min: vec(x - 0.3, 0, z - 0.3), max: vec(x + 0.3, 1.8, z + 0.3) };
}

const inIt = (box: Box) => inBackblast(box, { cone: CONE, tuning: TUNING });

describe('backblastOf', () => {
  it('comes out of the back of the tube, where it turns, and goes back along it', () => {
    const shot = { origin: vec(0.3, 1.5, -1), target: vec(0.3, 1.5, -11) };

    const cone = backblastOf({ shot, back: 1 });

    expect(cone?.from).toEqual(vec(0.3, 1.5, 0));
    expect(cone?.way.x).toBeCloseTo(0, 9);
    expect(cone?.way.y).toBeCloseTo(0, 9);
    expect(cone?.way.z).toBeCloseTo(1, 9);
  });

  it('is none for a shot that goes nowhere', () => {
    const shot = { origin: vec(1, 1, 1), target: vec(1, 1, 1) };

    expect(backblastOf({ shot, back: 1 })).toBeNull();
  });
});

describe('inBackblast', () => {
  it('takes in whoever is behind the tube, as far as it reaches and as wide as it opens', () => {
    // Right behind, and off to the side within its 30° either way.
    expect(inIt(standingAt(1, 0, 2))).toBe(true);
    expect(inIt(standingAt(2, 1, 3))).toBe(true);
    // Right at the back of the tube: the one who holds it is in it, as far as this goes.
    expect(inIt(standingAt(3, 0, 0))).toBe(true);
  });

  it('leaves out whoever is past its reach, to its side, or in front of the tube', () => {
    expect(inIt(standingAt(1, 0, TUNING.backblastLength + 0.5))).toBe(false);
    expect(inIt(standingAt(2, 2.5, 1.5))).toBe(false);
    expect(inIt(standingAt(3, 0, -2))).toBe(false);
  });
});

describe('backblastHurts', () => {
  it('is whether it takes or throws anything, and reaches anywhere', () => {
    expect(backblastHurts(TUNING)).toBe(true);
    expect(backblastHurts(TEST_ROCKETS)).toBe(false);
    expect(backblastHurts({ ...TUNING, backblastDamage: 0 })).toBe(true);
    expect(backblastHurts({ ...TUNING, backblastLength: 0 })).toBe(false);
  });
});

describe('backblastWounds', () => {
  const wounds = (targets: readonly Target[], blocks: readonly Box[] = []) =>
    backblastWounds({ cone: CONE, tuning: TUNING, by: ROCKET.player, targets, blocks });

  it('hurts whoever is behind the tube, the nearer the more, and throws them back', () => {
    const [near, far] = wounds([standingAt(1, 0, 1), standingAt(2, 0, 3)]);

    expect(near.id).toBe(1);
    expect(far.id).toBe(2);
    expect(near.damage).toBeGreaterThan(far.damage);
    expect(near.damage).toBeLessThanOrEqual(TUNING.backblastDamage);
    expect(far.damage).toBeGreaterThan(0);
    // Back along the way it goes, and as hard as it hurts them.
    expect(near.knock.z).toBeGreaterThan(far.knock.z);
    expect(far.knock.z).toBeGreaterThan(0);
    expect(near.knock.x).toBeCloseTo(0, 9);
  });

  it('goes past the one who fired it, and leaves out whoever is not in it', () => {
    const her = { ...standingAt(ROCKET.player, 0, 0.2) };

    expect(wounds([her, standingAt(2, 0, -2), standingAt(3, 3, 1)])).toEqual([]);
  });

  it('is shielded by a block between', () => {
    const wall: Box = { min: vec(-2, 0, 1), max: vec(2, 3, 1.3) };

    expect(wounds([standingAt(1, 0, 2.5)], [wall])).toEqual([]);
  });

  it('does nothing from a launcher whose backblast hurts no one', () => {
    expect(
      backblastWounds({
        cone: CONE,
        tuning: TEST_ROCKETS,
        by: ROCKET.player,
        targets: [standingAt(1, 0, 1)],
        blocks: [],
      }),
    ).toEqual([]);
  });
});

describe('the backblasts drawn', () => {
  it('keeps each a moment to be drawn, a step older each step, then lets it go', () => {
    const one = addBackblast(NO_BACKBLASTS, {
      cone: CONE,
      weapon: 'launcher',
      by: 7,
      reach: 4,
      angle: 60,
    });
    const steps = Math.ceil(BACKBLAST.shown * 60);
    let state = one;
    for (let n = 0; n < steps - 1; n++) {
      state = ageBackblasts(state, 1 / 60);
    }

    expect(one.going).toEqual([
      { id: 1, ...CONE, weapon: 'launcher', by: 7, reach: 4, angle: 60, age: 0 },
    ]);
    expect(one.nextId).toBe(2);
    expect(state.going).toHaveLength(1);
    expect(ageBackblasts(state, 1 / 60).going).toEqual([]);
  });
});
