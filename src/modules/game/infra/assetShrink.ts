// Shrinking a model for the game, without changing how it looks or what the game does with it:
// `pnpm asset:add` runs it on every download, `pnpm characters` on every model.glb. Node only,
// never in the game's bundle.
//
// A Node script imports this file as it is (Node strips the types), so it imports only packages,
// project files that import nothing by their relative path with `.ts`, and `import type`.

import {
  Accessor,
  type Document,
  Logger,
  type Mesh,
  Node,
  type Texture,
} from '@gltf-transform/core';
import { EXTTextureWebP } from '@gltf-transform/extensions';
import {
  dedup,
  listTextureSlots,
  prune,
  quantize,
  textureCompress,
  weld,
} from '@gltf-transform/functions';
import sharp from 'sharp';
import { QUANTIZATION, type Quantization } from '../lib/quantization.ts';
import { GLB } from './assetFacts.ts';

/**
 * A texture's longest side, at most, and how good its WebP is (of 100): a character's. A prop's
 * side is its budget's (`BUDGETS.textureSide.prop`), given to `shrinkModel`.
 */
export const TEXTURE = { side: 2048, quality: 88 } as const;

/**
 * The mask of a suit's lights (`engine/suitLights.ts`): its longest side, at most. It says only
 * where the lights are, their colour is the colour map's, so it is small: 1.4 MB of video memory
 * with its mipmaps, where a fourth map of 2,048 px would be 22.4 and over a character's budget.
 */
export const LIGHTS = { side: 512 } as const;

/** The name of the slot a glTF material keeps its emissive map in. */
const EMISSIVE = 'emissiveTexture';

export interface ShrinkModelParams {
  /** A texture's longest side, at most, in pixels. */
  textureSide?: number;
}

/** Vertices a triangle past which a mesh is welded: a welded one has about 0.5. */
const UNWELDED = 1.5;

/** Bits a stored point has: as many as the 16-bit integers it is kept in. */
const POSITION_BITS = 16;

/** What shrinking did to a model. */
export interface Shrunk {
  bytes: Uint8Array;
  /** What it did, one phrase each; empty when the model was already as small (`bytes` is then the input). */
  steps: string[];
}

/** Whether `mesh` is drawn skinned: its points are then put back on load (`Quantization`). */
function isSkinned(mesh: Mesh): boolean {
  return mesh.listParents().some((parent) => parent instanceof Node && parent.getSkin() !== null);
}

/**
 * The way back from `mesh`'s stored points to where they are, as gltf-transform's `quantize`
 * works it out: its box's centre, and half its longest side (the same in every direction, so no
 * normal turns).
 */
function quantizationOf(mesh: Mesh): Quantization {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const primitive of mesh.listPrimitives()) {
    const position = primitive.getAttribute('POSITION');
    const min = position?.getMin([]) ?? [];
    const max = position?.getMax([]) ?? [];
    for (let axis = 0; axis < 3; axis += 1) {
      low[axis] = Math.min(low[axis], min[axis] ?? Infinity);
      high[axis] = Math.max(high[axis], max[axis] ?? -Infinity);
    }
  }

  return {
    offset: [0, 1, 2].map((axis) => (low[axis] + high[axis]) / 2) as Quantization['offset'],
    scale: Math.max(...[0, 1, 2].map((axis) => (high[axis] - low[axis]) / 2)),
  };
}

/** The meshes whose points are still 32-bit floats: what quantizing would shrink. */
function floatMeshes(document: Document): Mesh[] {
  return document
    .getRoot()
    .listMeshes()
    .filter((mesh) =>
      mesh
        .listPrimitives()
        .some(
          (primitive) =>
            primitive.getAttribute('POSITION')?.getComponentType() === Accessor.ComponentType.FLOAT,
        ),
    );
}

function vertexRatio(document: Document): number {
  let vertices = 0;
  let corners = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const count = primitive.getAttribute('POSITION')?.getCount() ?? 0;
      vertices += count;
      corners += primitive.getIndices()?.getCount() ?? count;
    }
  }

  return corners === 0 ? 0 : vertices / (corners / 3);
}

/**
 * Each material's emissive map, once each: the masks of a suit's lights. One that is some other
 * map too (a colour map named twice) is made a map of its own first, so the mask changes no
 * other map.
 */
function lightsMapsOf(document: Document): Texture[] {
  const maps = new Set<Texture>();
  for (const material of document.getRoot().listMaterials()) {
    const map = material.getEmissiveTexture();
    if (map === null) {
      continue;
    }
    if (listTextureSlots(map).some((slot) => slot !== EMISSIVE)) {
      const own = map.clone();
      material.setEmissiveTexture(own);
      maps.add(own);
    } else {
      maps.add(map);
    }
  }

  return [...maps];
}

/**
 * Make `map` the mask of a suit's lights: `LIGHTS.side` at most, each pixel as bright as its
 * brightest colour was (where a light is, whatever its colour), kept without loss, so what is
 * dark stays dark however bright the lights are drawn. Whether it changed: a mask already one is
 * left as it is.
 */
