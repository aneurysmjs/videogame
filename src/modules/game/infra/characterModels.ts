import { ENEMY_TYPES, type EnemyType } from '@/modules/game/lib/enemies';

/**
 * The characters' models, found in `assets/characters/` (see that folder's README). Each
 * character has a folder: `<name>/model.glb` is its rigged mesh, and `<name>/animations/` holds
 * its animations in files of their own, each named for what it plays (`run.glb`, `aim-run.glb`:
 * `CLIP_FILES` in `lib/character.ts`). `player` is the main character, `enemy-type-1`,
 * `enemy-type-2`… each type of enemy. Looked up with a glob rather than imported, so the game
 * still builds and runs without them: the player as the capsule, enemies as robots. The files
 * are bundled like any asset (hashed names, cached for good), and fetched only when used.
 */
const files = import.meta.glob<string>(
  ['../assets/characters/*/model.glb', '../assets/characters/*/animations/*.glb'],
  { query: '?url', import: 'default', eager: true },
);

const MODEL_FILE = 'model.glb';
const ANIMATIONS_FOLDER = 'animations';
const EXTENSION = '.glb';

export interface CharacterModel {
  /** Its rigged mesh, with whatever clips that file has in it. */
  url: string;
  /**
   * Its animations in files of their own: each file's name (without `.glb`) and where it is. A
   * name the game plays nothing by is kept for the editor's preview, and never fetched by the
   * game.
   */
  animations: Record<string, string>;
}

/**
 * The character called `name` among `files` (path → url): its `<name>/model.glb` and what is in
 * `<name>/animations/`, or `null` when it has no model.
 */
export function findCharacterModel(
  files: Record<string, string>,
  name: string,
): CharacterModel | null {
  let url: string | null = null;
  const animations: Record<string, string> = {};

  for (const [path, fileUrl] of Object.entries(files)) {
    const steps = path.split('/');
    const file = steps.at(-1) ?? '';

    if (steps.at(-2) === name && file === MODEL_FILE) {
      url = fileUrl;
    } else if (
      steps.at(-3) === name &&
      steps.at(-2) === ANIMATIONS_FOLDER &&
      file.endsWith(EXTENSION)
    ) {
      animations[file.slice(0, -EXTENSION.length)] = fileUrl;
    }
  }

  return url === null ? null : { url, animations };
}

/** Where a character's model goes, as the editor tells the admin. */
export function characterModelPath(name: string): string {
  return `src/modules/game/assets/characters/${name}/${MODEL_FILE}`;
}

/** Where its animations in files of their own go. */
export function characterAnimationsPath(name: string): string {
  return `src/modules/game/assets/characters/${name}/${ANIMATIONS_FOLDER}/`;
}

export const PLAYER_MODEL_NAME = 'player';
/** Each type of enemy's folder: the first type's is `enemy-type-1`, and so on. */
export const ENEMY_MODEL_NAMES = Object.fromEntries(
  ENEMY_TYPES.map((type, index) => [type, `enemy-type-${index + 1}`]),
) as Record<EnemyType, string>;

export type EnemyModels = Record<EnemyType, CharacterModel | null>;

export const PLAYER_MODEL = findCharacterModel(files, PLAYER_MODEL_NAME);
export const ENEMY_MODELS = Object.fromEntries(
  ENEMY_TYPES.map((type) => [type, findCharacterModel(files, ENEMY_MODEL_NAMES[type])]),
) as EnemyModels;
