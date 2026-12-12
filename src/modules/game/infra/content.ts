import camera from '@/modules/game/content/camera.json';
import drones from '@/modules/game/content/drones.json';
import player from '@/modules/game/content/player.json';
import sounds from '@/modules/game/content/sounds.json';
import { readContent } from '@/modules/game/infra/content.schema';
import { type Content, defaultTuning, type EnemyDefinition } from '@/modules/game/lib/content';
import type { EnemyType } from '@/modules/game/lib/enemies';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * The game's content, as shipped: every file under `content/`, parsed (`readContent`). The types
 * of enemy (and the weapons, props and levels) are found with a glob, so a new definition dropped
 * in `content/enemies/` is a new type in the editor and the game, with no code changed. A file that is not valid content stops the
 * game from loading, saying which file and why, and fails the content tests first.
 */
const enemies = import.meta.glob<unknown>('../content/enemies/*.json', {
  import: 'default',
  eager: true,
});
const weapons = import.meta.glob<unknown>('../content/weapons/*.json', {
  import: 'default',
  eager: true,
});
const props = import.meta.glob<unknown>('../content/props/*.json', {
  import: 'default',
  eager: true,
});
const levels = import.meta.glob<unknown>('../content/levels/*.json', {
  import: 'default',
  eager: true,
});

/** `files` by their path under `content/` (`levels/yard.json`). */
function underContent(files: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(files).map(([path, data]) => [path.replace('../content/', ''), data]),
  );
}

export const CONTENT: Content = readContent({
  enemies: underContent(enemies),
  player,
  drones,
  camera,
  sounds,
  weapons: underContent(weapons),
  props: underContent(props),
  levels: underContent(levels),
});

/** The level the game is played on (`content/levels/yard.json`). */
export const GAME_LEVEL = 'yard';

/**
 * The workbench's arena (`content/levels/arena.json`): a small level with one of each kind of
 * cover, its patrols all in front of the player's spawn and in view of it.
 */
export const ARENA_LEVEL = 'arena';

/**
 * Which file in `content/enemies/` each type of enemy is in, by its id, without `.json`
 * (`enemyType1` → `soldier`): where Save writes it back.
 */
export const ENEMY_FILES: Record<EnemyType, string> = Object.fromEntries(
  Object.entries(enemies).map(([path, data]) => [
    // Valid: `readContent` has parsed every one of them.
    (data as EnemyDefinition).id,
    path.slice(path.lastIndexOf('/') + 1, -'.json'.length),
  ]),
);

/** The tuning the shipped content gives: what the game plays with, and the editor starts from. */
export const DEFAULT_TUNING: Tuning = defaultTuning(CONTENT);
