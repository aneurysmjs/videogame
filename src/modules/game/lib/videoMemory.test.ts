import { describe, expect, it } from 'vitest';
import {
  DEPTH_BYTES,
  type DrawnInto,
  drawnIntoBytes,
  MAP_PIXEL_BYTES,
  mapBytes,
  mapPixels,
  meshBytes,
  mipLevels,
  modelVideoBytes,
  pictureBytes,
  targetBytes,
  VERTEX_BYTES,
} from '@/modules/game/lib/videoMemory';

/** A square map `side` pixels a side. */
const square = (side: number) => ({ width: side, height: side });

describe('mipLevels', () => {
  it('counts a map’s own size and each half of it down to one pixel', () => {
    expect(mipLevels(square(2048))).toBe(12);
    expect(mipLevels(square(1024))).toBe(11);
    expect(mipLevels(square(1))).toBe(1);
  });

  it('goes by the longest side, and by the power of two under a side that is none', () => {
    expect(mipLevels({ width: 1024, height: 256 })).toBe(11);
    expect(mipLevels({ width: 4, height: 2 })).toBe(3);
    expect(mipLevels(square(5))).toBe(3);
  });

  it('gives a map of no size one level', () => {
    expect(mipLevels(square(0))).toBe(1);
  });
});

describe('mapPixels', () => {
  it('counts every level of a map’s mipmaps, about a third more than its own pixels', () => {
    // 4 × 2, then 2 × 1, then 1 × 1.
    expect(mapPixels({ width: 4, height: 2 })).toBe(8 + 2 + 1);
    expect(mapPixels(square(2048))).toBe(5_592_405);
    expect(mapPixels(square(2048)) / (2048 * 2048)).toBeCloseTo(4 / 3, 6);
  });

  it('counts its own pixels alone when told it has no mipmaps', () => {
    expect(mapPixels({ width: 4, height: 2 }, false)).toBe(8);
    expect(mapPixels(square(2048), false)).toBe(2048 * 2048);
  });

  it('counts none for a map with no side yet', () => {
    expect(mapPixels({ width: 0, height: 0 })).toBe(0);
    expect(mapPixels({ width: 0, height: 64 }, false)).toBe(0);
  });
});

describe('mapBytes', () => {
  it('is four bytes a pixel, mipmaps included: 22.4 MB at 2,048 px, 5.6 MB at 1,024 px', () => {
    expect(MAP_PIXEL_BYTES).toBe(4);
    expect(mapBytes(square(2048))).toBe(22_369_620);
    expect(mapBytes(square(1024))).toBe(5_592_404);
  });
});

describe('meshBytes', () => {
  it('counts each vertex and each triangle’s three corners, two bytes a corner', () => {
    expect(meshBytes({ vertices: 100, triangles: 50 })).toBe(100 * VERTEX_BYTES + 50 * 3 * 2);
    expect(meshBytes({ vertices: 0, triangles: 0 })).toBe(0);
  });

  it('counts a corner at four bytes past 65,535 vertices, and at two up to them', () => {
    const triangles = 1000;

    expect(meshBytes({ vertices: 65_535, triangles })).toBe(
      65_535 * VERTEX_BYTES + triangles * 3 * 2,
    );
    expect(meshBytes({ vertices: 65_536, triangles })).toBe(
      65_536 * VERTEX_BYTES + triangles * 3 * 4,
    );
  });
});

describe('modelVideoBytes', () => {
  it('adds every map of the file, each a square of its longest side, and its mesh', () => {
    const mesh = { vertices: 4100, triangles: 8000 };

    expect(modelVideoBytes({ textureSides: [2048, 1024, 1024], ...mesh })).toBe(
      mapBytes(square(2048)) + 2 * mapBytes(square(1024)) + meshBytes(mesh),
    );
  });

  it('is the mesh alone for a model with no map', () => {
    const mesh = { vertices: 24, triangles: 12 };

    expect(modelVideoBytes({ textureSides: [], ...mesh })).toBe(meshBytes(mesh));
  });
});

