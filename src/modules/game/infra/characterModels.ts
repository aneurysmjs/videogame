/**
 * The characters' models, found in `assets/characters/` (see that folder's README). Each is
 * named by its file:
 *
 * - `<name>.glb`: the rigged model, with whatever animations it was exported with;
 * - `<name>-<clip>.glb` (or `<name>.<clip>.glb`), optional: more animations of the same rig, one
 *   file each, as Meshy.ai can download them. The file names the animation: `player-idle.glb` is
 *   the player's idle.
 *
 * `player` is the main character, `enemy-type-1` the enemies. Looked up with a glob rather than
 * imported, so the game still builds and runs without them: the player as the capsule, enemies
 * as robots. The files are bundled like any asset (hashed names, cached for good).
 */
const files = import.meta.glob<string>('../assets/characters/*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
});

export interface CharacterModel {
  url: string;
  /** Animations from files of their own, each named by its file. */
  animations: { name: string; url: string }[];
}

/** The model called `name` among `files` (path → url), or `null` when there is no `<name>.glb`. */
export function findCharacterModel(
  files: Record<string, string>,
  name: string,
): CharacterModel | null {
  const entries = Object.entries(files);
  const model = entries.find(([path]) => path.endsWith(`/${name}.glb`));

  if (!model) {
    return null;
  }

  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const clipFile = new RegExp(`/${escaped}[.-]([\\w-]+)\\.glb$`);
  const animations = entries.flatMap(([path, url]) => {
    const clip = clipFile.exec(path)?.[1];
    return clip ? [{ name: clip, url }] : [];
  });

  return { url: model[1], animations };
}

/** Where a character's model goes, as the editor tells the admin. */
export function characterModelPath(name: string): string {
  return `src/modules/game/assets/characters/${name}.glb`;
}

export const PLAYER_MODEL_NAME = 'player';
export const ENEMY_MODEL_NAME = 'enemy-type-1';

export const PLAYER_MODEL = findCharacterModel(files, PLAYER_MODEL_NAME);
export const ENEMY_MODEL = findCharacterModel(files, ENEMY_MODEL_NAME);
