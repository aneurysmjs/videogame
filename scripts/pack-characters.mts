// Makes the characters' files small enough to ship. Run it after putting a download from
// Meshy.ai in src/modules/game/assets/characters/<name>/ (see that folder's README):
//
//   pnpm characters
//
// - <name>/animations/*.glb: Meshy puts the whole character (its mesh and its textures, about
//   15 MB) in every animation it downloads. The game takes only the clip from such a file, so
//   everything else is cut out of it. What is left is some tens of kB.
// - <name>/model.glb: shrunk without changing how it looks (shrinkModel, infra/assetShrink.ts):
//   the data nothing uses dropped, welded if it never was, quantized with a record of how to put
//   it back (the game does on load: lib/quantization.ts), textures WebP 2K at most. Its clips all
//   stay.
//
// Then assets/manifest.json is brought up to date with every model file, props too (refreshManifest):
// a file's size, triangles and clips, keeping where it came from.
//
// Each file is rewritten where it is, and one already done is left alone: run it as often as you
// like. A test (src/modules/game/infra/characterModels.test.ts) fails while an animation still
// has a mesh in it, so a file as it was downloaded is never deployed by mistake.
//
// Another folder of characters can be given, to try it out: node scripts/pack-characters.mts <dir>

import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Document, Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { refreshManifest } from '../src/modules/game/infra/assetFacts.ts';
import { shrinkModel } from '../src/modules/game/infra/assetShrink.ts';

const ROOT = resolve(
  process.argv[2] ??
    fileURLToPath(new URL('../src/modules/game/assets/characters/', import.meta.url)),
);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const quiet = new Logger(Logger.Verbosity.WARN);

/** Read a .glb, saying only what is wrong with it. */
async function read(path: string): Promise<Document> {
  const document = await io.read(path);
  document.setLogger(quiet);

  return document;
}

/** Write a .glb in place of `path`, whole or not at all. */
async function write(path: string, document: Document): Promise<void> {
  const draft = `${path}.packing`;
  writeFileSync(draft, await io.writeBinary(document));
  renameSync(draft, path);
}

/**
 * Cut an animation's file down to its clip: no mesh, no skin, no material, no texture. The bones
 * stay (plain nodes now), with their names: a clip moves a model's bones by name. `false` for a
 * file that is already only that.
 */
async function stripAnimation(path: string): Promise<boolean> {
  const document = await read(path);
  const root = document.getRoot();
  const extra = [
    ...root.listMeshes(),
    ...root.listSkins(),
    ...root.listMaterials(),
    ...root.listTextures(),
  ];

  if (extra.length === 0) {
    return false;
  }

  for (const property of extra) {
    property.dispose();
  }
  // What the mesh needed (WebP textures, its materials' extensions) is not needed any more.
  for (const extension of root.listExtensionsUsed()) {
    extension.dispose();
  }
  // The numbers nothing points at now (every vertex) go; every bone stays, moved or not.
  await document.transform(prune({ keepLeaves: true }));
  await write(path, document);

  return true;
}

/** Shrink a model where it is (`shrinkModel`). `false` for one already as small. */
async function shrinkInPlace(path: string): Promise<boolean> {
  const { bytes, steps } = await shrinkModel(readFileSync(path));
  if (steps.length === 0) {
    return false;
  }

  const draft = `${path}.packing`;
  writeFileSync(draft, bytes);
  renameSync(draft, path);
  console.log(`  ${steps.join(', ')}`);

  return true;
}

/** What is wrong with an animation's file that the game would not say, if anything. */
async function animationNote(path: string): Promise<string | null> {
  const clips = (await read(path)).getRoot().listAnimations();

  if (clips.length === 0) {
    return 'has no animation in it';
  }

  return clips.length > 1 ? `has ${clips.length} animations: only the first is played` : null;
}

const size = (path: string): string => {
  const bytes = statSync(path).size;

  return bytes >= 1e6
    ? `${(bytes / 1e6).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1e3))} kB`;
};

/** Run `change` on the file at `path` and say what it did. `false` if it failed. */
async function pack(path: string, change: (path: string) => Promise<boolean>): Promise<boolean> {
  const name = relative(ROOT, path);
  const before = size(path);

  try {
    const changed = await change(path);
    console.log(
      changed ? `${name}: ${before} → ${size(path)}` : `${name}: ${before}, left as it is`,
    );

    return true;
  } catch (error) {
    console.error(`${name}: could not be read (${error instanceof Error ? error.message : error})`);

    return false;
  }
}

if (!existsSync(ROOT)) {
  console.error(`No folder ${ROOT}`);
  process.exit(1);
}

const characters = readdirSync(ROOT, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
let failed = false;

for (const character of characters) {
  const model = join(ROOT, character, 'model.glb');
  const folder = join(ROOT, character, 'animations');

  if (existsSync(model)) {
    failed = !(await pack(model, shrinkInPlace)) || failed;
  } else {
    console.warn(`${character}/ has no model.glb: its animations have nothing to play on.`);
  }

  const animations = existsSync(folder)
    ? readdirSync(folder)
        .filter((file) => file.endsWith('.glb'))
        .sort()
    : [];

  for (const file of animations) {
    const path = join(folder, file);

    if (await pack(path, stripAnimation)) {
      const note = await animationNote(path);
      if (note) {
        console.warn(`  ${relative(ROOT, path)} ${note}.`);
      }
    } else {
      failed = true;
    }
  }
}

if (characters.length === 0) {
  console.log(`No characters in ${ROOT}`);
}

// The manifest sits in assets/, the folder above characters/.
const manifest = await refreshManifest(resolve(ROOT, '..'));
console.log(`manifest.json: ${Object.keys(manifest).length} files.`);
process.exit(failed ? 1 : 0);
