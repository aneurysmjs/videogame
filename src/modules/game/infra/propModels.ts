import { MANIFEST } from '@/modules/game/infra/assetManifest';
import { characterFileSize } from '@/modules/game/infra/characterModels';
import type { PropDefinition, WeaponDefinition } from '@/modules/game/lib/content';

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

/**
 * The weapons' models, found in `assets/weapons/` the same way (`<model>.glb`, see that folder's
 * README): which file is whose is each weapon's definition (`model`). A weapon whose model is not
 * there is drawn from its `look`. Fetched only when someone carrying it is drawn.
 */
const weaponFiles = import.meta.glob<string>('../assets/weapons/*.glb', {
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

/** Each weapon's model's url, by the weapon's id: `null` for one drawn from its look. */
export type WeaponModels = Record<string, string | null>;

/** Each of `weapons`' models (its `model`), as shipped, by the weapon's id. */
export function weaponModelsOf(weapons: readonly WeaponDefinition[]): WeaponModels {
  return Object.fromEntries(
    weapons.map(({ id, model }) => [
      id,
      model === undefined ? null : findPropModel(weaponFiles, model),
    ]),
  );
}

/** The url of the model called `name` in `assets/weapons/`, as shipped, or `null`. */
export function weaponModelUrl(name: string): string | null {
  return findPropModel(weaponFiles, name);
}

/** Where `files` keys are, relative to `assets/`. */
const ASSETS_PREFIX = '../assets/';

/** Each prop's and weapon's file's size by its url, from the manifest: what the loading bar counts. */
const SIZES = new Map(
  Object.entries({ ...files, ...weaponFiles }).flatMap(([path, url]) => {
    const entry = MANIFEST[path.slice(ASSETS_PREFIX.length)];
    return entry ? [[url, entry.bytes] as const] : [];
  }),
);

/**
 * The size of the model file at `url`, a character's, a prop's or a weapon's, from the manifest; `undefined`
 * for one it lacks. What the page's store (`createAssetStore`) counts its progress against.
 */
export function modelFileSize(url: string): number | undefined {
  return characterFileSize(url) ?? SIZES.get(url);
}
