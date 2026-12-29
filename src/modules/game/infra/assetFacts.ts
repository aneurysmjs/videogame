// What each file in assets/ costs, read from disk: for the budgets' test (assetFacts.test.ts) and
// for `pnpm assets` (scripts/report-assets.mts). Node only, never in the game's bundle.
//
// A Node script imports this file as it is (Node strips the types), so it imports only packages
// and, for types alone, `import type` from the project: Node cannot resolve `@/`, and erases a
// type import whole.

import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  type Accessor,
  type Document,
  type Node as GltfNode,
  NodeIO,
  type Primitive,
} from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import type { Manifest, ManifestEntry } from '@/modules/game/infra/assetManifest.schema';
import type { ClipFacts, ModelInspection } from '@/modules/game/lib/assetChecks';
import type { AssetFacts, AssetKind } from '@/modules/game/lib/budgets';
import type { ModelUsers } from '@/modules/game/lib/gameModels';
import type { LevelDress, SurfaceDefinition } from '@/modules/game/lib/surface';
import { isQuantization, QUANTIZATION } from '../lib/quantization.ts';
import { sameData, stableJson } from '../lib/stableJson.ts';
import { modelVideoBytes } from '../lib/videoMemory.ts';

/** Where the game's files are, from the repository's root. */
export const ASSETS_DIR = 'src/modules/game/assets';

/**
 * Which budgets a file comes under, from its path under `assets/` (with `/`, whatever the
 * system), the way the game finds it (`infra/characterModels.ts`, `infra/propModels.ts`,
 * `infra/surfaces.ts`, `infra/soundFiles.ts`, `infra/portraits.ts`);
 * `null` for one that is not shipped, as a README. A surface's maps are held to a prop's
 * budgets: they are a prop's maps on a square, and a new kind would be a new word in the
 * manifest, which every player's first page reads.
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
  if (/^(props|surfaces)\/[^/]+\.glb$/.test(path)) {
    return 'prop';
  }
  if (/^weapons\/[^/]+\.glb$/.test(path)) {
    return 'weapon';
  }
  if (/^sounds\/[^/]+\.(wav|mp3|ogg)$/.test(path)) {
    return 'sound';
  }
  if (/^portraits\/[^/]+\.webp$/.test(path)) {
    return 'portrait';
  }

  return null;
}

/** Reads and writes .glb files, with every extension gltf-transform knows. */
export const GLB = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/**
 * A model's bytes with its textures taken out, for three's GLTFLoader in Node, which has nothing
 * to decode an image with: what the cut bench and its tests load, a cut never looking at one.
 */
export async function untexturedModel(path: string): Promise<ArrayBuffer> {
  const document = await GLB.read(path);
  for (const texture of document.getRoot().listTextures()) {
    texture.dispose();
  }

  return (await GLB.writeBinary(document)).slice().buffer;
}

/** glTF's code for 32-bit floats. */
const FLOAT = 5126;

/** glTF's code for a list of triangles, the only kind Meshy and gltf-transform write. */
const TRIANGLES = 4;

/** A triangle list's corners, three a triangle, as vertex numbers. */
function cornersOf(primitive: Primitive): number[] {
  const indices = primitive.getIndices();
  const count = primitive.getAttribute('POSITION')?.getCount() ?? 0;

  return indices
    ? Array.from(indices.getArray() ?? [])
    : Array.from({ length: count }, (_, at) => at);
}

/**
 * Edges not shared by exactly two triangles, with vertices at the same place taken as one (a seam
 * in the UVs splits vertices that are one point of the surface): 0 for a closed mesh.
 */
