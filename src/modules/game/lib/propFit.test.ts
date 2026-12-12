import { describe, expect, it } from 'vitest';
import type { Box } from '@/modules/game/lib/level';
import {
  placedBox,
  type PropPlacement,
  propPlacements,
  QUARTER_TURN,
} from '@/modules/game/lib/propFit';

function box(min: [number, number, number], max: [number, number, number]): Box {
  return { min: { x: min[0], y: min[1], z: min[2] }, max: { x: max[0], y: max[1], z: max[2] } };
}

/** Every corner of `actual` within a millimetre of `expected`'s. */
function expectBox(actual: Box, expected: Box): void {
  for (const corner of ['min', 'max'] as const) {
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(actual[corner][axis], `${corner}.${axis}`).toBeCloseTo(expected[corner][axis], 3);
    }
  }
}

/** Whether `inner` is inside `outer`, to a millimetre. */
function inside(inner: Box, outer: Box): boolean {
  return (['x', 'y', 'z'] as const).every(
    (axis) =>
      inner.min[axis] >= outer.min[axis] - 1e-3 && inner.max[axis] <= outer.max[axis] + 1e-3,
  );
}

/** A wall segment modelled along x, in centimetres, off-centre: 200 long, 100 high, 20 thick. */
const SEGMENT = box([-50, 0, -10], [150, 100, 10]);
/** A barrel: 60 across, 90 high, standing on its middle. */
const BARREL = box([-30, -45, -30], [30, 45, 30]);

describe('propPlacements', () => {
  it('stretches a model to fill the box on every axis', () => {
    const target = box([2, 0, -1], [7, 2.6, -0.2]);
    const [placement, ...rest] = propPlacements({ model: SEGMENT, box: target, fit: 'stretch' });

    expect(rest).toEqual([]);
    expect(placement.turn).toBe(0);
    expectBox(placedBox(SEGMENT, placement), target);
  });

  it('turns a model a quarter to lay its long side along a box that runs the other way', () => {
    // A wall running along z: the segment, modelled along x, is turned to run along it.
    const target = box([-0.4, 0, -12.5], [0.4, 2.6, -7.5]);
    const [placement] = propPlacements({ model: SEGMENT, box: target, fit: 'stretch' });

    expect(placement.turn).toBe(QUARTER_TURN);
    // Its 200 cm are stretched to the box's 5 units; its 20 cm to the box's 0.8.
    expect(placement.scale.x).toBeCloseTo(5 / 200);
    expect(placement.scale.z).toBeCloseTo(0.8 / 20);
    expectBox(placedBox(SEGMENT, placement), target);
  });

  it('contains a model: one scale, in the middle of the box, on its floor', () => {
    const target = box([1, 0.5, 1], [3, 4.5, 2]);
    const [placement] = propPlacements({ model: BARREL, box: target, fit: 'contain' });
    const drawn = placedBox(BARREL, placement);

    // The box's depth (1) is the tightest: 60 cm across becomes 1.
    expect(placement.scale).toEqual({ x: 1 / 60, y: 1 / 60, z: 1 / 60 });
    expectBox(drawn, box([1.5, 0.5, 1], [2.5, 0.5 + 1.5, 2]));
    expect(inside(drawn, target)).toBe(true);
  });

  it('tiles a wall with as many segments as keep their proportions, end to end', () => {
    // 7.8 long and 2.6 high: the segment, 2 by 1, is 5.2 long at that height, so the wall takes
    // 1.5 of them, rounded to 2, each a little squeezed.
    const target = box([-3.9, 0, 4.6], [3.9, 2.6, 5.4]);
    const placements = propPlacements({ model: SEGMENT, box: target, fit: 'tile' });
    const drawn = placements.map((each) => placedBox(SEGMENT, each));

    expect(placements).toHaveLength(2);
    expectBox(drawn[0], box([-3.9, 0, 4.6], [0, 2.6, 5.4]));
    expectBox(drawn[1], box([0, 0, 4.6], [3.9, 2.6, 5.4]));
  });

  it('tiles along z too, turning the segment, and never leaves the box', () => {
    const target = box([10, 0, -20], [10.8, 1, -10]);
    const placements: PropPlacement[] = propPlacements({
      model: SEGMENT,
      box: target,
      fit: 'tile',
    });
    const drawn = placements.map((each) => placedBox(SEGMENT, each));

    // 1 high: a segment is 2 long, so ten units take five.
    expect(placements).toHaveLength(5);
    expect(placements.every(({ turn }) => turn === QUARTER_TURN)).toBe(true);
    for (const [at, each] of drawn.entries()) {
      expectBox(each, box([10, 0, -20 + at * 2], [10.8, 1, -18 + at * 2]));
      expect(inside(each, target)).toBe(true);
    }
  });

  it('tiles a box shorter than one segment with a single one, squeezed to fit', () => {
    const target = box([0, 0, 0], [1, 2.6, 0.8]);
    const placements = propPlacements({ model: SEGMENT, box: target, fit: 'tile' });

    expect(placements).toHaveLength(1);
    expectBox(placedBox(SEGMENT, placements[0]), target);
  });

  it('leaves a flat model flat, rather than stretching nothing to the box', () => {
    const decal = box([-1, 0, -1], [1, 0, 1]);
    const target = box([0, 0, 0], [4, 1, 4]);

    for (const fit of ['stretch', 'contain', 'tile'] as const) {
      const placements = propPlacements({ model: decal, box: target, fit });
      for (const placement of placements) {
        expect({ fit, finite: Number.isFinite(placement.scale.y) }).toEqual({ fit, finite: true });
        expect({ fit, inside: inside(placedBox(decal, placement), target) }).toEqual({
          fit,
          inside: true,
        });
      }
    }
  });
});
