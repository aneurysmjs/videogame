import { getBounds } from '@gltf-transform/functions';
import { describe, expect, it } from 'vitest';
import { GLB, inspectModel } from '@/modules/game/infra/assetFacts';
import { shrinkModel } from '@/modules/game/infra/assetShrink';
import { testWeapon } from '@/modules/game/infra/testModel';
import { layWeapon } from '@/modules/game/infra/weaponModel';

describe('layWeapon', () => {
  it('lays a weapon exported along −x under scaled roots with its butt at 0 and its barrel along +z', async () => {
    const { bytes, length } = await layWeapon(await testWeapon());
    const document = await GLB.readBinary(bytes);
    const { min, max } = getBounds(document.getRoot().listScenes()[0]);

    expect(length).toBeCloseTo(1);
    expect(min[2]).toBeCloseTo(0);
    expect(max[2]).toBeCloseTo(1);
    // The barrel, 2 cm across, round the axis at the muzzle; the grip under it.
    expect([min[0], max[0]]).toEqual([expect.closeTo(-0.03), expect.closeTo(0.03)]);
    expect(min[1]).toBeCloseTo(-0.19);
    expect(max[1]).toBeCloseTo(0.04);
    // Nothing is left to scale it: the roots' hundredth and hundred are baked away.
    for (const node of document.getRoot().listNodes()) {
      expect(node.getScale()).toEqual([1, 1, 1]);
    }
  });

  it('changes nothing of what it is: the same triangles, still closed, and shrinks as any model', async () => {
    const raw = await testWeapon();
    const { bytes } = await layWeapon(raw);
    const [before, after] = await Promise.all([inspectModel(raw), inspectModel(bytes)]);

    expect(after.triangles).toBe(before.triangles);
    expect(after.openEdges).toBe(0);
    const shrunk = await shrinkModel(bytes, { textureSide: 1024 });
    const { min, max } = getBounds((await GLB.readBinary(shrunk.bytes)).getRoot().listScenes()[0]);
    // Quantized, its way back in its node: laid out the same, to a tenth of a millimetre.
    expect(min[2]).toBeCloseTo(0, 3);
    expect(max[2]).toBeCloseTo(1, 3);
  });
});
