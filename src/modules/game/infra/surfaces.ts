import { readDressing } from '@/modules/game/infra/surfaces.schema';
import type { Dressing, SurfaceDefinition } from '@/modules/game/lib/surface';

/**
 * The surfaces and what each level wears, as shipped: every file in `content/surfaces/` and
 * `content/dress/`, parsed. They are read here and nowhere else, never with the rest of the
 * content (`infra/content.ts`): no rule reads them, the levels' content versions do not hash
 * them, and the game server, which draws nothing, is not built from them. So dressing a level
 * restarts no match and redeploys no server. Found with a glob, so a surface dropped in
 * `content/surfaces/` is one the Level tab offers with no code changed, and with none there the
 * game is drawn as it was before there were any.
 */
const surfaces = import.meta.glob<unknown>('../content/surfaces/*.json', {
  import: 'default',
  eager: true,
});
const dress = import.meta.glob<unknown>('../content/dress/*.json', {
  import: 'default',
  eager: true,
});

/** `files` by their path under `content/` (`surfaces/concrete.json`). */
function underContent(files: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(files).map(([path, data]) => [path.replace('../content/', ''), data]),
  );
}

/** What a game is dressed with unless it is given another. */
export const DRESSING: Dressing = readDressing({
  surfaces: underContent(surfaces),
  dress: underContent(dress),
});

/**
 * The surfaces' maps, found in `assets/surfaces/` (`<model>.glb`, see that folder's README), as
 * the props' models are: bundled like any asset, and fetched only when a level that wears the
 * surface is played.
 */
const files = import.meta.glob<string>('../assets/surfaces/*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
});

/** Each surface's maps' url, by the surface's id: `null` for one whose file is not there. */
export type SurfaceModels = Record<string, string | null>;

/** The url of the maps called `name` among `files` (path → url), or `null` when there are none. */
export function findSurfaceModel(files: Record<string, string>, name: string): string | null {
  const found = Object.entries(files).find(([path]) => path.split('/').at(-1) === `${name}.glb`);

  return found ? found[1] : null;
}

/** The url of the maps called `name`, as shipped, or `null` when there are none. */
export function surfaceModelUrl(name: string): string | null {
  return findSurfaceModel(files, name);
}

/** Each of `surfaces`' maps (its `model`), as shipped, by the surface's id. */
export function surfaceModelsOf(surfaces: readonly SurfaceDefinition[]): SurfaceModels {
  return Object.fromEntries(surfaces.map(({ id, model }) => [id, surfaceModelUrl(model)]));
}

/** Where a surface's maps go, as the workbench tells the admin. */
export function surfaceModelPath(name: string): string {
  return `src/modules/game/assets/surfaces/${name}.glb`;
}
