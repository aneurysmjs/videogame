import { describe, expect, it } from 'vitest';
import { meanOf, type Raster, raster } from '@/modules/game/lib/photoBox';
import {
  evenLight,
  meetEdges,
  middleSquare,
  photoTile,
  resampleTile,
  tileNormals,
  unwrapped,
  wrapped,
} from '@/modules/game/lib/photoTile';

/** What a pixel of a test picture is: from its row, its column and its channel. */
type PixelOf = (row: number, column: number, channel: number) => number;

interface PictureParams {
  width: number;
  height: number;
  channels?: number;
  of: PixelOf;
}

/** A picture whose every pixel is what `of` says. */
function picture({ width, height, channels = 1, of }: PictureParams): Raster {
  const out = raster(width, height, channels);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      for (let c = 0; c < channels; c += 1) {
        out.data[(row * width + column) * channels + c] = of(row, column, c);
      }
    }
  }

  return out;
}

/** A pixel unlike its neighbours, from 0 to 1: no two rows or columns of a picture alike. */
const speckled: PixelOf = (row, column, channel) =>
  ((row * 37 + column * 101 + channel * 53 + row * column * 7) % 97) / 96;

/** Where a pixel is in a picture: its row, then its column. */
type Place = readonly [row: number, column: number];

/** The value of one pixel. */
function at(source: Raster, [row, column]: Place, channel = 0): number {
  return source.data[(row * source.width + column) * source.channels + channel];
}

/** `source` with every column moved `by` to the right, those past the edge back on the left. */
function shifted(source: Raster, by: number): Raster {
  const { width, height, channels } = source;

  return picture({
    width,
    height,
    channels,
    of: (row, column, c) => at(source, [row, (column - by + width) % width], c),
  });
}

/** The smallest and the largest value of a picture. */
function spread({ data }: Raster): number {
  return Math.max(...data) - Math.min(...data);
}

/** As good as nothing between two values worked out two ways. */
const NOTHING = 1e-9;

/**
 * How far two pictures are from one another: the largest difference between a value of one and
 * the same value of the other, and no number at all where they are not of one size.
 */
function apart(actual: Raster, expected: Raster): number {
  const alike =
    actual.width === expected.width &&
    actual.height === expected.height &&
    actual.channels === expected.channels;

  return alike
    ? expected.data.reduce(
        (most, value, index) => Math.max(most, Math.abs(actual.data[index] - value)),
        0,
      )
    : Number.NaN;
}

describe('wrapped and unwrapped', () => {
  const source = picture({ width: 4, height: 3, channels: 2, of: speckled });

  it('adds a border of the picture’s own pixels, those past an edge the first of the other side', () => {
    const out = wrapped(source, 2);

    expect(out).toMatchObject({ width: 8, height: 7, channels: 2 });
    for (const channel of [0, 1]) {
      // Its middle is the picture.
      expect(at(out, [2, 2], channel)).toBe(at(source, [0, 0], channel));
      expect(at(out, [4, 5], channel)).toBe(at(source, [2, 3], channel));
      // Left of its first column is its last, above its first row its last.
      expect(at(out, [2, 1], channel)).toBe(at(source, [0, 3], channel));
      expect(at(out, [1, 2], channel)).toBe(at(source, [2, 0], channel));
      // Right of its last column is its first, below its last row its first.
      expect(at(out, [2, 6], channel)).toBe(at(source, [0, 0], channel));
      expect(at(out, [5, 2], channel)).toBe(at(source, [0, 0], channel));
      // The corner is the corner across.
      expect(at(out, [0, 0], channel)).toBe(at(source, [1, 2], channel));
    }
  });

  it('are each the other undone', () => {
    for (const margin of [0, 1, 2, 3]) {
      expect(unwrapped(wrapped(source, margin), margin)).toEqual(source);
    }
  });

  it('take a border off a picture: what is left is its middle', () => {
    const out = unwrapped(source, 1);

    expect(out).toMatchObject({ width: 2, height: 1, channels: 2 });
    expect([...out.data]).toEqual([
      at(source, [1, 1], 0),
      at(source, [1, 1], 1),
      at(source, [1, 2], 0),
      at(source, [1, 2], 1),
    ]);
  });
});

