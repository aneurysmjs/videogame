import { at, cover, type EnemySpawn, type Level, pillar } from '@/modules/game/lib/level';

/**
 * The workbench's arena: a small level for trying one thing (a new type of enemy walking,
 * firing, being cut and falling) without the whole map round it. One of each kind of cover (a
 * wall, a pillar, a barricade to shoot over, a second wall to come round), and up to `ARENA.most`
 * patrols, all in front of the player's spawn and in view of it.
 *
 * Code until levels are files (phase 5 of the content plan); not test data, so not in
 * `lib/fixtures.ts`. `arena.test.ts` holds it to what `level.test.ts` holds the game's level to.
 */

export const ARENA = {
  /** The floor runs from -halfExtent to +halfExtent. */
  halfExtent: 14,
  /** At most this many enemies: one per patrol. */
  most: 6,
} as const;

/** Every patrol, in the order they are filled: the first is straight ahead of the player. */
const PATROLS: readonly EnemySpawn[] = [
  // Across the middle, between the two walls.
  { patrol: [at(-4, -6), at(4, -6)] },
  // Down the left side, past the first wall.
  { patrol: [at(-10, -10), at(-10, 0)] },
  // Up the right side, past the pillar.
  { patrol: [at(10, 0), at(10, -10)] },
  // At the back, on either side of the far wall.
  { patrol: [at(-3, -12), at(-10, -12)] },
  { patrol: [at(3, -12), at(10, -12)] },
  // The nearest, just beyond the barricade.
  { patrol: [at(-4, 0), at(4, 0)] },
];

/** `count` as a number of enemies the arena has room for: 1 to `ARENA.most`. */
export function arenaCount(count: number): number {
  return Math.min(ARENA.most, Math.max(1, Math.round(Number.isFinite(count) ? count : 1)));
}

/** The arena with `count` enemies in it (1 to `ARENA.most`). */
export function arenaLevel(count: number): Level {
  return {
    halfExtent: ARENA.halfExtent,
    spawn: { x: 0, y: 0, z: 8 },
    blocks: [
      cover('wall', { x: -6, z: -3, length: 4, along: 'x' }),
      pillar(6, -3),
      cover('barricade', { x: 0, z: 3, length: 4, along: 'x' }),
      cover('wall', { x: 0, z: -9, length: 4, along: 'z' }),
    ],
    enemies: PATROLS.slice(0, arenaCount(count)),
  };
}
