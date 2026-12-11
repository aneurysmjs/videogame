import drones from '@/modules/game/content/drones.json';
import player from '@/modules/game/content/player.json';
import sounds from '@/modules/game/content/sounds.json';
import { readContent } from '@/modules/game/infra/content.schema';
import { type Content, defaultTuning } from '@/modules/game/lib/content';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * The game's content, as shipped: every file under `content/`, parsed (`readContent`). The types
 * of enemy are found with a glob, so a new definition dropped in `content/enemies/` is a new type
 * in the editor and the game, with no code changed. A file that is not valid content stops the
 * game from loading, saying which file and why, and fails the content tests first.
 */
const enemies = import.meta.glob<unknown>('../content/enemies/*.json', {
  import: 'default',
  eager: true,
});

export const CONTENT: Content = readContent({
  enemies: Object.fromEntries(
    Object.entries(enemies).map(([path, data]) => [path.replace('../content/', ''), data]),
  ),
  player,
  drones,
  sounds,
});

/** The tuning the shipped content gives: what the game plays with, and the editor starts from. */
export const DEFAULT_TUNING: Tuning = defaultTuning(CONTENT);
