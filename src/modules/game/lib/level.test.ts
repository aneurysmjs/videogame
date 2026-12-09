import { describe, expect, it } from 'vitest';
import { ENEMY } from '@/modules/game/lib/enemies';
import { type Box, level } from '@/modules/game/lib/level';
import { playerBox } from '@/modules/game/lib/physics';
import { rayEntersBox } from '@/modules/game/lib/ray';

/** A block grown by `margin` on x and z, so a thin ray stands in for a body that wide. */
function grow(box: Box, margin: number): Box {
  return {
    min: { x: box.min.x - margin, y: box.min.y, z: box.min.z - margin },
    max: { x: box.max.x + margin, y: box.max.y, z: box.max.z + margin },
  };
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
});
