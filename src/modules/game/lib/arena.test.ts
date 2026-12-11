import { describe, expect, it } from 'vitest';
import { ARENA, arenaCount, arenaLevel } from '@/modules/game/lib/arena';
import { ENEMY } from '@/modules/game/lib/enemies';
import { type Box, COVER } from '@/modules/game/lib/level';
import { createNavGrid } from '@/modules/game/lib/navigation';
import { playerBox } from '@/modules/game/lib/physics';
import { rayEntersBox } from '@/modules/game/lib/ray';

/** The fullest arena: every patrol there is. */
const arena = arenaLevel(ARENA.most);

/** A block grown by `margin` on x and z, so a thin ray stands in for a body that wide. */
function grow(box: Box, margin: number): Box {
  return {
    min: { x: box.min.x - margin, y: box.min.y, z: box.min.z - margin },
    max: { x: box.max.x + margin, y: box.max.y, z: box.max.z + margin },
  };
}

describe('arenaLevel', () => {
  it('has as many enemies as asked, from one to as many as it has room for', () => {
    expect(arenaLevel(3).enemies).toHaveLength(3);
    expect(arenaLevel(0).enemies).toHaveLength(1);
    expect(arenaLevel(99).enemies).toHaveLength(ARENA.most);
    expect(arenaCount(2.4)).toBe(2);
    expect(arenaCount(Number.NaN)).toBe(1);
  });

  it('has every patrol walkable: no route crosses a block or leaves the floor', () => {
    for (const [index, { patrol }] of arena.enemies.entries()) {
      for (const [i, from] of patrol.entries()) {
        const to = patrol[(i + 1) % patrol.length];
        const length = Math.hypot(to.x - from.x, to.z - from.z);

        expect(Math.max(Math.abs(from.x), Math.abs(from.z)), `enemy ${index}`).toBeLessThan(
          arena.halfExtent - ENEMY.width,
        );

        const direction = { x: (to.x - from.x) / length, y: 0, z: (to.z - from.z) / length };
        for (const block of arena.blocks) {
          const hit = rayEntersBox(
            { ...from, y: 0.1 },
            direction,
            grow(block, ENEMY.width / 2 + 0.1),
          );

          expect(hit === null || hit > length, `enemy ${index}'s route from point ${i}`).toBe(true);
        }
      }
    }
  });

  it('starts every enemy clear of the player, and in front of them', () => {
    const player = playerBox(arena.spawn);

    for (const { patrol } of arena.enemies) {
      const distance = Math.hypot(patrol[0].x - arena.spawn.x, patrol[0].z - arena.spawn.z);

      expect(distance).toBeGreaterThan(player.max.x - player.min.x + ENEMY.width + 4);
      expect(patrol[0].z).toBeLessThan(arena.spawn.z);
    }
  });

  it('has each kind of cover: something to hide behind, and something to shoot over', () => {
    const heights = arena.blocks.map((block) => block.max.y);

    expect(heights).toContain(COVER.wall.height);
    expect(heights).toContain(COVER.pillar.height);
    expect(heights).toContain(COVER.barricade.height);
  });

  it('closes off no part of the floor: a walker gets everywhere from the spawn', () => {
    const grid = createNavGrid(arena, { radius: ENEMY.width / 2 + 0.1, height: ENEMY.height });
    const { size, origin, cellSize, walkable } = grid;
    const cellOf = (value: number) => Math.floor((value - origin) / cellSize);
    const start = cellOf(arena.spawn.z) * size + cellOf(arena.spawn.x);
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

    expect(reached.size).toBe(walkable.reduce((count, open) => count + open, 0));
  });
});
