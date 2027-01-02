import type { Colliders } from '@/modules/game/lib/level';
import type { PlayerState } from '@/modules/game/lib/physics';

/**
 * Whether a player came out of a step sound: the server starts her again at her spawn when she did
 * not (`lib/online/room.ts`), and her page's prediction does the same. Apart from the room, whose
 * file brings the whole match's step: the page steps her part of it alone.
 */

/** Whether every number anywhere in `value` is finite. */
export function allFinite(value: unknown): boolean {
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (typeof value !== 'object' || value === null) {
    return true;
  }
  for (const key in value) {
    if (!allFinite((value as Record<string, unknown>)[key])) {
      return false;
    }
  }

  return true;
}

/** Whether every number of `player` is finite, and she stands inside `level`. */
export function isSound(player: PlayerState, level: Colliders): boolean {
  const { position } = player;

  return (
    allFinite(player) &&
    Math.abs(position.x) <= level.halfExtent &&
    Math.abs(position.z) <= level.halfExtent &&
    position.y >= 0
  );
}
