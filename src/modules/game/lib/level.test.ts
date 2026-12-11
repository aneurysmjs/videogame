import { describe, expect, it } from 'vitest';
import { ENEMY } from '@/modules/game/lib/enemies';
import { type Box, COVER, level, type Vec3 } from '@/modules/game/lib/level';
import { createNavGrid, isWalkable } from '@/modules/game/lib/navigation';
import { PLAYER_SIZE, playerBox } from '@/modules/game/lib/physics';
import { rayEntersBox } from '@/modules/game/lib/ray';
import { HOLDS } from '@/modules/game/lib/weapon';

/** A block grown by `margin` on x and z, so a thin ray stands in for a body that wide. */
function grow(box: Box, margin: number): Box {
  return {
    min: { x: box.min.x - margin, y: box.min.y, z: box.min.z - margin },
    max: { x: box.max.x + margin, y: box.max.y, z: box.max.z + margin },
  };
}

/** How far `point` is from a block's footprint on the floor. */
function distanceTo(point: Vec3, box: Box): number {
  return Math.hypot(
    Math.max(box.min.x - point.x, 0, point.x - box.max.x),
    Math.max(box.min.z - point.z, 0, point.z - box.max.z),
  );
}

/** The floor as the enemies walk it, and every place on it a unit apart. */
const grid = createNavGrid(level, { radius: ENEMY.width / 2 + 0.1, height: ENEMY.height });
const floor: Vec3[] = [];

for (let x = -level.halfExtent + 1; x < level.halfExtent; x++) {
  for (let z = -level.halfExtent + 1; z < level.halfExtent; z++) {
    if (isWalkable(grid, { x, y: 0, z })) {
      floor.push({ x, y: 0, z });
    }
  }
}

describe('level', () => {
  it('has every patrol walkable: no route crosses a block or leaves the map', () => {
    for (const [index, { patrol }] of level.enemies.entries()) {
      for (const [i, from] of patrol.entries()) {
        const to = patrol[(i + 1) % patrol.length];
        const length = Math.hypot(to.x - from.x, to.z - from.z);

        expect(Math.abs(from.x), `enemy ${index} inside the map`).toBeLessThan(
          level.halfExtent - ENEMY.width,
        );
        expect(Math.abs(from.z), `enemy ${index} inside the map`).toBeLessThan(
          level.halfExtent - ENEMY.width,
        );

        if (length === 0) {
          continue;
        }

        // Half a body's width either side, plus a little room.
        const direction = { x: (to.x - from.x) / length, y: 0, z: (to.z - from.z) / length };
        const feet = { ...from, y: 0.1 };

        for (const block of level.blocks) {
          const hit = rayEntersBox(feet, direction, grow(block, ENEMY.width / 2 + 0.1));

          expect(
            hit === null || hit > length,
            `enemy ${index}'s route from point ${i} runs into a block`,
          ).toBe(true);
        }
      }
    }
  });

  it('starts every enemy clear of the player', () => {
    const player = playerBox(level.spawn);

    for (const { patrol } of level.enemies) {
      const distance = Math.hypot(patrol[0].x - level.spawn.x, patrol[0].z - level.spawn.z);

      expect(distance).toBeGreaterThan(player.max.x - player.min.x + ENEMY.width + 4);
    }
  });

  it('has walls that hide whoever stands behind them, and barricades that are shot over', () => {
    for (const tall of [COVER.wall, COVER.pillar]) {
      expect(tall.height).toBeGreaterThan(PLAYER_SIZE.height);
      expect(tall.height).toBeGreaterThan(ENEMY.height);
    }

    // Under an enemy's eye and everybody's weapon, with room for the shot to pass.
    expect(COVER.barricade.height).toBeLessThan(ENEMY.eyeHeight - 0.1);
    for (const hold of Object.values(HOLDS)) {
      expect(COVER.barricade.height).toBeLessThan(hold.height - 0.1);
    }
  });

  it('has something to hide behind near every place on the floor', () => {
    // Standing on the floor and taller than an enemy: nothing of it shows over the top.
    const hides = level.blocks.filter((block) => block.min.y <= 0 && block.max.y > ENEMY.height);
    const nearest = floor.map((place) =>
      Math.min(...hides.map((block) => distanceTo(place, block))),
    );
    const sorted = [...nearest].sort((a, b) => a - b);

    // Nowhere, not even in a corner of the map, is further from it than enemies fight from...
    expect(Math.max(...nearest)).toBeLessThan(ENEMY.farRange);
    // ...and most places are a short dash from it.
    expect(sorted[Math.floor(sorted.length / 2)]).toBeLessThan(4);
    expect(sorted[Math.floor(sorted.length * 0.9)]).toBeLessThan(ENEMY.nearRange + 1);
  });

  it('closes off no part of the floor: a walker gets everywhere from the spawn', () => {
    const { size, origin, cellSize, walkable } = grid;
    const cellOf = (value: number) => Math.floor((value - origin) / cellSize);
    const start = cellOf(level.spawn.z) * size + cellOf(level.spawn.x);
    const reached = new Set([start]);
    const queue = [start];

    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      const x = next % size;
      const z = Math.floor(next / size);
      const around = [
        x > 0 ? next - 1 : -1,
        x < size - 1 ? next + 1 : -1,
        z > 0 ? next - size : -1,
        z < size - 1 ? next + size : -1,
      ];

      for (const cell of around) {
        if (cell >= 0 && walkable[cell] === 1 && !reached.has(cell)) {
          reached.add(cell);
          queue.push(cell);
        }
      }
    }

    expect(walkable[start]).toBe(1);
    expect(reached.size).toBe(walkable.reduce((count, open) => count + open, 0));
  });

  it('leaves room to walk round every block: between two of them, and along the edge', () => {
    // Blocks that touch (the staircase) are one obstacle. Any other two are far enough apart
    // that the grid enemies walk on has a cell between them: a gap the player can squeeze
    // through and they cannot is a way out of every fight.
    const room = ENEMY.width + 0.2 + grid.cellSize;
    const standing = level.blocks.filter((block) => block.min.y < ENEMY.height);
    const tight: string[] = [];

    for (const [i, one] of standing.entries()) {
      const edge = Math.min(
        level.halfExtent - one.max.x,
        level.halfExtent - one.max.z,
        one.min.x + level.halfExtent,
        one.min.z + level.halfExtent,
      );

      expect(edge, `block ${i} and the edge of the map`).toBeGreaterThan(room);

      for (const [j, other] of standing.entries()) {
        const gap = Math.hypot(
          Math.max(one.min.x - other.max.x, other.min.x - one.max.x, 0),
          Math.max(one.min.z - other.max.z, other.min.z - one.max.z, 0),
        );

        if (gap > 0 && gap <= room) {
          tight.push(`${i} and ${j}: ${gap.toFixed(2)}`);
        }
      }
    }

    expect(tight).toEqual([]);
  });
});