function openEdges(position: Accessor, corners: readonly number[]): number {
  const points = new Map<string, number>();
  const point = (vertex: number) => {
    const key = position
      .getElement(vertex, [0, 0, 0])
      .map((value) => value.toPrecision(7))
      .join();
    let id = points.get(key);
    if (id === undefined) {
      id = points.size;
      points.set(key, id);
    }
    return id;
  };
  const edges = new Map<string, number>();
  for (let at = 0; at + 2 < corners.length; at += 3) {
    const triangle = [corners[at], corners[at + 1], corners[at + 2]].map(point);
    for (let side = 0; side < 3; side += 1) {
      const [a, b] = [triangle[side], triangle[(side + 1) % 3]].sort((x, y) => x - y);
      const key = `${a}_${b}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }

  return [...edges.values()].filter((count) => count !== 2).length;
}

/** How far a clip's root bone ends from where it began over the floor, as a share of its height. */
function travelOf(document: Document, clip: string, root: GltfNode | undefined): number {
  const animation = document
    .getRoot()
    .listAnimations()
    .find((each) => each.getName() === clip);
  const channel = animation
    ?.listChannels()
    .find((each) => each.getTargetNode() === root && each.getTargetPath() === 'translation');
  const values = channel?.getSampler()?.getOutput();
  if (!root || !values || values.getCount() < 2) {
    return 0;
  }

  const first = values.getElement(0, [0, 0, 0]);
  const last = values.getElement(values.getCount() - 1, [0, 0, 0]);
  const height = Math.abs(root.getTranslation()[1]) || Math.abs(first[1]) || 1;

  return Math.hypot(last[0] - first[0], last[2] - first[2]) / height;
}

/** Data in the file that nothing in it uses (`prune` drops it), in bytes. */
function unusedBytes(document: Document): number {
  return document
    .getRoot()
    .listAccessors()
    .filter((accessor) => accessor.listParents().every((parent) => parent.propertyType === 'Root'))
    .reduce((sum, accessor) => sum + accessor.getByteLength(), 0);
}

/** What is in a model's file, for the checks (`checkModel`, `lib/assetChecks.ts`). */
export async function inspectModel(bytes: Uint8Array): Promise<ModelInspection> {
  const document = await GLB.readBinary(bytes);
  const root = document.getRoot();
  let triangles = 0;
  let vertices = 0;
  let open = 0;
  let quantized = false;

  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const position = primitive.getAttribute('POSITION');
      if (primitive.getMode() !== TRIANGLES || !position) {
        continue;
      }
      const corners = cornersOf(primitive);
      triangles += corners.length / 3;
      vertices += position.getCount();
      open += openEdges(position, corners);
    }
  }
  // Quantized with no way back: a skinned mesh whose points are integers, its extras silent.
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    const stored = mesh
      ?.listPrimitives()
      .some((primitive) => primitive.getAttribute('POSITION')?.getComponentType() !== FLOAT);
    quantized ||= Boolean(
      node.getSkin() && stored && !isQuantization(mesh?.getExtras()[QUANTIZATION]),
    );
  }

  const skins = root.listSkins();
  const skinRoots = skins.map((skin) => {
    const joints = skin.listJoints();
    return joints
      .filter((joint) => !joints.includes(joint.getParentNode() as GltfNode))
      .map((joint) => joint.getName());
  });
  const hips = skins[0]?.listJoints().find((joint) => skinRoots[0]?.includes(joint.getName()));
  const clips: ClipFacts[] = root.listAnimations().map((animation) => ({
    name: animation.getName(),
    duration: Math.max(
      0,
      ...animation.listSamplers().map((sampler) => sampler.getInput()?.getMax([0])[0] ?? 0),
    ),
    travel: travelOf(document, animation.getName(), hips),
  }));

  return {
    bytes: bytes.length,
    triangles,
    vertices,
    openEdges: open,
    quantized,
    textureSides: root.listTextures().map((texture) => Math.max(0, ...(texture.getSize() ?? []))),
    extensions: root.listExtensionsUsed().map((extension) => extension.extensionName),
    skinRoots,
    bones: skins.flatMap((skin) => skin.listJoints().map((joint) => joint.getName())),
    clips,
    unusedBytes: unusedBytes(document),
  };
}

export interface ModelFacts {
  triangles: number;
  textureSide: number;
  /** The video memory one copy of it takes, in bytes (`modelVideoBytes`). */
  video: number;
}

/**
 * A model's triangles, the longest side of its largest texture (0 with none), and the video
 * memory one copy takes: the same sum over the same facts as its manifest entry's inspection
 * gives (`inspectModel`), so the workbench shows what `pnpm assets` prints.
 */
export async function readModel(bytes: Uint8Array): Promise<ModelFacts> {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const root = (await io.readBinary(bytes)).getRoot();
  let triangles = 0;
  let vertices = 0;

  for (const mesh of root.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      // Only plain triangle lists: what Meshy and gltf-transform write.
      const position = primitive.getAttribute('POSITION');
      if (primitive.getMode() === TRIANGLES && position) {
        triangles += (primitive.getIndices()?.getCount() ?? position.getCount()) / 3;
        vertices += position.getCount();
      }
    }
  }

  const textureSides = root
    .listTextures()
    .map((texture) => Math.max(0, ...(texture.getSize() ?? [])));

  return {
    triangles,
    textureSide: Math.max(0, ...textureSides),
    video: modelVideoBytes({ textureSides, vertices, triangles }),
  };
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? filesUnder(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

/** Every shipped file under `dir` (`ASSETS_DIR` by default), with what it costs, by path. */
export async function readAssetFacts(dir: string = ASSETS_DIR): Promise<AssetFacts[]> {
  const facts: AssetFacts[] = [];

  const manifest = readManifest(dir);
  for (const file of filesUnder(dir).sort()) {
    const path = relative(dir, file).split(sep).join('/');
    // A model's kind is its entry's: a player's model need not be in player/.
    const kind = manifest[path]?.kind ?? assetKind(path);
    if (kind === null) {
      continue;
    }

    const bytes = readFileSync(file);
    const model = path.endsWith('.glb')
      ? await readModel(bytes)
      : { triangles: 0, textureSide: 0, video: 0 };
    facts.push({ path, kind, bytes: bytes.length, ...model });
  }

  return facts;
}

/** Where the game's definitions are, from the repository's root. */
export const CONTENT_DIR = 'src/modules/game/content';

/** Every definition in `folder` of `dir`, in order of file, as it is on disk. */
function definitionsIn<T>(dir: string, folder: string): T[] {
  const under = join(dir, folder);

  return existsSync(under)
    ? readdirSync(under)
        .filter((file) => file.endsWith('.json'))
        .sort()
        .map((file) => JSON.parse(readFileSync(join(under, file), 'utf8')) as T)
    : [];
}

/**
 * What of the definitions in `dir` (`CONTENT_DIR` by default) says which models a game holds
 * (`gameModels`, `lib/gameModels.ts`), read as they are on disk: for `pnpm assets`, which runs
 * with no bundler to gather them. Unchecked: the tests check the definitions. What each level
 * wears is read from `surfaces/` and `dress/` (`wornByLevel`, `lib/surface.ts`, written out here:
 * that file imports through `@/`, which Node cannot resolve).
 */
export function readModelUsers(dir: string = CONTENT_DIR): ModelUsers {
  const surfaces = definitionsIn<SurfaceDefinition>(dir, 'surfaces');
  const worn = definitionsIn<LevelDress>(dir, 'dress').map(({ level, floor, blocks }) => {
    const named = new Set([floor, ...Object.values(blocks)]);
    const models = surfaces.filter(({ id }) => named.has(id)).map(({ model }) => model);

    return [level, [...new Set(models)].sort()];
  });

  return {
    characters: definitionsIn(dir, 'characters'),
    enemies: definitionsIn(dir, 'enemies'),
    weapons: definitionsIn(dir, 'weapons'),
    props: definitionsIn(dir, 'props'),
    levels: definitionsIn(dir, 'levels'),
    worn: Object.fromEntries(worn),
  };
}

/** The manifest's file, under `assets/`. */
export const MANIFEST_FILE = 'manifest.json';

/** What a file under `assets/` came from, and under what terms, for its entry. */
export interface Provenance {
  source: string;
  licence: string | null;
}

/**
 * The folders under `assets/` whose models have entries: the characters', props', weapons' and
 * surfaces'.
 */
const MODEL_FOLDERS = ['characters', 'props', 'surfaces', 'weapons'];

/** Every model file under `dir` (`assets/`), by its path under it: what has an entry. */
export function modelFiles(dir: string = ASSETS_DIR): string[] {
  return MODEL_FOLDERS.flatMap((folder) => {
    const under = join(dir, folder);
    return existsSync(under) ? filesUnder(under) : [];
  })
    .map((file) => relative(dir, file).split(sep).join('/'))
    .filter((path) => path.endsWith('.glb'))
    .sort();
}

/** The manifest in `dir`, as it is on disk (unchecked: the tests check it), or none. */
export function readManifest(dir: string = ASSETS_DIR): Manifest {
  const path = join(dir, MANIFEST_FILE);
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Manifest) : {};
}

/** Write `manifest` to `dir`, its paths in order: the same entries give the same bytes. */
export function writeManifest(manifest: Manifest, dir: string = ASSETS_DIR): void {
  const sorted = Object.fromEntries(
    Object.keys(manifest)
      .sort()
      .map((path) => [path, manifest[path]]),
  );
  const file = join(dir, MANIFEST_FILE);
  writeFileSync(`${file}.writing`, stableJson(sorted));
  renameSync(`${file}.writing`, file);
}

export interface ManifestEntryParams {
  /** Under `assets/`. */
  path: string;
  bytes: Uint8Array;
  /** What it is: its earlier entry's, else what its place says (`assetKind`). */
  kind: ManifestEntry['kind'];
  provenance: Provenance;
}

/** The entry for the file at `path`, read from its bytes. */
export async function manifestEntryOf({
  bytes,
  kind,
  provenance,
}: ManifestEntryParams): Promise<ManifestEntry> {
  const model = await inspectModel(bytes);

  return {
    kind,
    bytes: bytes.length,
    triangles: model.triangles,
    textureSide: Math.max(0, ...model.textureSides),
    clips: model.clips.map(({ name }) => name),
    source: provenance.source,
    licence: provenance.licence,
    // What the checks read, for the browser to check it with (a clip is never checked).
    inspection: kind === 'clip' ? null : model,
  };
}

/** What the files are, read from them: each entry as `refreshManifest` would write it. */
export interface ManifestProblemsParams {
  manifest: Manifest;
  files: Manifest;
}

/**
 * Where `manifest` no longer says what the files are: a file with no entry, an entry with no
 * file, or one whose bytes, triangles, texture, clips or inspection differ from its file's. Empty when it
 * holds. The loading bar counts on its sizes; `pnpm characters` and `pnpm asset:add` write it.
 */
export function manifestProblems({ manifest, files }: ManifestProblemsParams): string[] {
  const problems: string[] = [];
  const facts = ['bytes', 'triangles', 'textureSide', 'clips'] as const;

  for (const [path, file] of Object.entries(files)) {
    const entry = manifest[path];
    if (!entry) {
      problems.push(`${path}: not in the manifest`);
      continue;
    }
    for (const fact of facts) {
      if (JSON.stringify(entry[fact]) !== JSON.stringify(file[fact])) {
        problems.push(
          `${path}: the manifest says ${fact} ${JSON.stringify(entry[fact])}, the file ${JSON.stringify(file[fact])}`,
        );
      }
    }
    if (!sameData(entry.inspection, file.inspection)) {
      problems.push(`${path}: the manifest's inspection is not what is in the file`);
    }
  }
  for (const path of Object.keys(manifest)) {
    if (!files[path]) {
      problems.push(`${path}: in the manifest, but there is no such file`);
    }
  }

  return problems;
}

