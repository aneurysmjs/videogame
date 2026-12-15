import type { Level, Vec3 } from '@/modules/game/lib/level';
import { overlaps, PLAYER_SIZE, playerBox } from '@/modules/game/lib/physics';
import { clearLine } from '@/modules/game/lib/ray';

/**
 * Where each seat of a room starts. A level has one `spawn`, and a room has several seats, so the
 * others are worked out beside it rather than written into the level (the level's format changes
 * with team spawns, later). Pure, and the same for the same level every time.
 *
 * The level's spawn is the first seat's. For the others, places on rings round it are tried,
 * nearest first, each direction in a fixed order (her right, her left, behind her, in front, then
 * the diagonals: she starts facing -z). The first that are free are taken: inside the level, in
 * no block, in sight of the spawn (so never behind a wall from it), and apart from the spawns
 * already taken.
 */
export const SPAWNS = {
  /** How far from the level's spawn the places tried are, in metres, nearest first. */
  rings: [2, 3, 4, 5] as readonly number[],
  /** The least distance between two spawns: players pass through each other, but never start so. */
  apart: 1.5,
  /** The height the line of sight from the spawn is taken at: her chest. */
  sightHeight: 1.2,
} as const;

/** The directions tried on each ring, as (x, z): right, left, behind, in front, then diagonals. */
const DIRECTIONS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [Math.SQRT1_2, Math.SQRT1_2],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [-Math.SQRT1_2, -Math.SQRT1_2],
];

/** What spawns are worked out from: the level's own spawn, its floor and its blocks. */
export type SpawnLevel = Pick<Level, 'spawn' | 'halfExtent' | 'blocks'>;

/** Whether `at` is a place to start: on the floor's square, and in no block. */
function isFree(at: Vec3, level: SpawnLevel): boolean {
  const limit = level.halfExtent - PLAYER_SIZE.width / 2;
  if (Math.abs(at.x) > limit || Math.abs(at.z) > limit) {
    return false;
  }
  const box = playerBox(at);

  return level.blocks.every((block) => !overlaps(box, block));
}

/** `at`, lifted to the height the line of sight is taken at. */
function chest(at: Vec3): Vec3 {
  return { ...at, y: at.y + SPAWNS.sightHeight };
}

/**
 * Up to `count` spawns on `level`, the level's own first. Fewer when the level has no room for
 * them: a room on it cannot seat more, and the tests hold every shipped level to two.
 */
export function spawnsOf(level: SpawnLevel, count: number): Vec3[] {
  const spawns: Vec3[] = [{ ...level.spawn }];
  for (const ring of SPAWNS.rings) {
    for (const [dx, dz] of DIRECTIONS) {
      if (spawns.length >= count) {
        return spawns;
      }
      const at = { x: level.spawn.x + dx * ring, y: level.spawn.y, z: level.spawn.z + dz * ring };
      const apart = spawns.every(
        (spawn) => Math.hypot(spawn.x - at.x, spawn.z - at.z) >= SPAWNS.apart,
      );
      if (apart && isFree(at, level) && clearLine(chest(level.spawn), chest(at), level.blocks)) {
        spawns.push(at);
      }
    }
  }

  return spawns.slice(0, count);
}