describe('targetBytes', () => {
  it('is every pixel at its bytes, with no mipmaps', () => {
    expect(targetBytes({ width: 1920, height: 1080, pixelBytes: 8 })).toBe(1920 * 1080 * 8);
  });

  it('counts every sample of a pixel where it is multisampled, and one where it is not', () => {
    const target = { width: 1920, height: 1080, pixelBytes: 8 };

    expect(targetBytes({ ...target, samples: 4 })).toBe(1920 * 1080 * 8 * 4);
    expect(targetBytes({ ...target, samples: 0 })).toBe(1920 * 1080 * 8);
  });
});

describe('pictureBytes', () => {
  it('is a picture’s pixels at its own bytes a pixel, with no mipmaps where it has none', () => {
    // A skeleton's bones: floats, four to a pixel.
    expect(pictureBytes({ width: 12, height: 12, pixel: 16, mipmaps: false })).toBe(12 * 12 * 16);
  });

  it('counts its mipmaps where it has them, as a model’s map is counted', () => {
    expect(pictureBytes({ ...square(2048), pixel: 4, mipmaps: true })).toBe(mapBytes(square(2048)));
  });

  it('counts each face of a cube', () => {
    const face = { ...square(256), pixel: 8, mipmaps: true };

    expect(pictureBytes({ ...face, faces: 6 })).toBe(6 * pictureBytes(face));
    expect(pictureBytes({ ...face, faces: 6 })).toBe(6 * mapPixels(square(256)) * 8);
  });
});

describe('drawnIntoBytes', () => {
  /** The sun's shadow map on the high tier: a colour and a depth, neither sampled. */
  const SHADOW_MAP: DrawnInto = {
    ...square(3072),
    pixel: 4,
    colours: 1,
    samples: 0,
    depth: true,
    depthPicture: false,
    mipmaps: false,
  };

  /** A full HD square of half floats. */
  const SQUARE: DrawnInto = { ...SHADOW_MAP, width: 1920, height: 1080, pixel: 8 };
  const AREA = 1920 * 1080;

  it('counts a target’s colours and its depth: 75 MB for a shadow map 3,072 px a side', () => {
    expect(DEPTH_BYTES).toBe(4);
    expect(drawnIntoBytes(SHADOW_MAP)).toBe(2 * 3072 * 3072 * 4);
    expect(drawnIntoBytes(SHADOW_MAP)).toBe(75_497_472);
  });

  it('counts the colours alone for a target with no depth, each picture of them', () => {
    expect(drawnIntoBytes({ ...SQUARE, depth: false })).toBe(AREA * 8);
    expect(drawnIntoBytes({ ...SQUARE, depth: false, colours: 2 })).toBe(2 * AREA * 8);
  });

  it('counts a multisampled target resolved, and once more a sample, its depth a sample each', () => {
    expect(drawnIntoBytes({ ...SQUARE, samples: 4 })).toBe(
      // Its colours resolved, its colours four times over, and four depths a pixel.
      AREA * 8 + AREA * 8 * 4 + AREA * DEPTH_BYTES * 4,
    );
  });

  it('counts a depth read as a picture once more where the target is sampled, and not where it is not', () => {
    const sampled = { ...SQUARE, samples: 4 };

    expect(drawnIntoBytes({ ...sampled, depthPicture: true })).toBe(
      drawnIntoBytes(sampled) + AREA * DEPTH_BYTES,
    );
    expect(drawnIntoBytes({ ...sampled, depthPicture: true })).toBe(124_416_000);
    // Unsampled, the picture read is the depth itself.
    expect(drawnIntoBytes({ ...SQUARE, depthPicture: true })).toBe(drawnIntoBytes(SQUARE));
  });

  it('counts the smaller copies of its colours where it has them, never of its depth', () => {
    const small = { ...SHADOW_MAP, ...square(4), depth: false };

    expect(drawnIntoBytes({ ...small, mipmaps: true })).toBe((16 + 4 + 1) * 4);
    expect(drawnIntoBytes({ ...small, depth: true, mipmaps: true })).toBe(
      (16 + 4 + 1) * 4 + 16 * 4,
    );
  });
});
