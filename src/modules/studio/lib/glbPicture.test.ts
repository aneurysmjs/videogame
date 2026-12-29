import { describe, expect, it } from 'vitest';
import { GLB, inspectModel } from '@/modules/game/infra/assetFacts';
import { shrinkModel } from '@/modules/game/infra/assetShrink';
import { encodePng } from '@/modules/game/infra/photoBox';
import { photoTileModel } from '@/modules/game/infra/photoTile';
import { testProp } from '@/modules/game/infra/testModel';
import { raster } from '@/modules/game/lib/photoBox';
import { photoTile } from '@/modules/game/lib/photoTile';
import { glbPicture } from '@/modules/studio/lib/glbPicture';

/** A file's bytes as the page has them: a buffer of their own. */
function bufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.slice().buffer;
}

/** `bytes` with as many of `fill` after them as bring their length to a multiple of four. */
function padded(bytes: Uint8Array, fill: number): Uint8Array {
  const out = new Uint8Array(Math.ceil(bytes.length / 4) * 4).fill(fill);
  out.set(bytes);

  return out;
}

/** A .glb written by hand: its tables as they are given (JSON, or any text), and its bytes. */
function glbOf(tables: unknown, binary: Uint8Array): ArrayBuffer {
  const text = typeof tables === 'string' ? tables : JSON.stringify(tables);
  const json = padded(new TextEncoder().encode(text), 0x20);
  const bin = padded(binary, 0);
  const file = new Uint8Array(12 + 8 + json.length + 8 + bin.length);
  const data = new DataView(file.buffer);
  // "glTF", version 2, and the length of it all.
  data.setUint32(0, 0x46546c67, true);
  data.setUint32(4, 2, true);
  data.setUint32(8, file.length, true);
  // The chunk of tables: its length, "JSON", its text.
  data.setUint32(12, json.length, true);
  data.setUint32(16, 0x4e4f534a, true);
  file.set(json, 20);
  // The chunk of bytes: its length, "BIN", its bytes.
  data.setUint32(20 + json.length, bin.length, true);
  data.setUint32(24 + json.length, 0x004e4942, true);
  file.set(bin, 28 + json.length);

  return file.buffer;
}

/** Two pictures in a file's bytes: four bytes of a PNG, then three of a WebP. */
const BYTES = new Uint8Array([1, 2, 3, 4, 5, 6, 7]);
const VIEWS = [{ byteLength: 4 }, { byteOffset: 4, byteLength: 3 }];
const IMAGES = [
  { bufferView: 0, mimeType: 'image/png' },
  { bufferView: 1, mimeType: 'image/webp' },
];

/** A material coloured by the file's texture `index`. */
const colouredBy = (index: number) => ({
  pbrMetallicRoughness: { baseColorTexture: { index } },
});

