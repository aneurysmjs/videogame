import { describe, expect, it } from 'vitest';
import type { LevelDefinition } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_LEVEL_DEFINITION } from '@/modules/game/lib/fixtures';
import { at, COVER, pillar } from '@/modules/game/lib/level';
import {
  addBlock,
  addPatrol,
  floorPointOf,
  lookOf,
  MIN_SIDE,
  moveBlock,
  moveSpawn,
  newLevel,
  PLAIN_BLOCK,
  removeBlock,
  removePatrol,
  resizeBlock,
  resizeFloor,
  restyleBlock,
  snap,
  withLevel,
} from '@/modules/workbench/lib/levelEditor';

/** A small level: one pillar in the middle of a floor ten from it each way. */
const LEVEL: LevelDefinition = {
  ...newLevel({ id: 'drawn', name: 'Drawn' }),
  halfExtent: 10,
  spawn: at(0, 7),
  blocks: [pillar(0, 0)],
};

describe('snap', () => {
  it('puts a place on the half unit nearest it, never at -0', () => {
    expect([0.2, 0.3, 1.74, -0.2, -2.26].map(snap)).toEqual([0, 0.5, 1.5, 0, -2.5]);
    expect(Object.is(snap(-0.1), 0)).toBe(true);
  });
});

describe('moveBlock', () => {
  it('moves a block by a snapped step, its height untouched', () => {
    const [moved] = moveBlock(LEVEL, { index: 0, by: { x: 2.3, z: -1.1 } }).blocks;

    expect(moved.min).toEqual({ x: 1.5, y: 0, z: -2 });
    expect(moved.max).toEqual({ x: 3.5, y: COVER.pillar.height, z: 0 });
  });

  it('stops a block at the floor’s edge', () => {
    const [moved] = moveBlock(LEVEL, { index: 0, by: { x: 30, z: -30 } }).blocks;

    expect(moved.max.x).toBe(10);
    expect(moved.min.z).toBe(-10);
  });

  it('changes nothing it is given', () => {
    const before = structuredClone(LEVEL);
    moveBlock(LEVEL, { index: 0, by: { x: 1, z: 1 } });

    expect(LEVEL).toEqual(before);
  });
});

describe('resizeBlock', () => {
  it('moves one side to a snapped place', () => {
    const [wider] = resizeBlock(LEVEL, { index: 0, edge: 'east', to: 3.2 }).blocks;
    const [deeper] = resizeBlock(LEVEL, { index: 0, edge: 'north', to: -2.4 }).blocks;

    expect(wider.max.x).toBe(3);
    expect(wider.min.x).toBe(-1);
    expect(deeper.min.z).toBe(-2.5);
  });

  it('never makes a block thinner than its least side, nor wider than the floor', () => {
    const [thin] = resizeBlock(LEVEL, { index: 0, edge: 'west', to: 5 }).blocks;
    const [wide] = resizeBlock(LEVEL, { index: 0, edge: 'south', to: 40 }).blocks;

    expect(thin.max.x - thin.min.x).toBe(MIN_SIDE);
    expect(wide.max.z).toBe(10);
  });
});

describe('addBlock', () => {
  it('adds each kind with its sizes, last, where it is put', () => {
    const kinds = ['wall', 'pillar', 'barricade', 'block'] as const;
    const level = kinds.reduce(
      (each, kind) => addBlock(each, { kind, at: { x: 4.2, z: 4 } }),
      LEVEL,
    );
    const [wall, column, barricade, plain] = level.blocks.slice(1);

    expect(level.blocks.map(({ kind }) => kind)).toEqual(['pillar', ...kinds]);
    expect(wall).toMatchObject({ min: { x: 2, z: 3.6 }, max: { x: 6, y: COVER.wall.height } });
    expect(column.max.y).toBe(COVER.pillar.height);
    expect(barricade.max.y).toBe(COVER.barricade.height);
    expect(plain).toMatchObject({ color: PLAIN_BLOCK.color, max: { y: PLAIN_BLOCK.height } });
  });

  it('brings one put past the edge onto the floor', () => {
    const [, wall] = addBlock(LEVEL, { kind: 'wall', at: { x: 9.5, z: 0 } }).blocks;

    expect(wall.max.x).toBe(10);
  });

  it('takes one away again', () => {
    expect(removeBlock(addBlock(LEVEL, { kind: 'wall', at: { x: 4, z: 4 } }), 1)).toEqual(LEVEL);
  });
});