/** What is known of a file being added: where it came from, and what it is. */
export interface GivenEntry extends Provenance {
  kind?: ManifestEntry['kind'];
}

/** Where nobody said where a file came from. */
export const UNKNOWN: Provenance = { source: 'unknown', licence: null };

/**
 * The manifest for the model files in `dir` as they are now: each entry read again from its
 * file, keeping its kind, source and licence (`given` first, for the files just added); entries
 * for files that are gone are dropped. Nothing is written.
 */
export async function manifestOfFiles(
  dir: string = ASSETS_DIR,
  given: Readonly<Record<string, GivenEntry>> = {},
): Promise<Manifest> {
  const before = readManifest(dir);
  const manifest: Manifest = {};

  for (const path of modelFiles(dir)) {
    const kind = given[path]?.kind ?? before[path]?.kind ?? assetKind(path);
    if (
      kind !== 'player' &&
      kind !== 'enemy' &&
      kind !== 'prop' &&
      kind !== 'weapon' &&
      kind !== 'clip'
    ) {
      continue;
    }
    manifest[path] = await manifestEntryOf({
      path,
      bytes: readFileSync(join(dir, path)),
      kind,
      provenance: given[path] ?? before[path] ?? UNKNOWN,
    });
  }

  return manifest;
}

/** `manifestOfFiles`, written to `dir`'s manifest, and returned. */
export async function refreshManifest(
  dir: string = ASSETS_DIR,
  given: Readonly<Record<string, GivenEntry>> = {},
): Promise<Manifest> {
  const manifest = await manifestOfFiles(dir, given);
  writeManifest(manifest, dir);

  return manifest;
}