async function maskLights(map: Texture): Promise<boolean> {
  const image = map.getImage();
  if (image === null) {
    return false;
  }
  const { data, info } = await sharp(image)
    .removeAlpha()
    .toColourspace('srgb')
    .resize({ width: LIGHTS.side, height: LIGHTS.side, fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const mask = new Uint8Array(width * height);
  let grey = true;
  for (let pixel = 0; pixel < mask.length; pixel += 1) {
    const at = pixel * channels;
    let brightest = 0;
    for (let channel = 0; channel < channels; channel += 1) {
      brightest = Math.max(brightest, data[at + channel]);
      grey &&= data[at + channel] === data[at];
    }
    mask[pixel] = brightest;
  }
  const side = Math.max(0, ...(map.getSize() ?? []));
  if (grey && side <= LIGHTS.side && map.getMimeType() === 'image/webp') {
    return false;
  }
  const bytes = await sharp(mask, { raw: { width, height, channels: 1 } })
    .webp({ lossless: true })
    .toBuffer();
  map.setImage(new Uint8Array(bytes)).setMimeType('image/webp');

  return true;
}

/**
 * Make a model as small as it can be without looking or playing any differently:
 * - drop the data nothing in it uses (Meshy's files carry up to 1 MB of it), and merge what is
 *   there twice;
 * - weld a mesh that never was (one vertex a corner);
 * - quantize its mesh (16-bit points, smaller normals, UVs and weights), writing down how to put
 *   it back: the game does on load (`lib/quantization.ts`), so the hands it closes, the pose it
 *   works out and the cuts the laser makes are all in 32-bit metres as before;
 * - make its textures WebP, `textureSide` at most (`TEXTURE.side` unless told);
 * - make its emissive map, if it has one, the mask of its suit's lights (`LIGHTS`): small, and
 *   of where they are alone.
 *
 * A mesh that is not skinned (a prop) is quantized too: gltf-transform puts the way back in its
 * node's place and scale, which three.js applies as it draws.
 *
 * Its clips all stay, so the editor's preview still plays them (the ones the game never plays
 * cost a few kB). The same file gives the same bytes; one already done is given back as it is.
 */
export async function shrinkModel(
  input: Uint8Array,
  { textureSide = TEXTURE.side }: ShrinkModelParams = {},
): Promise<Shrunk> {
  const document = await GLB.readBinary(input);
  document.setLogger(new Logger(Logger.Verbosity.WARN));
  const root = document.getRoot();
  const steps: string[] = [];

  const unused = root
    .listAccessors()
    .filter((accessor) => accessor.listParents().every((parent) => parent.propertyType === 'Root'));
  if (unused.length > 0) {
    steps.push(`dropped ${unused.length} pieces of data nothing used`);
  }
  // Only what nothing refers to: every attribute, leaf bone and texture that is used stays.
  await document.transform(
    prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true }),
    dedup(),
  );

  if (vertexRatio(document) > UNWELDED) {
    await document.transform(weld());
    steps.push('welded');
  }

  // Quantized: about half the mesh's bytes. A skinned mesh is put back on load
  // (`engine/dequantize.ts`) from the way back written in its extras. Not a mesh with morph
  // targets: quantize pads its box for them, and the way back would be another.
  const floats = floatMeshes(document);
  const morphs = floats.some((mesh) =>
    mesh.listPrimitives().some((primitive) => primitive.listTargets().length > 0),
  );
  if (floats.length > 0 && !morphs) {
    for (const mesh of floats.filter(isSkinned)) {
      mesh.setExtras({ ...mesh.getExtras(), [QUANTIZATION]: quantizationOf(mesh) });
    }
    await document.transform(
      quantize({ quantizePosition: POSITION_BITS, cleanup: false }),
      prune({ keepLeaves: true, keepAttributes: true, keepSolidTextures: true }),
      dedup(),
    );
    steps.push('quantized');
  }

  // A suit's lights first: their mask is kept without loss, and is no texture of the next step's.
  const lights = lightsMapsOf(document);
  let masked = 0;
  for (const map of lights) {
    masked += (await maskLights(map)) ? 1 : 0;
  }
  if (masked > 0) {
    document.createExtension(EXTTextureWebP).setRequired(true);
    steps.push(`made its lights a mask, ${LIGHTS.side} px at most`);
  }

  const heavy = root.listTextures().filter((texture) => {
    const side = Math.max(0, ...(texture.getSize() ?? []));
    return (
      !lights.includes(texture) && (texture.getMimeType() !== 'image/webp' || side > textureSide)
    );
  });
  if (heavy.length > 0) {
    await document.transform(
      textureCompress({
        encoder: sharp,
        targetFormat: 'webp',
        quality: TEXTURE.quality,
        resize: [textureSide, textureSide],
        // Every map but the lights' mask.
        slots: new RegExp(`^(?!${EMISSIVE}$)`),
      }),
    );
    steps.push(`made ${heavy.length} textures WebP, ${textureSide} px at most`);
  }

  if (steps.length === 0) {
    return { bytes: input, steps };
  }

  return { bytes: await GLB.writeBinary(document), steps };
}
