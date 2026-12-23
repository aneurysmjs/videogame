import { Document, NodeIO } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { assetKind, readAssetFacts, readModel } from '@/modules/game/infra/assetFacts';
import { PORTRAITS } from '@/modules/game/infra/portraits';
import { overBudget } from '@/modules/game/lib/budgets';

/** The start of a PNG `width` by `height`: all that is read of an image is its size. */
function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
  bytes.set(
    [...'IHDR'].map((letter) => letter.charCodeAt(0)),
    12,
  );
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);

  return bytes;
}

/** A .glb with `triangles` triangles in two primitives, one indexed, and two textures. */
async function model(triangles: number): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const corners = (count: number) =>
    document
      .createAccessor()
      .setType('VEC3')
      .setArray(new Float32Array(count * 3))
      .setBuffer(buffer);
  const indexed = document
    .createPrimitive()
    .setAttribute('POSITION', corners(3))
    .setIndices(
      document
        .createAccessor()
        .setType('SCALAR')
        .setArray(new Uint16Array(3 * (triangles - 1)))
        .setBuffer(buffer),
    );
  const plain = document.createPrimitive().setAttribute('POSITION', corners(3));
  document.createMesh().addPrimitive(indexed).addPrimitive(plain);
  document.createTexture().setMimeType('image/png').setImage(pngHeader(512, 1024));
  document.createTexture().setMimeType('image/png').setImage(pngHeader(256, 256));

  return new NodeIO().writeBinary(document);
}

describe('assetKind', () => {
  it('tells what a file in assets/ is from where it is', () => {
    expect(assetKind('characters/player/model.glb')).toBe('player');
    expect(assetKind('characters/enemy-type-3/model.glb')).toBe('enemy');
    expect(assetKind('characters/player/animations/run.glb')).toBe('clip');
    expect(assetKind('sounds/enemy-shot.wav')).toBe('sound');
    expect(assetKind('sounds/voice.mp3')).toBe('sound');
    expect(assetKind('props/stone-wall.glb')).toBe('prop');
    expect(assetKind('portraits/moltar.webp')).toBe('portrait');
  });

  it('skips what is not shipped', () => {
    expect(assetKind('characters/README.md')).toBeNull();
    expect(assetKind('characters/player/animations/.gitkeep')).toBeNull();
    expect(assetKind('sounds/README.md')).toBeNull();
    expect(assetKind('portraits/moltar.png')).toBeNull();
  });
});

describe('readModel', () => {
  it("counts a model's triangles, indexed or not, and its largest texture's longest side", async () => {
    expect(await readModel(await model(500))).toEqual({ triangles: 500, textureSide: 1024 });
  });
});

describe('the files in assets/', () => {
  it('are each within their budget, and all of them together too', async () => {
    // Over? `pnpm assets` shows what each file costs. Shrink the file (`pnpm characters`), or
    // change the budget in lib/budgets.ts on purpose.
    const facts = await readAssetFacts();

    expect(facts.map((asset) => asset.path)).toContain('sounds/enemy-shot.wav');
    // The portraits are counted, each against its budget and in the total.
    expect(facts.filter((asset) => asset.kind === 'portrait').map((asset) => asset.path)).toEqual(
      Object.keys(PORTRAITS)
        .map((id) => `portraits/${id}.webp`)
        .sort(),
    );
    expect(overBudget(facts)).toEqual([]);
  });
});
