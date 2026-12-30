import type { Texture } from '@gltf-transform/core';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { GLB, inspectModel } from '@/modules/game/infra/assetFacts';
import { LIGHTS, shrinkModel } from '@/modules/game/infra/assetShrink';
import { TEST_LIGHT, testModel, testProp } from '@/modules/game/infra/testModel';
import { checkModel } from '@/modules/game/lib/assetChecks';
import { BUDGETS } from '@/modules/game/lib/budgets';
import { modelVideoBytes } from '@/modules/game/lib/videoMemory';

/** A map of a model's file as its pixels: three bands each, a row after a row. */
interface Pixels {
  width: number;
  mime: string;
  /** The pixel at (`x`, `y`) from its top left: its red, green and blue. */
  at(x: number, y: number): number[];
}

async function pixelsOf(map: Texture | null): Promise<Pixels> {
  const { data, info } = await sharp(map?.getImage() ?? new Uint8Array())
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });

  return {
    width: info.width,
    mime: map?.getMimeType() ?? '',
    at: (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)],
  };
}

/** The first material of a model's file: its colour map and its emissive map, as pixels. */
async function mapsOf(bytes: Uint8Array) {
  const [material] = (await GLB.readBinary(bytes)).getRoot().listMaterials();

  return {
    colour: await pixelsOf(material.getBaseColorTexture()),
    lights: await pixelsOf(material.getEmissiveTexture()),
  };
}

describe('inspectModel', () => {
  it('reads what the checks need from a model', async () => {
    const bytes = await testModel({ walkTravel: 0.5 });
    const model = await inspectModel(bytes);

    expect(model).toMatchObject({
      bytes: bytes.length,
      triangles: 4,
      vertices: 4,
      openEdges: 0,
      quantized: false,
      textureSides: [],
      extensions: [],
      skinRoots: [['mixamorig:Hips']],
      bones: ['mixamorig:Hips', 'mixamorig:Spine'],
      unusedBytes: 0,
    });
    expect(model.clips).toEqual([
      { name: 'Walking', duration: expect.closeTo(1.2), travel: expect.closeTo(0.5) },
    ]);
  });

  it('counts the edges of an open mesh, and none in a closed one never welded', async () => {
    expect((await inspectModel(await testModel({ open: true }))).openEdges).toBe(3);
    expect(await inspectModel(await testModel({ unwelded: true }))).toMatchObject({
      vertices: 12,
      openEdges: 0,
    });
  });

  it('tells quantized vertices, a second root and data nothing uses', async () => {
    const model = await inspectModel(
      await testModel({ quantized: true, bones: ['mixamorig:Spine', 'Prop'], unused: 400 }),
    );

    expect(model.quantized).toBe(true);
    expect(model.skinRoots).toEqual([['mixamorig:Hips', 'Prop']]);
    expect(model.unusedBytes).toBe(400);
  });
});

