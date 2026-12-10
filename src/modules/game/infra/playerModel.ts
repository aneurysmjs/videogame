/**
 * The main character's model, found in `assets/characters/` (see that folder's README):
 *
 * - `player.glb`: the rigged model, with whatever animations it was exported with (a walk);
 * - `player-<name>.glb` (or `player.<name>.glb`), optional: more animations of the same rig, one
 *   file each, as Meshy.ai downloads them. The file names the animation: `player-idle.glb` is the
 *   idle, `player-jump.glb` the jump.
 *
 * Looked up with a glob rather than imported, so the game still builds and runs without them, as
 * the capsule. The files are bundled like any asset (hashed names, cached for good).
 */
const files = import.meta.glob<string>('../assets/characters/player*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
});

export interface PlayerModel {
  url: string;
  /** Animations from files of their own, each named by its file. */
  animations: { name: string; url: string }[];
}

/** The model among `files` (path → url), or `null` when there is no `player.glb`. */
export function findPlayerModel(files: Record<string, string>): PlayerModel | null {
  const entries = Object.entries(files);
  const model = entries.find(([path]) => path.endsWith('/player.glb'));

  if (!model) {
    return null;
  }

  const animations = entries.flatMap(([path, url]) => {
    const name = /\/player[.-]([\w-]+)\.glb$/.exec(path)?.[1];
    return name ? [{ name, url }] : [];
  });

  return { url: model[1], animations };
}

export const PLAYER_MODEL = findPlayerModel(files);

/** Where the model goes, as the editor tells the admin. */
export const PLAYER_MODEL_PATH = 'src/modules/game/assets/characters/player.glb';
