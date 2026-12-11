import { MANIFEST } from '@/modules/game/infra/assetManifest';
import type { EnemyDefinition } from '@/modules/game/lib/content';
import type { EnemyType } from '@/modules/game/lib/enemies';

/**
 * The characters' models, found in `assets/characters/` (see that folder's README). Each
 * character has a folder: `<name>/model.glb` is its rigged mesh, and `<name>/animations/` holds
 * its animations in files of their own, each named for what it plays (`run.glb`, `aim-run.glb`:
 * `CLIP_FILES` in `lib/character.ts`). Which folder is whose is in their definitions
 * (`content/`: `model`). Looked up with a glob rather than imported, so the game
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

/** Each type of enemy's model, by its id. */
export type EnemyModels = Record<EnemyType, CharacterModel | null>;

/** The character whose folder in `assets/characters/` is `name`, as shipped, or `null`. */
export function characterModel(name: string): CharacterModel | null {
  return findCharacterModel(files, name);
}

/** Each of `definitions`' models (its `model` folder), by the type's id. */
export function enemyModelsOf(definitions: readonly EnemyDefinition[]): EnemyModels {
  return Object.fromEntries(definitions.map(({ id, model }) => [id, characterModel(model)]));
}

/** Where `files` keys are, relative to `assets/`. */
const ASSETS_PREFIX = '../assets/';

/** Each character file's size by its url, from the manifest: what the loading bar counts. */
const SIZES = new Map(
  Object.entries(files).flatMap(([path, url]) => {
    const entry = MANIFEST[path.slice(ASSETS_PREFIX.length)];
    return entry ? [[url, entry.bytes] as const] : [];
  }),
);

/** The size of the character file at `url`, from the manifest; `undefined` for one it lacks. */
export function characterFileSize(url: string): number | undefined {
  return SIZES.get(url);
}
