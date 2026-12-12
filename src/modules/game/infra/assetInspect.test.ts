import { describe, expect, it } from 'vitest';
import { inspectModel } from '@/modules/game/infra/assetFacts';
import { shrinkModel } from '@/modules/game/infra/assetShrink';
import { testModel, testProp } from '@/modules/game/infra/testModel';
import { checkModel } from '@/modules/game/lib/assetChecks';
import { BUDGETS } from '@/modules/game/lib/budgets';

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
});
