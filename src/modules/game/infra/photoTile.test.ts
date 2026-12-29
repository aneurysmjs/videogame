import { describe, expect, it } from 'vitest';
import { GLB, inspectModel } from '@/modules/game/infra/assetFacts';
import { encodePng } from '@/modules/game/infra/photoBox';
import { photoTileModel } from '@/modules/game/infra/photoTile';
import { checkModel, checkSurface } from '@/modules/game/lib/assetChecks';
import { BUDGETS } from '@/modules/game/lib/budgets';
import { type Raster, raster } from '@/modules/game/lib/photoBox';
import { photoTile } from '@/modules/game/lib/photoTile';

/** glTF's code for a map that repeats. */
const REPEAT = 10497;

/** A photo of 40 × 24 pixels, each a little different: no two rows or columns alike. */
function testPhoto(): Raster {
  const photo = raster(40, 24, 3);
  for (let i = 0; i < photo.data.length; i += 1) {
    photo.data[i] = ((i * 37) % 101) / 100;
  }
  return photo;
}

/** A surface of 16 px a side, made of the photo. */
function testTile() {
  return photoTile({
    photo: testPhoto(),
    margin: 4,
    even: 2,
    side: 16,
    relief: { grain: 1, detail: 2 },
    strength: 10,
  });
}

describe('photoTileModel', () => {
  it('is a surface the intake takes as it is: a square, its colour and normal map, nothing to fix', async () => {
    const bytes = await photoTileModel({
      tile: testTile(),
      name: 'worn-concrete',
      roughness: 0.85,
    });
    const model = await inspectModel(bytes);

    expect(model).toMatchObject({ triangles: 2, vertices: 4, textureSides: [16, 16], bones: [] });
    expect(checkModel(model, { kind: 'prop', clips: {}, budgets: BUDGETS })).toEqual([]);
    expect(checkSurface(model)).toEqual([]);
  });

  it('carries one material, named as told, as rough as told and no metal', async () => {
    const bytes = await photoTileModel({
      tile: testTile(),
      name: 'worn-concrete',
      roughness: 0.85,
    });
    const root = (await GLB.readBinary(bytes)).getRoot();
    const [material, ...more] = root.listMaterials();

    expect(more).toEqual([]);
    expect(material.getName()).toBe('worn-concrete');
    expect(material.getRoughnessFactor()).toBeCloseTo(0.85, 6);
    expect(material.getMetallicFactor()).toBe(0);
    expect(root.listMeshes().map((mesh) => mesh.getName())).toEqual(['worn-concrete']);
    expect(root.listNodes().map((node) => node.getName())).toEqual(['worn-concrete']);
  });

  it('has the tile’s colour and its normals as its two maps, both set to repeat each way', async () => {
    const tile = testTile();
    const bytes = await photoTileModel({ tile, name: 'worn-concrete', roughness: 0.85 });
    const root = (await GLB.readBinary(bytes)).getRoot();
    const [material] = root.listMaterials();
    const colour = material.getBaseColorTexture();
    const normal = material.getNormalTexture();

    expect(root.listTextures()).toHaveLength(2);
    expect(colour?.getName()).toBe('worn-concrete_colour');
    expect(normal?.getName()).toBe('worn-concrete_normal');
    expect(colour?.getMimeType()).toBe('image/png');
    expect(normal?.getMimeType()).toBe('image/png');
    // The very pictures it was given, as PNG.
    expect(colour?.getImage()).toEqual(await encodePng(tile.colour));
    expect(normal?.getImage()).toEqual(await encodePng(tile.normal));
    for (const info of [material.getBaseColorTextureInfo(), material.getNormalTextureInfo()]) {
      expect(info?.getWrapS()).toBe(REPEAT);
      expect(info?.getWrapT()).toBe(REPEAT);
    }
  });

  it('lays the whole of its maps over its square, a metre a side', async () => {
    const bytes = await photoTileModel({
      tile: testTile(),
      name: 'worn-concrete',
      roughness: 0.85,
    });
    const [mesh] = (await GLB.readBinary(bytes)).getRoot().listMeshes();
    const [primitive] = mesh.listPrimitives();
    const position = primitive.getAttribute('POSITION');
    const uv = primitive.getAttribute('TEXCOORD_0');

    expect(position?.getMin([0, 0, 0])).toEqual([0, 0, 0]);
    expect(position?.getMax([0, 0, 0])).toEqual([1, 1, 0]);
    expect(uv?.getMin([0, 0])).toEqual([0, 0]);
    expect(uv?.getMax([0, 0])).toEqual([1, 1]);
  });
});
