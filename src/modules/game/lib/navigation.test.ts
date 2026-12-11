import { describe, expect, it } from 'vitest';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { createNavGrid, findPath, isWalkable, lineWalkable } from '@/modules/game/lib/navigation';

const RADIUS = 0.5;
const HEIGHT = 1.5;

interface BoxParams {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  minY?: number;
  maxY?: number;
}

function box({ minX, minZ, maxX, maxZ, minY = 0, maxY = 2 }: BoxParams): Box {
  return { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } };
}

function at(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

/** A wall across the x axis at x = 0, from z = -5 to 5. */
const wall: Colliders = {
  halfExtent: 15,
  blocks: [box({ minX: -0.5, minZ: -5, maxX: 0.5, maxZ: 5 })],
};
const grid = createNavGrid(wall, { radius: RADIUS, height: HEIGHT });

describe('createNavGrid', () => {
  it('keeps walkers a radius clear of blocks', () => {
    expect(isWalkable(grid, at(0, 0))).toBe(false);
    expect(isWalkable(grid, at(-0.8, 0))).toBe(false);
    expect(isWalkable(grid, at(-1.3, 0))).toBe(true);
    expect(isWalkable(grid, at(0, 5.8))).toBe(true);
  });

  it('lets walkers under blocks that start above their heads', () => {
    const ledge = createNavGrid(
      {
        halfExtent: 15,
        blocks: [box({ minX: -2, minZ: -2, maxX: 2, maxZ: 2, minY: 1.6, maxY: 2 })],
      },
      { radius: RADIUS, height: HEIGHT },
    );

    expect(isWalkable(ledge, at(0, 0))).toBe(true);
  });

  it('keeps walkers inside the map', () => {
    expect(isWalkable(grid, at(14.9, 0))).toBe(false);
    expect(isWalkable(grid, at(14, 0))).toBe(true);
  });
});

describe('lineWalkable', () => {
  it('is false through a block and true across open floor', () => {
    expect(lineWalkable(grid, at(-5, 0), at(5, 0))).toBe(false);
    expect(lineWalkable(grid, at(-5, 8), at(5, 8))).toBe(true);
  });
});

describe('findPath', () => {
  it('goes straight when the way is clear', () => {
    expect(findPath(grid, at(-5, 8), at(5, 8))).toEqual([at(5, 8)]);
  });

  it('finds a way round a wall: every leg is walkable, and it ends at the goal', () => {
    const from = at(-5, 0);
    const to = at(5, 0);
    const path = findPath(grid, from, to);

    expect(path).not.toBeNull();
    expect(path?.at(-1)).toEqual(to);

    let previous = from;
    for (const point of path ?? []) {
      expect(lineWalkable(grid, previous, point)).toBe(true);
      previous = point;
    }
    // Pulled straight: round one end of the wall takes a couple of turns, not dozens of cells.
    expect(path?.length).toBeLessThanOrEqual(4);
  });

  it('heads for the nearest place it can stand when the goal is inside a block', () => {
    const path = findPath(grid, at(-5, 0), at(0, 0));
    const end = path?.at(-1);

    expect(end).toBeDefined();
    expect(isWalkable(grid, end as Vec3)).toBe(true);
    expect(Math.hypot(end?.x ?? 99, end?.z ?? 99)).toBeLessThan(1.5);
  });

  it('is null when there is no way there', () => {
    // A closed pen around (8, 8).
    const pen: Colliders = {
      halfExtent: 15,
      blocks: [
        box({ minX: 5, minZ: 5, maxX: 11, maxZ: 5.5 }),
        box({ minX: 5, minZ: 10.5, maxX: 11, maxZ: 11 }),
        box({ minX: 5, minZ: 5, maxX: 5.5, maxZ: 11 }),
        box({ minX: 10.5, minZ: 5, maxX: 11, maxZ: 11 }),
      ],
    };
    const penGrid = createNavGrid(pen, { radius: RADIUS, height: HEIGHT });

    expect(findPath(penGrid, at(-5, -5), at(8, 8))).toBeNull();
  });
});