describe('glbPicture', () => {
  it('gives the colour map of a surface made from a photo: its very bytes, and that they are a PNG', async () => {
    const photo = raster(12, 12, 3);
    photo.data.forEach((_, i) => {
      photo.data[i] = ((i * 37) % 101) / 100;
    });
    const tile = photoTile({
      photo,
      margin: 2,
      even: 1,
      side: 8,
      relief: { grain: 1, detail: 1 },
      strength: 10,
    });
    const file = await photoTileModel({ tile, name: 'worn-concrete', roughness: 0.9 });

    const picture = glbPicture(bufferOf(file));

    expect(picture?.type).toBe('image/png');
    expect(picture?.bytes).toEqual(await encodePng(tile.colour));
    // Its colours, not its normals.
    expect(picture?.bytes).not.toEqual(await encodePng(tile.normal));
  });

  it('finds the WebP of a shrunk model, where EXT_texture_webp names it', async () => {
    const { bytes } = await shrinkModel(await testProp());
    const document = await GLB.readBinary(bytes);
    const [material] = document.getRoot().listMaterials();

    const picture = glbPicture(bufferOf(bytes));

    expect((await inspectModel(bytes)).extensions).toContain('EXT_texture_webp');
    expect(picture?.type).toBe('image/webp');
    expect(picture?.bytes).toEqual(material.getBaseColorTexture()?.getImage());
  });

  it('takes the picture the extension names before the texture’s own', () => {
    const file = glbOf(
      {
        materials: [colouredBy(0)],
        // A PNG for a reader that knows no WebP, and the WebP.
        textures: [{ source: 0, extensions: { EXT_texture_webp: { source: 1 } } }],
        images: IMAGES,
        bufferViews: VIEWS,
      },
      BYTES,
    );

    expect(glbPicture(file)).toEqual({ type: 'image/webp', bytes: new Uint8Array([5, 6, 7]) });
  });

  it('reads the first material’s colour map, whichever texture of the file it is', () => {
    const tables = {
      textures: [{ source: 0 }, { source: 1 }],
      images: IMAGES,
      bufferViews: VIEWS,
    };

    expect(
      glbPicture(glbOf({ ...tables, materials: [colouredBy(1), colouredBy(0)] }, BYTES)),
    ).toEqual({ type: 'image/webp', bytes: new Uint8Array([5, 6, 7]) });
    expect(
      glbPicture(glbOf({ ...tables, materials: [colouredBy(0), colouredBy(1)] }, BYTES)),
    ).toEqual({ type: 'image/png', bytes: new Uint8Array([1, 2, 3, 4]) });
  });

  it('takes a picture that does not say what it is for a PNG', () => {
    const file = glbOf(
      {
        materials: [colouredBy(0)],
        textures: [{ source: 0 }],
        images: [{ bufferView: 0 }],
        bufferViews: VIEWS,
      },
      BYTES,
    );

    expect(glbPicture(file)).toEqual({ type: 'image/png', bytes: new Uint8Array([1, 2, 3, 4]) });
  });

  it('gives bytes of their own, not a window on the file', () => {
    const file = glbOf(
      { materials: [colouredBy(0)], textures: [{ source: 0 }], images: IMAGES, bufferViews: VIEWS },
      BYTES,
    );
    const picture = glbPicture(file);

    expect(picture?.bytes.buffer).not.toBe(file);
    expect(picture?.bytes.byteLength).toBe(4);
  });

  it('gives null for what is no .glb', () => {
    const text = new TextEncoder().encode('{"asset":{"version":"2.0"},"materials":[]}');
    const webp = new Uint8Array(64);
    webp.set(new TextEncoder().encode('RIFF'));

    expect(glbPicture(new ArrayBuffer(0))).toBeNull();
    expect(glbPicture(new ArrayBuffer(12))).toBeNull();
    expect(glbPicture(bufferOf(text))).toBeNull();
    expect(glbPicture(bufferOf(webp))).toBeNull();
  });

  it('gives null for a file whose first material has no colour map', async () => {
    const plain = await testProp({ textureSide: 0 });
    const tables = { textures: [{ source: 0 }], images: IMAGES, bufferViews: VIEWS };

    expect(glbPicture(bufferOf(plain))).toBeNull();
    // A second material's colour map is not the first's.
    expect(glbPicture(glbOf({ ...tables, materials: [{}, colouredBy(0)] }, BYTES))).toBeNull();
    expect(glbPicture(glbOf({ ...tables, materials: [] }, BYTES))).toBeNull();
    expect(glbPicture(glbOf(tables, BYTES))).toBeNull();
  });

  it('gives null for a picture kept outside the file, or one the file does not hold', () => {
    const tables = { materials: [colouredBy(0)], textures: [{ source: 0 }], bufferViews: VIEWS };

    expect(glbPicture(glbOf({ ...tables, images: [{ uri: 'colour.png' }] }, BYTES))).toBeNull();
    expect(glbPicture(glbOf({ ...tables, images: [] }, BYTES))).toBeNull();
    expect(
      glbPicture(glbOf({ ...tables, images: [{ bufferView: 5, mimeType: 'image/png' }] }, BYTES)),
    ).toBeNull();
  });

  it('gives null for a file whose tables are not JSON', () => {
    expect(glbPicture(glbOf('{"materials": [', BYTES))).toBeNull();
  });
});