describe('restyleBlock', () => {
  it('gives cover its kind’s height and colour, and a plain block the height asked', () => {
    const asWall = restyleBlock(LEVEL, {
      index: 0,
      look: { kind: 'wall', prop: null, height: 9 },
    }).blocks[0];
    const asBlock = restyleBlock(LEVEL, {
      index: 0,
      look: { kind: 'block', prop: null, height: 0.5 },
    }).blocks[0];

    expect(asWall).toMatchObject({
      kind: 'wall',
      color: COVER.wall.color,
      max: { y: COVER.wall.height },
    });
    expect(asBlock).toMatchObject({ kind: 'block', color: PLAIN_BLOCK.color, max: { y: 0.5 } });
    expect(asBlock.min).toEqual(LEVEL.blocks[0].min);
  });

  it('dresses a block in a prop, and takes it off again', () => {
    const look = lookOf(LEVEL.blocks[0]);
    const dressed = restyleBlock(LEVEL, { index: 0, look: { ...look, prop: 'crate' } });
    const bare = restyleBlock(dressed, { index: 0, look });

    expect(dressed.blocks[0].prop).toBe('crate');
    expect(bare).toEqual(LEVEL);
  });
});

describe('the spawn and the patrols', () => {
  it('moves the spawn to a snapped place on the floor', () => {
    expect(moveSpawn(LEVEL, { x: 3.3, z: 12 }).spawn).toEqual(at(3.5, 9.5));
  });

  it('brings the spawn onto a floor made smaller than where it was', () => {
    expect(resizeFloor(LEVEL, 6)).toMatchObject({ halfExtent: 6, spawn: at(0, 5.5) });
    expect(resizeFloor(LEVEL, 20).spawn).toEqual(LEVEL.spawn);
  });

  it('adds a patrol through snapped points, and takes it away', () => {
    const level = addPatrol(LEVEL, [
      { x: -3.1, z: -3 },
      { x: 3, z: -2.9 },
    ]);

    expect(level.enemies).toEqual([{ patrol: [at(-3, -3), at(3, -3)] }]);
    expect(removePatrol(level, 0)).toEqual(LEVEL);
  });
});

describe('withLevel', () => {
  it('puts a level in place of the one with its id, or adds it, in order of id', () => {
    const moved = { ...TEST_LEVEL_DEFINITION, spawn: at(1, 6) };

    expect(withLevel(TEST_CONTENT, moved).levels).toEqual([moved]);
    expect(withLevel(TEST_CONTENT, LEVEL).levels.map(({ id }) => id)).toEqual([
      'drawn',
      TEST_LEVEL_DEFINITION.id,
    ]);
  });
});

describe('floorPointOf', () => {
  it('finds the floor under the pointer on a square map, north at the top', () => {
    const rect = { left: 100, top: 50, width: 400, height: 400 };

    expect(floorPointOf({ client: { x: 300, y: 250 }, rect, reach: 12 })).toEqual({ x: 0, z: 0 });
    expect(floorPointOf({ client: { x: 100, y: 50 }, rect, reach: 12 })).toEqual({
      x: -12,
      z: -12,
    });
  });

  it('allows for the bands either side of a map drawn in a box wider than it is tall', () => {
    const rect = { left: 0, top: 0, width: 600, height: 400 };

    expect(floorPointOf({ client: { x: 100, y: 0 }, rect, reach: 10 })).toEqual({ x: -10, z: -10 });
    expect(floorPointOf({ client: { x: 500, y: 400 }, rect, reach: 10 })).toEqual({ x: 10, z: 10 });
  });
});