describe('shrinkModel', () => {
  it('drops data nothing uses and welds a mesh that never was, changing nothing else', async () => {
    const before = await inspectModel(await testModel({ unwelded: true, unused: 4000 }));
    const shrunk = await shrinkModel(await testModel({ unwelded: true, unused: 4000 }));
    const after = await inspectModel(shrunk.bytes);

    expect(shrunk.steps).toEqual(['dropped 1 pieces of data nothing used', 'welded', 'quantized']);
    expect(after).toMatchObject({
      triangles: before.triangles,
      vertices: 4,
      openEdges: 0,
      unusedBytes: 0,
      skinRoots: before.skinRoots,
      bones: before.bones,
      clips: before.clips,
    });
    expect(after.bytes).toBeLessThan(before.bytes);
  });

  it('quantizes with a way back, and gives back a model already as small as it is', async () => {
    const shrunk = await shrinkModel(await testModel());

    expect(shrunk.steps).toEqual(['quantized']);
    expect((await inspectModel(shrunk.bytes)).quantized).toBe(false);
    expect(await shrinkModel(shrunk.bytes)).toEqual({ bytes: shrunk.bytes, steps: [] });
  });

  it('shrinks a prop to its own texture side, and the checks pass it', async () => {
    const shrunk = await shrinkModel(await testProp({ textureSide: 2048 }), {
      textureSide: 1024,
    });
    const model = await inspectModel(shrunk.bytes);

    expect(shrunk.steps).toEqual(['quantized', 'made 1 textures WebP, 1024 px at most']);
    expect(model).toMatchObject({ textureSides: [1024], triangles: 12, skinRoots: [] });
    expect(checkModel(model, { kind: 'prop', clips: {}, budgets: BUDGETS })).toEqual([]);
  });

  it('makes an emissive map the mask of a suit’s lights: small, and of where they are alone', async () => {
    const shrunk = await shrinkModel(await testProp({ textureSide: 2048, lights: 2048 }), {
      textureSide: 1024,
    });
    const model = await inspectModel(shrunk.bytes);

    expect(shrunk.steps).toEqual([
      'quantized',
      `made its lights a mask, ${LIGHTS.side} px at most`,
      'made 1 textures WebP, 1024 px at most',
    ]);
    expect([...model.textureSides].sort((a, b) => a - b)).toEqual([LIGHTS.side, 1024]);

    // As bright as the light's brightest colour where a light is, in every band; black elsewhere.
    const { lights, colour } = await mapsOf(shrunk.bytes);
    expect(lights.mime).toBe('image/webp');
    expect(lights.at(LIGHTS.side / 2, LIGHTS.side / 16)).toEqual([240, 240, 240]);
    expect(lights.at(LIGHTS.side / 2, LIGHTS.side / 2)).toEqual([0, 0, 0]);
    expect(Math.max(TEST_LIGHT.r, TEST_LIGHT.g, TEST_LIGHT.b)).toBe(240);
    // The colour map is the next step's, as it always was.
    expect(colour.width).toBe(1024);

    // A mask is left as it is: the same file gives the same bytes.
    expect(await shrinkModel(shrunk.bytes, { textureSide: 1024 })).toEqual({
      bytes: shrunk.bytes,
      steps: [],
    });
  });

  it('gives a colour map named as the emissive map too a mask of its own, and keeps its colours', async () => {
    const shrunk = await shrinkModel(await testProp({ textureSide: 256, lights: 'colour' }), {
      textureSide: 1024,
    });
    const model = await inspectModel(shrunk.bytes);
    const { lights, colour } = await mapsOf(shrunk.bytes);

    expect(model.textureSides).toHaveLength(2);
    // '#a08060', the prop's one colour, within what WebP keeps of it; its mask the red's 160.
    const [red, green, blue] = colour.at(128, 128);
    expect(Math.abs(red - 0xa0) + Math.abs(green - 0x80) + Math.abs(blue - 0x60)).toBeLessThan(8);
    expect(lights.at(128, 128)).toEqual([0xa0, 0xa0, 0xa0]);
  });

  it('keeps the mask small enough to fit beside a character’s three maps, where a larger would not', () => {
    const maps = [2048, 2048, 2048];
    // An enemy at its budget of triangles, a vertex a triangle (a welded mesh has fewer).
    const enemy = { triangles: BUDGETS.triangles.enemy, vertices: BUDGETS.triangles.enemy };
    const video = (lights: number) =>
      modelVideoBytes({ ...enemy, textureSides: [...maps, lights] });

    expect(video(LIGHTS.side)).toBeLessThan(BUDGETS.video.enemy);
    expect(video(LIGHTS.side * 2)).toBeGreaterThan(BUDGETS.video.enemy);
    // The mask itself: 1.4 MB with its mipmaps.
    expect(video(LIGHTS.side) - video(0)).toBe(1_398_100);
  });

  it('leaves a model with no emissive map to the steps it always had', async () => {
    const plain = await shrinkModel(await testProp({ textureSide: 2048 }), { textureSide: 1024 });

    expect(plain.steps.some((step) => step.includes('lights'))).toBe(false);
  });
});
