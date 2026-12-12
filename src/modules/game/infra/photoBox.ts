// A box that wears a photo (lib/photoBox.ts) as a .glb: the photo read, the box's colour and
// normal map written as PNG, the mesh and one material. `scripts/make-wall.mts` makes the yard's
// wall with it, and `pnpm asset:add` then shrinks it as it does any prop. Node only, never in the
// game's bundle.
//
// A Node script imports this file as it is (Node strips the types), so it imports only packages,
// project files that import nothing by their relative path with `.ts`, and `import type`.

import {
  Document,
  type Material,
  type Primitive,
  type Texture,
  type TypedArray,
} from '@gltf-transform/core';
import sharp from 'sharp';
import type { BoxMesh, PhotoBox, Raster } from '../lib/photoBox.ts';
import { GLB } from './assetFacts.ts';

/** A photo as a raster of its colour (its alpha, if any, left out), as stored: sRGB. */
export async function readRaster(path: string): Promise<Raster> {
  const { data, info } = await sharp(path)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    channels: info.channels,
    data: Float64Array.from(data, (byte) => byte / 255),
  };
}

/** A raster as a PNG: each number to the nearest of 256 steps. */
export async function encodePng({ width, height, channels, data }: Raster): Promise<Uint8Array> {
  const bytes = Uint8Array.from(data, (value) => Math.round(Math.min(Math.max(value, 0), 1) * 255));
  const png = await sharp(bytes, { raw: { width, height, channels: channels as 1 | 3 } })
    .png()
    .toBuffer();
  return new Uint8Array(png);
}

export interface PhotoBoxModelParams {
  box: PhotoBox;
  /** The mesh's, the node's, the material's and (with `_colour`, `_normal`) the textures' name. */
  name: string;
  roughness: number;
}

function primitiveOf(document: Document, mesh: BoxMesh, material: Material): Primitive {
  const buffer = document.getRoot().listBuffers()[0];
  const accessor = (type: 'VEC3' | 'VEC2' | 'SCALAR', array: TypedArray) =>
    document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  return document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', mesh.positions))
    .setAttribute('NORMAL', accessor('VEC3', mesh.normals))
    .setAttribute('TEXCOORD_0', accessor('VEC2', mesh.uvs))
    .setIndices(accessor('SCALAR', mesh.indices))
    .setMaterial(material);
}

/** The box as a .glb: one mesh, one material (its colour, its normal map, one roughness). */
export async function photoBoxModel({
  box,
  name,
  roughness,
}: PhotoBoxModelParams): Promise<Uint8Array> {
  const document = new Document();
  document.createBuffer();
  const texture = async (part: string, raster: Raster): Promise<Texture> =>
    document
      .createTexture(`${name}_${part}`)
      .setImage(await encodePng(raster))
      .setMimeType('image/png');
  const material = document
    .createMaterial(name)
    .setBaseColorTexture(await texture('colour', box.colour))
    .setNormalTexture(await texture('normal', box.normal))
    .setMetallicFactor(0)
    .setRoughnessFactor(roughness);
  const mesh = document.createMesh(name).addPrimitive(primitiveOf(document, box.mesh, material));
  document.createScene().addChild(document.createNode(name).setMesh(mesh));

  return GLB.writeBinary(document);
}
