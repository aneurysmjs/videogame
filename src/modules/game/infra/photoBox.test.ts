import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { GLB, inspectModel } from '@/modules/game/infra/assetFacts';
import { encodePng, photoBoxModel, readRaster } from '@/modules/game/infra/photoBox';
import { checkModel } from '@/modules/game/lib/assetChecks';
import { BUDGETS } from '@/modules/game/lib/budgets';
import { photoBox, type Raster, raster } from '@/modules/game/lib/photoBox';

const folder = mkdtempSync(join(tmpdir(), 'photo-box-'));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** A photo of 48 × 40 pixels, each a little different: no two rows or columns alike. */
function testPhoto(): Raster {
  const photo = raster(48, 40, 3);
  for (let i = 0; i < photo.data.length; i += 1) {
    photo.data[i] = ((i * 37) % 101) / 100;
  }
  return photo;
}

describe('readRaster and encodePng', () => {
  it('give back the pixels they were given, to the nearest of 256 steps', async () => {
    const photo = testPhoto();
    const path = join(folder, 'photo.png');
    writeFileSync(path, await encodePng(photo));

    const read = await readRaster(path);

    expect(read).toMatchObject({ width: 48, height: 40, channels: 3 });
    expect(read.data.every((value, i) => Math.abs(value - photo.data[i]) <= 0.5 / 255)).toBe(true);
  });
});

describe('photoBoxModel', () => {
  it('is a prop the intake takes as it is: a box, its colour and normal map, nothing to fix', async () => {
    const box = photoBox({
      photo: testPhoto(),
      corners: {
        topLeft: { x: 4, y: 6 },
        topRight: { x: 44, y: 3 },
        bottomRight: { x: 43, y: 30 },
        bottomLeft: { x: 5, y: 36 },
      },
      inset: 1,
      // Long enough for the front, the top and both ends to fit down the texture.
      size: { length: 4, height: 1, thickness: 0.5 },
      side: 32,
      gap: 2,
      relief: { grain: 1, detail: 3 },
      strength: 10,
    });

    const bytes = await photoBoxModel({ box, name: 'slab', roughness: 0.9 });
    const model = await inspectModel(bytes);
    const document = await GLB.readBinary(bytes);
    const [material] = document.getRoot().listMaterials();

    expect(model).toMatchObject({ triangles: 12, vertices: 24, textureSides: [32, 32], bones: [] });
    expect(checkModel(model, { kind: 'prop', clips: {}, budgets: BUDGETS })).toEqual([]);
    expect(material.getName()).toBe('slab');
    expect(material.getMetallicFactor()).toBe(0);
    expect(material.getRoughnessFactor()).toBeCloseTo(0.9, 6);
    expect(material.getBaseColorTexture()?.getName()).toBe('slab_colour');
    expect(material.getNormalTexture()?.getName()).toBe('slab_normal');
  });
});