describe('middleSquare', () => {
  it('takes the largest square in the middle of a wide picture, and of a tall one', () => {
    const wide = picture({ width: 8, height: 4, channels: 3, of: speckled });
    const tall = picture({ width: 4, height: 9, channels: 3, of: speckled });

    const fromWide = middleSquare(wide);
    const fromTall = middleSquare(tall);

    expect(fromWide).toMatchObject({ width: 4, height: 4, channels: 3 });
    expect(fromTall).toMatchObject({ width: 4, height: 4, channels: 3 });
    for (const channel of [0, 1, 2]) {
      // Two columns off each side of the wide one.
      expect(at(fromWide, [0, 0], channel)).toBe(at(wide, [0, 2], channel));
      expect(at(fromWide, [3, 3], channel)).toBe(at(wide, [3, 5], channel));
      // Two rows off the top of the tall one, three off its bottom.
      expect(at(fromTall, [0, 0], channel)).toBe(at(tall, [2, 0], channel));
      expect(at(fromTall, [3, 3], channel)).toBe(at(tall, [5, 3], channel));
    }
  });

  it('gives a square picture back as it is', () => {
    const square = picture({ width: 5, height: 5, channels: 3, of: speckled });

    expect(middleSquare(square)).toEqual(square);
  });
});

describe('meetEdges', () => {
  const MARGIN = 8;
  const source = picture({ width: 40, height: 32, channels: 3, of: speckled });
  const met = meetEdges(source, MARGIN);
  /** How far a blended pixel may be from the one it is nearly all of: values run from 0 to 1. */
  const NEARLY = 0.5 / MARGIN;

  it('gives a picture narrower and lower by the margin', () => {
    expect(met).toMatchObject({ width: 32, height: 24, channels: 3 });
  });

  it('leaves what is past the margin as the photo had it', () => {
    for (let row = MARGIN; row < met.height; row += 1) {
      for (let column = MARGIN; column < met.width; column += 1) {
        for (const channel of [0, 1, 2]) {
          expect(at(met, [row, column], channel)).toBe(at(source, [row, column], channel));
        }
      }
    }
  });

  it('goes on at its left edge with the pixels that came after its right edge in the photo', () => {
    for (let row = MARGIN; row < met.height; row += 1) {
      for (const channel of [0, 1, 2]) {
        // Its last column is the photo's column 31: the one that came next is 32.
        const next = at(source, [row, met.width], channel);

        expect(Math.abs(at(met, [row, 0], channel) - next)).toBeLessThanOrEqual(NEARLY);
        // By the end of the margin it is the photo's own again.
        expect(
          Math.abs(at(met, [row, MARGIN - 1], channel) - at(source, [row, MARGIN - 1], channel)),
        ).toBeLessThanOrEqual(NEARLY);
      }
    }
  });

  it('goes on at its top edge with the rows that came after its bottom edge', () => {
    for (let column = MARGIN; column < met.width; column += 1) {
      for (const channel of [0, 1, 2]) {
        const next = at(source, [met.height, column], channel);

        expect(Math.abs(at(met, [0, column], channel) - next)).toBeLessThanOrEqual(NEARLY);
        expect(
          Math.abs(
            at(met, [MARGIN - 1, column], channel) - at(source, [MARGIN - 1, column], channel),
          ),
        ).toBeLessThanOrEqual(NEARLY);
      }
    }
  });

  it('fades from what came after to its own across the margin, never past either', () => {
    // Dark on the left, light on the right: the seam would be the whole step.
    const ramp = picture({ width: 40, height: 32, of: (_, column) => column / 39 });
    const smooth = meetEdges(ramp, MARGIN);

    for (let column = 0; column < MARGIN; column += 1) {
      const own = at(ramp, [12, column]);
      const after = at(ramp, [12, column + smooth.width]);
      const blended = at(smooth, [12, column]);

      expect(blended).toBeGreaterThan(own);
      expect(blended).toBeLessThan(after);
    }
    // Where it wraps round it steps no more than a pixel of the photo did, and a little.
    const seam = Math.abs(at(smooth, [12, smooth.width - 1]) - at(smooth, [12, 0]));
    expect(seam).toBeLessThanOrEqual(1 / 39 + NEARLY);
    expect(Math.abs(at(ramp, [12, 39]) - at(ramp, [12, 0]))).toBe(1);
  });

  it('draws nothing the photo did not hold: a flat picture stays flat', () => {
    const flat = picture({ width: 20, height: 20, channels: 3, of: (_r, _c, c) => 0.2 + c / 10 });

    expect(
      apart(
        meetEdges(flat, 6),
        picture({ width: 14, height: 14, channels: 3, of: (_r, _c, c) => 0.2 + c / 10 }),
      ),
    ).toBeLessThan(NOTHING);
  });
});

