import { type Content, defaultTuning } from '@/modules/game/lib/content';
import type { EnemyMode, EnemyType } from '@/modules/game/lib/enemies';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * What the workbench's arena plays: the real game (`createGame`) in a small level
 * (`arenaLevel`), with a roster of one, so every enemy is the type being watched.
 */

/**
 * `content` with one type of enemy, `type`, and every enemy of it (a share of 0 would still roll
 * it, as the only type; it is given 1 so it reads as it plays). `null` for a type it lacks.
 */
export function arenaContent(content: Content, type: EnemyType): Content | null {
  const definition = content.enemies.find(({ id }) => id === type);

  if (!definition) {
    return null;
  }

  return {
    ...content,
    enemies: [
      {
        ...definition,
        tuning: { ...definition.tuning, share: Math.max(1, definition.tuning.share) },
      },
    ],
  };
}

/** The arena's tuning: the content's own, with the drones flying or not. */
export function arenaTuning(content: Content, drones: boolean): Tuning {
  const tuning = defaultTuning(content);

  return drones ? tuning : { ...tuning, drones: { ...tuning.drones, count: 0 } };
}

/** How fast the arena can run: full speed down to a tenth. */
export const ARENA_SPEEDS: readonly number[] = [1, 0.5, 0.25, 0.1];

/** How each of `EnemyMode` is named in the arena. */
export const ENEMY_MODE_LABELS: Record<EnemyMode, string> = {
  fighting: 'Fighting',
  patrolling: 'Patrolling',
  frozen: 'Frozen',
};
