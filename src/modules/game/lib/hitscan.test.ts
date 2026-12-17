import { describe, expect, it } from 'vitest';
import { castRay, type RayTarget } from '@/modules/game/lib/hitscan';
import type { Box, Vec3 } from '@/modules/game/lib/level';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A box from `min` to `max`. */
const box = (min: Vec3, max: Vec3): Box => ({ min, max });

/** Someone 1 m across and 2 m tall, standing at `(x, z)`. */
const someone = (id: number, x: number, z: number): RayTarget => ({
  id,
  min: vec(x - 0.5, 0, z - 0.5),
  max: vec(x + 0.5, 2, z + 0.5),
});

/** A wall across the way, 1 m thick, its near face `z` metres down -z. */
const wall = (z: number): Box => box(vec(-5, 0, -z - 1), vec(5, 3, -z));

/** Level, at chest height, straight down -z. */
const ahead = { origin: vec(0, 1.2, 0), direction: vec(0, 0, -1) };

describe('castRay', () => {
  it('finds the nearest of the blocks, the targets and the floor, and says which target', () => {
    expect(
      castRay({ ...ahead, far: 50, blocks: [wall(10)], targets: [someone(4, 0, -6)] }),
    ).toEqual({ distance: 5.5, point: vec(0, 1.2, -5.5), target: 4 });
    expect(castRay({ ...ahead, far: 50, blocks: [wall(3)], targets: [someone(4, 0, -6)] })).toEqual(
      { distance: 3, point: vec(0, 1.2, -3), target: null },
    );
    // Down at 45°: the floor 1.2 m off.
    const down = { origin: vec(0, 1.2, 0), direction: vec(0, -Math.SQRT1_2, -Math.SQRT1_2) };
    expect(castRay({ ...down, far: 50, blocks: [wall(10)] })?.distance).toBeCloseTo(
      1.2 * Math.SQRT2,
    );
    expect(castRay({ ...down, far: 50, blocks: [wall(10)] })?.target).toBeNull();
  });

  it('hits only what it is given: whoever is left out is gone through', () => {
    const behind = someone(9, 0, -6);

    expect(castRay({ ...ahead, far: 50, blocks: [], targets: [behind] })?.target).toBe(9);
    expect(castRay({ ...ahead, far: 50, blocks: [] })).toBeNull();
  });

  it('counts a hit at `near` and at `far`, and none past either', () => {
    const at = (near: number, far: number) =>
      castRay({ ...ahead, near, far, blocks: [wall(10)] })?.distance ?? null;

    expect(at(0, 10)).toBe(10);
    expect(at(0, 9.99)).toBeNull();
    expect(at(10, 50)).toBe(10);
    expect(at(10.01, 50)).toBeNull();
  });

  it('hits, at the same distance, a block first, then the targets in their order, then the floor', () => {
    // A wall and two people whose near faces are all 4 m off.
    const flush = box(vec(-5, 0, -5), vec(5, 3, -4));
    const one = { id: 1, min: vec(-0.5, 0, -4.5), max: vec(0.5, 2, -4) };
    const two = { id: 2, min: vec(-0.5, 0, -4.5), max: vec(0.5, 2, -4) };

    expect(castRay({ ...ahead, far: 50, blocks: [flush], targets: [one, two] })?.target).toBeNull();
    expect(castRay({ ...ahead, far: 50, blocks: [], targets: [one, two] })?.target).toBe(1);
    expect(castRay({ ...ahead, far: 50, blocks: [], targets: [two, one] })?.target).toBe(2);
    // Down at 45° from 1 m up: the floor 1 m on, where someone's face is too.
    const down = { origin: vec(0, 1, 0), direction: vec(0, -Math.SQRT1_2, -Math.SQRT1_2) };
    const atFloor = { id: 3, min: vec(-0.5, 0, -1.5), max: vec(0.5, 2, -1) };
    expect(castRay({ ...down, far: 50, blocks: [], targets: [atFloor] })?.target).toBe(3);
  });

  it('meets at once a block it starts in, and the floor it starts under', () => {
    // A muzzle inside a wall: what it fires hits the wall, at the muzzle.
    const inside = box(vec(-5, 0, -0.5), vec(5, 3, 0.5));
    expect(castRay({ ...ahead, far: 50, blocks: [inside], targets: [someone(1, 0, -6)] })).toEqual({
      distance: 0,
      point: ahead.origin,
      target: null,
    });
    // Under the floor going down: in it at once; going up: out of it, and nothing else.
    const under = vec(0, -0.2, 0);
    expect(
      castRay({ origin: under, direction: vec(0, -1, 0), far: 50, blocks: [] })?.distance,
    ).toBe(0);
    expect(castRay({ origin: under, direction: vec(0, 1, 0), far: 50, blocks: [] })).toBeNull();
  });

  it('meets nothing pointing into the open sky', () => {
    expect(
      castRay({ origin: vec(0, 1, 0), direction: vec(0, 1, 0), far: 500, blocks: [wall(5)] }),
    ).toBeNull();
  });
});
