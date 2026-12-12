import { MANIFEST } from '@/modules/game/infra/assetManifest';
import { characterFileSize } from '@/modules/game/infra/characterModels';
import type { PropDefinition } from '@/modules/game/lib/content';

/**
 * The props' models, found in `assets/props/` (`<model>.glb`, see that folder's README). Which
 * file is whose is each prop's definition (`content/props/<id>.json`: `model`). Looked up with a
 * glob rather than imported, as the characters are, so the game builds and runs without them: a
 * block whose prop has no model is drawn as its box. Fetched only when a level names the prop.
 */
const files = import.meta.glob<string>('../assets/props/*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
});

const EXTENSION = '.glb';

/** The model called `name` among `files` (path → url), or `null` when there is none. */
export function findPropModel(files: Record<string, string>, name: string): string | null {
  const found = Object.entries(files).find(
    ([path]) => path.split('/').at(-1) === `${name}${EXTENSION}`,
  );

  return found ? found[1] : null;
}

/** The url of the model called `name` in `assets/props/`, as shipped, or `null`. */
export function propModelUrl(name: string): string | null {
  return findPropModel(files, name);
}

/** Where a prop's model goes, as the workbench tells the admin. */
export function propModelPath(name: string): string {
  return `src/modules/game/assets/props/${name}${EXTENSION}`;
}

/** Each prop's model's url, by the prop's id: `null` for one whose model is not there. */
export type PropModels = Record<string, string | null>;

/** Each of `props`' models (its `model`), as shipped, by the prop's id. */
export function propModelsOf(props: readonly PropDefinition[]): PropModels {
  return Object.fromEntries(props.map(({ id, model }) => [id, findPropModel(files, model)]));
}

/** Where `files` keys are, relative to `assets/`. */
const ASSETS_PREFIX = '../assets/';

/** Each prop file's size by its url, from the manifest: what the loading bar counts. */
const SIZES = new Map(
  Object.entries(files).flatMap(([path, url]) => {
    const entry = MANIFEST[path.slice(ASSETS_PREFIX.length)];
    return entry ? [[url, entry.bytes] as const] : [];
  }),
);

/**
 * The size of the model file at `url`, a character's or a prop's, from the manifest; `undefined`
 * for one it lacks. What the page's store (`createAssetStore`) counts its progress against.
 */
export function modelFileSize(url: string): number | undefined {
  return characterFileSize(url) ?? SIZES.get(url);
}