describe('evenLight', () => {
  const SIDE = 48;
  /** One side lit more than the other, as one slow wave a repeat: a channel dimmer than the last. */
  const lit: PixelOf = (_, column, channel) =>
    0.5 - channel / 10 + 0.3 * Math.cos((2 * Math.PI * column) / SIDE);
  /** A grain one pixel wide. */
  const grain: PixelOf = (row, column) => ((row + column) % 2 === 0 ? 0.1 : -0.1);

  it('keeps the mean of each channel', () => {
    const source = picture({
      width: SIDE,
      height: SIDE,
      channels: 3,
      of: (row, column, c) =>
        lit(row, column, c) + grain(row, column, c) * speckled(row, column, c),
    });
    const means = meanOf(source);

    for (const [channel, mean] of meanOf(evenLight(source, 4)).entries()) {
      expect(mean).toBeCloseTo(means[channel], 9);
    }
  });

  it('flattens light broader than its radius: one side no brighter than the other', () => {
    const source = picture({ width: SIDE, height: SIDE, channels: 3, of: lit });
    const even = evenLight(source, 4);

    expect(even).toMatchObject({ width: SIDE, height: SIDE, channels: 3 });
    expect(spread(source)).toBeGreaterThan(0.75);
    // Each channel is left near its own mean: a quarter of the wave at most.
    for (const channel of [0, 1, 2]) {
      const mean = 0.5 - channel / 10;
      for (let column = 0; column < SIDE; column += 1) {
        expect(Math.abs(at(even, [20, column], channel) - mean)).toBeLessThan(0.3 / 4);
      }
    }
  });

  it('keeps what is finer than its radius: the picture’s grain', () => {
    const source = picture({
      width: SIDE,
      height: SIDE,
      of: (row, column) => 0.5 + grain(row, column, 0),
    });

    expect(apart(evenLight(source, 4), source)).toBeLessThan(1e-3);
  });

  it('still repeats: a picture moved round is evened the same, moved round', () => {
    const source = picture({
      width: SIDE,
      height: SIDE,
      of: (row, column) => lit(row, column, 0) + grain(row, column, 0) * speckled(row, column, 0),
    });

    expect(
      apart(evenLight(shifted(source, 11), 4), shifted(evenLight(source, 4), 11)),
    ).toBeLessThan(NOTHING);
  });
});

