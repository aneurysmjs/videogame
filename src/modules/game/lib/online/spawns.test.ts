import { describe, expect, it } from 'vitest';
import { CONTENT } from '@/modules/game/infra/content';
import { TEST_LEVEL } from '@/modules/game/lib/fixtures';
import { at, cover, type Level, pillar, type Vec3 } from '@/modules/game/lib/level';
import { SPAWNS, type SpawnLevel, spawnsOf } from '@/modules/game/lib/online/spawns';
import { overlaps, PLAYER_SIZE, playerBox } from '@/modules/game/lib/physics';
import { clearLine } from '@/modules/game/lib/ray';

/** Whether a player can start at `spot` on `level`: on its floor, in no block. */
function isFree(spot: Vec3, level: SpawnLevel): boolean {
  const limit = level.halfExtent - PLAYER_SIZE.width / 2;

  return (
    Math.abs(spot.x) <= limit &&
    Math.abs(spot.z) <= limit &&
    level.blocks.every((block) => !overlaps(playerBox(spot), block))
  );
}

/** `level` with `blocks` added. */
function withBlocks(level: Level, ...blocks: Level['blocks']): Level {
  return { ...level, blocks: [...level.blocks, ...blocks] };
}

describe('spawnsOf', () => {
  it('gives two spawns on every shipped level: its own, and one free beside it in sight', () => {
    expect(CONTENT.levels.length).toBeGreaterThan(0);
    for (const level of CONTENT.levels) {
      const spawns = spawnsOf(level, 2);
      const [first, second] = spawns;
      const chest = (spot: Vec3) => ({ ...spot, y: spot.y + SPAWNS.sightHeight });

      expect(spawns, level.id).toHaveLength(2);
      expect(first, level.id).toEqual(level.spawn);
      expect(isFree(second, level), level.id).toBe(true);
      expect(clearLine(chest(first), chest(second), level.blocks), level.id).toBe(true);
      expect(Math.hypot(first.x - second.x, first.z - second.z), level.id).toBeGreaterThanOrEqual(
        SPAWNS.apart,
      );
    }
  });

  it('starts the first seat on the level’s spawn, and the next 2 m to her right', () => {
    expect(spawnsOf(TEST_LEVEL, 2)).toEqual([TEST_LEVEL.spawn, at(2, 6)]);
  });

  it('tries the next place when one is inside a block', () => {
    const blocked = withBlocks(TEST_LEVEL, pillar(2, 6));

    expect(spawnsOf(blocked, 2)).toEqual([TEST_LEVEL.spawn, at(-2, 6)]);
  });

  it('never starts a seat behind a wall from the spawn', () => {
    // Her right is free, but a wall stands between it and the spawn.
    const walled = withBlocks(TEST_LEVEL, cover('wall', { x: 1, z: 6, length: 2, along: 'z' }));

    expect(isFree(at(2, 6), walled)).toBe(true);
    expect(spawnsOf(walled, 2)).toEqual([TEST_LEVEL.spawn, at(-2, 6)]);
  });

  it('never starts a seat off the floor', () => {
    const narrow: Level = { ...TEST_LEVEL, halfExtent: 2.5, spawn: at(1, 0), blocks: [] };
    const [, second] = spawnsOf(narrow, 2);

    // Her right (3, 0) is off a floor that ends at 2.5: her left is not.
    expect(second).toEqual(at(-1, 0));
  });

  it('gives fewer when the level has no room for them', () => {
    const cramped: Level = { ...TEST_LEVEL, halfExtent: 1, spawn: at(0, 0), blocks: [] };

    expect(spawnsOf(cramped, 2)).toEqual([at(0, 0)]);
  });

  it('gives as many as a room has seats, each apart from the others', () => {
    const spawns = spawnsOf(TEST_LEVEL, 4);

    expect(spawns).toHaveLength(4);
    for (const [index, spawn] of spawns.entries()) {
      expect(isFree(spawn, TEST_LEVEL)).toBe(true);
      for (const other of spawns.slice(index + 1)) {
        expect(Math.hypot(spawn.x - other.x, spawn.z - other.z)).toBeGreaterThanOrEqual(
          SPAWNS.apart,
        );
      }
    }
  });

  it('is the same every time, and leaves the level as it was', () => {
    const before = structuredClone(TEST_LEVEL);

    expect(spawnsOf(TEST_LEVEL, 3)).toEqual(spawnsOf(TEST_LEVEL, 3));
    expect(spawnsOf(TEST_LEVEL, 3)[0]).not.toBe(TEST_LEVEL.spawn);
    expect(TEST_LEVEL).toEqual(before);
  });
});
