import { ENEMY_TYPES, type EnemyType } from '@/modules/game/lib/enemies';

/**
 * The characters' models, found in `assets/characters/` (see that folder's README): each is one
 * rigged `<name>.glb` with all its animations. `player` is the main character, `enemy-type-1`,
 * `enemy-type-2`… each type of enemy. Looked up with a glob rather than imported, so the game
 * still builds and runs without them: the player as the capsule, enemies as robots. The files
 * are bundled like any asset (hashed names, cached for good).
 */
const files = import.meta.glob<string>('../assets/characters/*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
});

export interface CharacterModel {
  url: string;
}

/** The model called `name` among `files` (path → url), or `null` when there is no `<name>.glb`. */
export function findCharacterModel(
  files: Record<string, string>,
  name: string,
): CharacterModel | null {
  const found = Object.entries(files).find(([path]) => path.endsWith(`/${name}.glb`));
  return found ? { url: found[1] } : null;
}

/** Where a character's model goes, as the editor tells the admin. */
export function characterModelPath(name: string): string {
  return `src/modules/game/assets/characters/${name}.glb`;
}

export const PLAYER_MODEL_NAME = 'player';
/** Each type of enemy's model: the first type's is `enemy-type-1.glb`, and so on. */
export const ENEMY_MODEL_NAMES = Object.fromEntries(
  ENEMY_TYPES.map((type, index) => [type, `enemy-type-${index + 1}`]),
) as Record<EnemyType, string>;

export type EnemyModels = Record<EnemyType, CharacterModel | null>;

export const PLAYER_MODEL = findCharacterModel(files, PLAYER_MODEL_NAME);
export const ENEMY_MODELS = Object.fromEntries(
  ENEMY_TYPES.map((type) => [type, findCharacterModel(files, ENEMY_MODEL_NAMES[type])]),
) as EnemyModels;