describe('resampleTile', () => {
  it('keeps a flat colour flat, made larger or smaller', () => {
    const flat = picture({ width: 12, height: 12, channels: 3, of: (_r, _c, c) => 0.3 + c / 5 });

    for (const side of [4, 12, 18, 32]) {
      expect(
        apart(
          resampleTile(flat, side),
          picture({ width: side, height: side, channels: 3, of: (_r, _c, c) => 0.3 + c / 5 }),
        ),
      ).toBeLessThan(NOTHING);
    }
  });

  it('gives a picture already of that size back as it is', () => {
    const source = picture({ width: 8, height: 8, channels: 3, of: speckled });

    expect(apart(resampleTile(source, 8), source)).toBeLessThan(NOTHING);
  });

  it('halved, makes each pixel the mean of the four it covers, so the mean is kept', () => {
    const source = picture({ width: 8, height: 8, channels: 3, of: speckled });
    const half = resampleTile(source, 4);

    expect(half).toMatchObject({ width: 4, height: 4, channels: 3 });
    for (let row = 0; row < 4; row += 1) {
      for (let column = 0; column < 4; column += 1) {
        for (const channel of [0, 1, 2]) {
          const four =
            at(source, [2 * row, 2 * column], channel) +
            at(source, [2 * row, 2 * column + 1], channel) +
            at(source, [2 * row + 1, 2 * column], channel) +
            at(source, [2 * row + 1, 2 * column + 1], channel);

          expect(at(half, [row, column], channel)).toBeCloseTo(four / 4, 9);
        }
      }
    }
    for (const [channel, mean] of meanOf(half).entries()) {
      expect(mean).toBeCloseTo(meanOf(source)[channel], 9);
    }
  });

  it('keeps the mean made twice as large', () => {
    const source = picture({ width: 6, height: 6, channels: 3, of: speckled });
    const large = resampleTile(source, 12);

    expect(large).toMatchObject({ width: 12, height: 12, channels: 3 });
    for (const [channel, mean] of meanOf(large).entries()) {
      expect(mean).toBeCloseTo(meanOf(source)[channel], 9);
    }
  });

  it('makes a square of a picture that is not one, each way at its own scale', () => {
    const wide = picture({ width: 16, height: 8, of: speckled });
    const out = resampleTile(wide, 8);

    expect(out).toMatchObject({ width: 8, height: 8, channels: 1 });
    for (let row = 0; row < 8; row += 1) {
      for (let column = 0; column < 8; column += 1) {
        // The two columns it covers, of the picture's own row.
        const two = at(wide, [row, 2 * column]) + at(wide, [row, 2 * column + 1]);

        expect(at(out, [row, column])).toBeCloseTo(two / 2, 9);
      }
    }
  });

  it('reads past an edge as the next repeat: made larger, its left edge takes from its right', () => {
    // Dark but for its last column.
    const source = picture({ width: 4, height: 4, of: (_, column) => (column === 3 ? 1 : 0) });
    const large = resampleTile(source, 8);

    for (let row = 0; row < 8; row += 1) {
      // A quarter of a pixel left of the first column's middle: a quarter of the last column.
      expect(at(large, [row, 0])).toBeCloseTo(0.25, 9);
      expect(at(large, [row, 1])).toBeCloseTo(0, 9);
      expect(at(large, [row, 7])).toBeCloseTo(0.75, 9);
    }
  });

  it('still repeats: a picture moved round two columns is halved the same, moved round one', () => {
    const source = picture({ width: 16, height: 16, channels: 3, of: speckled });

    expect(
      apart(resampleTile(shifted(source, 2), 8), shifted(resampleTile(source, 8), 1)),
    ).toBeLessThan(NOTHING);
  });

  it('keeps a picture of rows each one colour so, whatever its new size', () => {
    const rows = picture({ width: 12, height: 12, of: (row) => speckled(row, 0, 0) });

    for (const side of [5, 8, 24]) {
      const out = resampleTile(rows, side);
      for (let row = 0; row < side; row += 1) {
        for (let column = 1; column < side; column += 1) {
          expect(at(out, [row, column])).toBeCloseTo(at(out, [row, 0]), 9);
        }
      }
    }
  });
});

