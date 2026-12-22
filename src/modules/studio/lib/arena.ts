import {
  type Content,
  defaultTuning,
  type LevelDefinition,
  type Loadout,
} from '@/modules/game/lib/content';
import type { EnemyType } from '@/modules/game/lib/enemies';
import { WEAPON_KEYS } from '@/modules/game/lib/inventory';
import { characterOf } from '@/modules/game/lib/loadout';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * What the workbench's arena plays: the real game (`createGame`) on a level of the workbench's
 * definitions (the arena's own, or any other, as it is drawn), with a roster of one, so every
 * enemy is the type being watched, and as many of the level's patrols as asked for.
 */

/** What a game in the arena is started with. */
export interface ArenaPlay {
  type: EnemyType;
  /** The id of one of the content's levels. */
  level: string;
  /** How many of its patrols have an enemy on them (`arenaCount`). */
  count: number;
}

/** How many of `level`'s patrols the arena fills for `count`: 1 to all of them, none with none. */
export function arenaCount(count: number, level: Pick<LevelDefinition, 'enemies'>): number {
  const wanted = Math.max(1, Math.round(Number.isFinite(count) ? count : 1));

  return Math.min(level.enemies.length, wanted);
}

/**
 * `content` with one type of enemy, `type`, and every enemy of it (a share of 0 would still roll
 * it, as the only type; it is given 1 so it reads as it plays), and the level `level` with its
 * first `count` patrols, spawning whatever type the arena has. `null` for a type or a level it
 * lacks.
 */
export function arenaContent(content: Content, { type, level, count }: ArenaPlay): Content | null {
  const definition = content.enemies.find(({ id }) => id === type);
  const played = content.levels.find(({ id }) => id === level);

  if (!definition || !played) {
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
    levels: content.levels.map((each) =>
      each === played
        ? { ...each, enemyTypes: 'all', enemies: each.enemies.slice(0, arenaCount(count, each)) }
        : each,
    ),
  };
}

/** The arena's tuning: the content's own, with the drones flying or not. */
export function arenaTuning(content: Content, drones: boolean): Tuning {
  const tuning = defaultTuning(content);

  return drones ? tuning : { ...tuning, drones: { ...tuning.drones, count: 0 } };
}

/**
 * What the character `character` (an id of `content`'s) carries in the arena: her whole arsenal,
 * on her keys in its order (as many as she has keys), so every weapon of hers can be tried there.
 * Over her cap of two, which only a pick is held to: the game plays any loadout of her keys
 * (`gameSetup`).
 */
export function arenaLoadout(content: Pick<Content, 'characters'>, character: string): Loadout {
  const { id, arsenal } = characterOf(content, character);

  return { character: id, weapons: arsenal.slice(0, WEAPON_KEYS.length) };
}

/** How fast the arena can run: full speed down to a tenth. */
export const ARENA_SPEEDS: readonly number[] = [1, 0.5, 0.25, 0.1];
