// A surface's maps (lib/photoTile.ts) as a .glb: one material on a square, its colour and its
// normal map written as PNG, repeating both ways. `scripts/make-surface.mts` makes a surface
// with it, and `pnpm asset:add --kind surface` then shrinks it as it does any model. Node only,
// never in the game's bundle.
//
// A Node script imports this file as it is (Node strips the types), so it imports only packages,
// project files that import nothing by their relative path with `.ts`, and `import type`.

import { Document, type Texture, TextureInfo } from '@gltf-transform/core';
import type { Raster } from '../lib/photoBox.ts';
import type { PhotoTile } from '../lib/photoTile.ts';
import { GLB } from './assetFacts.ts';
import { encodePng } from './photoBox.ts';

export interface PhotoTileModelParams {
  tile: PhotoTile;
  /** The mesh's, the node's, the material's and (with `_colour`, `_normal`) the textures' name. */
  name: string;
  /** How rough it is all over: a photo says nothing of it. */
  roughness: number;
}

/**
 * The surface as a .glb: a square of two triangles, one metre a side, that carries one material
 * (its colour, its normal map, one roughness), its maps set to repeat. The game draws nothing
 * with the square: it reads the material (`engine/surfaces.ts`).
 */
export async function photoTileModel({
  tile,
  name,
  roughness,
}: PhotoTileModelParams): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const texture = async (part: string, raster: Raster): Promise<Texture> =>
    document
      .createTexture(`${name}_${part}`)
      .setImage(await encodePng(raster))
      .setMimeType('image/png');
  const material = document
    .createMaterial(name)
    .setBaseColorTexture(await texture('colour', tile.colour))
    .setNormalTexture(await texture('normal', tile.normal))
    .setMetallicFactor(0)
    .setRoughnessFactor(roughness);
  for (const info of [material.getBaseColorTextureInfo(), material.getNormalTextureInfo()]) {
    info?.setWrapS(TextureInfo.WrapMode.REPEAT).setWrapT(TextureInfo.WrapMode.REPEAT);
  }

  const primitive = document
    .createPrimitive()
    .setAttribute(
      'POSITION',
      document
        .createAccessor()
        .setType('VEC3')
        .setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]))
        .setBuffer(buffer),
    )
    .setAttribute(
      'NORMAL',
      document
        .createAccessor()
        .setType('VEC3')
        .setArray(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]))
        .setBuffer(buffer),
    )
    .setAttribute(
      'TEXCOORD_0',
      document
        .createAccessor()
        .setType('VEC2')
        .setArray(new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]))
        .setBuffer(buffer),
    )
    .setIndices(
      document
        .createAccessor()
        .setType('SCALAR')
        .setArray(new Uint16Array([0, 1, 2, 2, 1, 3]))
        .setBuffer(buffer),
    )
    .setMaterial(material);
  const mesh = document.createMesh(name).addPrimitive(primitive);
  document.createScene().addChild(document.createNode(name).setMesh(mesh));

  return GLB.writeBinary(document);
}