describe('tileNormals', () => {
  const RELIEF = { relief: { grain: 1, detail: 2 }, strength: 10 };

  it('gives a flat picture normals that point straight out, in a map of its size', () => {
    const flat = picture({ width: 16, height: 12, channels: 3, of: () => 0.4 });
    const normals = tileNormals(flat, RELIEF);

    expect(normals).toMatchObject({ width: 16, height: 12, channels: 3 });
    for (let pixel = 0; pixel < 16 * 12; pixel += 1) {
      // (128, 128, 255) of 255, as a normal map is stored.
      expect(normals.data[pixel * 3]).toBeCloseTo(0.5, 9);
      expect(normals.data[pixel * 3 + 1]).toBeCloseTo(0.5, 9);
      expect(normals.data[pixel * 3 + 2]).toBeCloseTo(1, 9);
    }
  });

  it('leans the normals of a picture with shading in it, each still one long', () => {
    const colour = picture({ width: 16, height: 16, channels: 3, of: speckled });
    const normals = tileNormals(colour, RELIEF);
    const leaning: number[] = [];

    for (let pixel = 0; pixel < 16 * 16; pixel += 1) {
      const [x, y, z] = [0, 1, 2].map((c) => normals.data[pixel * 3 + c] * 2 - 1);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 9);
      expect(z).toBeGreaterThan(0);
      leaning.push(Math.hypot(x, y));
    }
    expect(Math.max(...leaning)).toBeGreaterThan(0.1);
  });

  it('repeats as the picture does: moved round, it gives the same normals moved round', () => {
    const colour = picture({ width: 16, height: 16, channels: 3, of: speckled });

    expect(
      apart(tileNormals(shifted(colour, 5), RELIEF), shifted(tileNormals(colour, RELIEF), 5)),
    ).toBeLessThan(NOTHING);
  });
});

describe('photoTile', () => {
  const PARAMS = { margin: 4, even: 2, side: 8, relief: { grain: 1, detail: 2 }, strength: 10 };
  const photo = picture({ width: 40, height: 24, channels: 3, of: speckled });

  it('makes a colour map and a normal map of the side asked for, from a photo of any shape', () => {
    const tile = photoTile({ ...PARAMS, photo });

    expect(tile.colour).toMatchObject({ width: 8, height: 8, channels: 3 });
    expect(tile.normal).toMatchObject({ width: 8, height: 8, channels: 3 });
    expect(tile.colour.data.every((value) => Number.isFinite(value))).toBe(true);
    expect(apart(tile.normal, tileNormals(tile.colour, PARAMS))).toBeLessThan(NOTHING);
  });

  it('leaves a picture that already repeats as it is: no margin, no evening, its own size', () => {
    const square = picture({ width: 8, height: 8, channels: 3, of: speckled });

    expect(
      apart(photoTile({ ...PARAMS, photo: square, margin: 0, even: 0 }).colour, square),
    ).toBeLessThan(NOTHING);
  });

  it('is made of the photo’s middle square, its edges met and its light evened', () => {
    const tile = photoTile({ ...PARAMS, photo });
    const byHand = resampleTile(evenLight(meetEdges(middleSquare(photo), 4), 2), 8);

    expect(apart(tile.colour, byHand)).toBeLessThan(NOTHING);
  });

  it('straightens a face seen at an angle first, when told where its corners are', () => {
    const tile = photoTile({
      ...PARAMS,
      photo,
      corners: {
        topLeft: { x: 4, y: 3 },
        topRight: { x: 36, y: 2 },
        bottomRight: { x: 35, y: 21 },
        bottomLeft: { x: 5, y: 22 },
      },
      face: { height: 16, aspect: 2, inset: 1 },
    });

    expect(tile.colour).toMatchObject({ width: 8, height: 8, channels: 3 });
    expect(tile.normal).toMatchObject({ width: 8, height: 8, channels: 3 });
  });
});
