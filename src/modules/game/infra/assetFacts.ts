// What each file in assets/ costs, read from disk: for the budgets' test (assetFacts.test.ts) and
// for `pnpm assets` (scripts/report-assets.mts). Node only, never in the game's bundle.
//
// A Node script imports this file as it is (Node strips the types), so it imports only packages
// and, for types alone, `import type` from the project: Node cannot resolve `@/`, and erases a
// type import whole.

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import type { AssetFacts, AssetKind } from '@/modules/game/lib/budgets';

/** Where the game's files are, from the repository's root. */
export const ASSETS_DIR = 'src/modules/game/assets';

/**
 * Which budgets a file comes under, from its path under `assets/` (with `/`, whatever the
 * system), the way the game finds it (`infra/characterModels.ts`, `infra/soundFiles.ts`);
 * `null` for one that is not shipped, as a README.
 */
export function assetKind(path: string): AssetKind | null {
  if (/^characters\/[^/]+\/animations\/[^/]+\.glb$/.test(path)) {
    return 'clip';
  }
  if (path === 'characters/player/model.glb') {
    return 'player';
  }
  if (/^characters\/[^/]+\/model\.glb$/.test(path)) {
    return 'enemy';
  }
  if (/^sounds\/[^/]+\.(wav|mp3|ogg)$/.test(path)) {
    return 'sound';
  }

  return null;
}

export interface ModelFacts {
  triangles: number;
  textureSide: number;
}

/** A model's triangles, and the longest side of its largest texture (0 with none). */
export async function readModel(bytes: Uint8Array): Promise<ModelFacts> {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const root = (await io.readBinary(bytes)).getRoot();
  let triangles = 0;

  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      // Only plain triangle lists: what Meshy and gltf-transform write.
      if (primitive.getMode() === 4) {
        const corners =
          primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')?.getCount() ?? 0;
        triangles += corners / 3;
      }
    }
  }

  const sides = root.listTextures().map((texture) => Math.max(0, ...(texture.getSize() ?? [])));

  return { triangles, textureSide: Math.max(0, ...sides) };
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

/** Every shipped file under `dir` (`ASSETS_DIR` by default), with what it costs, by path. */
export async function readAssetFacts(dir: string = ASSETS_DIR): Promise<AssetFacts[]> {
  const facts: AssetFacts[] = [];

  for (const file of filesUnder(dir).sort()) {
    const path = relative(dir, file).split(sep).join('/');
    const kind = assetKind(path);
    if (kind === null) {
      continue;
    }

    const bytes = readFileSync(file);
    const model = path.endsWith('.glb') ? await readModel(bytes) : { triangles: 0, textureSide: 0 };
    facts.push({ path, kind, bytes: bytes.length, ...model });
  }

  return facts;
}
