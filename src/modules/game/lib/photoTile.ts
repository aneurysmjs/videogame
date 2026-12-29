/**
 * A surface made of a photo (`lib/surface.ts`): the picture of a patch of ground or wall, seen
 * straight on (or straightened, `straighten`), made into a square that repeats without a seam.
 * Its edges are made to meet with the picture's own pixels (`meetEdges`), its light evened out
 * so no corner is brighter than another (`evenLight`), it is brought to the texture's size
 * (`resampleTile`), and it is given a normal map worked out from its fine shading, which
 * repeats as it does (`tileNormals`). `photoTile` does it all.
 *
 * Every step wraps: a pixel past the right edge is the first on the left. That is what makes
 * the result tile, and it is why the photo box's own steps, which hold their edges, are run
 * here on a picture with a wrapped border round it (`wrapped`).
 *
 * Pure arithmetic on pixels: `infra/photoTile.ts` writes the .glb, and
 * `scripts/make-surface.mts` makes a surface with it. Imports only `lib/photoBox.ts`, by its
 * relative path, so a Node script can import it as it is.
 */

import {
  blur,
  type FaceCorners,
  meanOf,
  normalMap,
  type Raster,
  raster,
  type ReliefParams,
  reliefOf,
  shadeOf,
  straighten,
} from './photoBox.ts';

/** `value` wrapped into `0` to `count - 1`: the pixel past the last is the first. */
function wrap(value: number, count: number): number {
  return ((value % count) + count) % count;
}

/** A raster with `margin` pixels of itself, wrapped, added on every side. */
export function wrapped(source: Raster, margin: number): Raster {
  const { width, height, channels } = source;
  const out = raster(width + 2 * margin, height + 2 * margin, channels);
  for (let row = 0; row < out.height; row += 1) {
    const from = wrap(row - margin, height);
    for (let column = 0; column < out.width; column += 1) {
      const a = (from * width + wrap(column - margin, width)) * channels;
      const b = (row * out.width + column) * channels;
      for (let c = 0; c < channels; c += 1) {
        out.data[b + c] = source.data[a + c];
      }
    }
  }

  return out;
}

/** A raster with `margin` pixels taken off every side: what `wrapped` added. */
export function unwrapped(source: Raster, margin: number): Raster {
  const { width, channels } = source;
  const out = raster(width - 2 * margin, source.height - 2 * margin, channels);
  for (let row = 0; row < out.height; row += 1) {
    const a = ((row + margin) * width + margin) * channels;
    out.data.set(source.data.subarray(a, a + out.width * channels), row * out.width * channels);
  }

  return out;
}

/** The largest square in the middle of a raster: what a surface is made of, whatever the photo's shape. */
export function middleSquare(source: Raster): Raster {
  const { width, height, channels } = source;
  const side = Math.min(width, height);
  const left = Math.floor((width - side) / 2);
  const top = Math.floor((height - side) / 2);
  const out = raster(side, side, channels);
  for (let row = 0; row < side; row += 1) {
    const a = ((row + top) * width + left) * channels;
    out.data.set(source.data.subarray(a, a + side * channels), row * side * channels);
  }

  return out;
}

/**
 * The picture with its edges made to meet, so it repeats without a seam: `margin` pixels
 * narrower and lower. Its last `margin` columns are laid over its first, fading from one to the
 * other, and its last rows over its first the same way: where the square ends on the right it
 * goes on, on the left, with the very pixels that came next in the photo. Nothing is drawn that
 * the photo did not hold; within the margin two parts of it show through each other.
 */
export function meetEdges(source: Raster, margin: number): Raster {
  const { width, height, channels } = source;
  const across = raster(width - margin, height, channels);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < across.width; column += 1) {
      // 0 at the left edge (all of what came after the right edge), 1 once past the margin.
      const own = column < margin ? (column + 0.5) / margin : 1;
      const a = (row * width + column) * channels;
      const b = (row * width + column + across.width) * channels;
      const target = (row * across.width + column) * channels;
      for (let c = 0; c < channels; c += 1) {
        const after = column < margin ? source.data[b + c] : 0;
        across.data[target + c] = source.data[a + c] * own + after * (1 - own);
      }
    }
  }

  const out = raster(across.width, height - margin, channels);
  for (let row = 0; row < out.height; row += 1) {
    const own = row < margin ? (row + 0.5) / margin : 1;
    for (let column = 0; column < out.width; column += 1) {
      const a = (row * across.width + column) * channels;
      const b = ((row + out.height) * across.width + column) * channels;
      const target = (row * out.width + column) * channels;
      for (let c = 0; c < channels; c += 1) {
        const after = row < margin ? across.data[b + c] : 0;
        out.data[target + c] = across.data[a + c] * own + after * (1 - own);
      }
    }
  }

  return out;
}

/** One channel of a raster, as a raster of its own. */
function channelOf(source: Raster, channel: number): Raster {
  const out = raster(source.width, source.height, 1);
  for (let i = 0; i < out.data.length; i += 1) {
    out.data[i] = source.data[i * source.channels + channel];
  }

  return out;
}

/**
 * A picture that repeats, with its light evened out: what is broader than `radius` pixels (one
 * side lit more than the other, a large stain) is taken out of each channel and its mean put
 * back, so a repeat is not told from the next by a bright corner. The blur wraps, so the result
 * still repeats.
 */
export function evenLight(source: Raster, radius: number): Raster {
  const { width, height, channels } = source;
  const out = raster(width, height, channels);
  const means = meanOf(source);
  // The blur holds its edges: run on the picture with a wrapped border, it wraps.
  const margin = Math.min(3 * radius, width, height);
  for (let c = 0; c < channels; c += 1) {
    const broad = unwrapped(blur(wrapped(channelOf(source, c), margin), radius), margin);
    for (let i = 0; i < broad.data.length; i += 1) {
      out.data[i * channels + c] = source.data[i * channels + c] - broad.data[i] + means[c];
    }
  }

  return out;
}

/**
 * A picture that repeats, brought to `side` pixels a side: each pixel the mean of what it covers
 * of the source (a box as wide as the pixel, never narrower than one source pixel), read
 * between its pixels and past its edges as the next repeat. So it still repeats.
 */
export function resampleTile(source: Raster, side: number): Raster {
  const { width, height, channels } = source;
  const out = raster(side, side, channels);
  const stepX = width / side;
  const stepY = height / side;
  // Samples a pixel each way: enough to see every source pixel under it.
  const tapsX = Math.max(1, Math.ceil(stepX));
  const tapsY = Math.max(1, Math.ceil(stepY));
  const sample = (x: number, y: number, c: number): number => {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const at = (row: number, column: number) =>
      source.data[(wrap(row, height) * width + wrap(column, width)) * channels + c];

    return (
      (at(y0, x0) * (1 - fx) + at(y0, x0 + 1) * fx) * (1 - fy) +
      (at(y0 + 1, x0) * (1 - fx) + at(y0 + 1, x0 + 1) * fx) * fy
    );
  };

  for (let row = 0; row < side; row += 1) {
    for (let column = 0; column < side; column += 1) {
      const target = (row * side + column) * channels;
      for (let c = 0; c < channels; c += 1) {
        let sum = 0;
        for (let j = 0; j < tapsY; j += 1) {
          for (let i = 0; i < tapsX; i += 1) {
            // Pixel centres are at +0.5.
            const x = (column + (i + 0.5) / tapsX) * stepX - 0.5;
            const y = (row + (j + 0.5) / tapsY) * stepY - 0.5;
            sum += sample(x, y, c);
          }
        }
        out.data[target + c] = sum / (tapsX * tapsY);
      }
    }
  }

  return out;
}

export interface TileNormalsParams {
  /** Which of the picture's shading is taken as height (`reliefOf`). */
  relief: ReliefParams;
  /** How steep the normal map makes it (`normalMap`). */
  strength: number;
}

/**
 * A normal map for a picture that repeats, worked out from its shading as a photo box's is
 * (`reliefOf`, `normalMap`), and repeating as the picture does: worked out on the picture with a
 * wrapped border round it, which is then taken off.
 */
export function tileNormals(colour: Raster, { relief, strength }: TileNormalsParams): Raster {
  const margin = Math.min(3 * relief.detail + 2, colour.width, colour.height);
  const shade = shadeOf(wrapped(colour, margin));

  return unwrapped(normalMap(reliefOf(shade, relief), strength), margin);
}

export interface PhotoTileParams extends TileNormalsParams {
  /** The photo, as read (`readRaster`). */
  photo: Raster;
  /**
   * Where a flat face is in the photo, when it is seen at an angle: it is straightened first
   * (`face`). Left out: the whole photo, taken as seen straight on. Either way the surface is
   * made of the largest square in its middle.
   */
  corners?: FaceCorners;
  /** The face as straightened, when `corners` are given. */
  face?: StraightenedFace;
  /**
   * Pixels of the patch given to making its edges meet (`meetEdges`), of its size before it is
   * brought to `side`. 0 for a picture that already repeats: it is left as it is.
   */
  margin: number;
  /** Pixels past which its light is evened out (`evenLight`), of the same size; 0: left as it is. */
  even: number;
  /** The texture's side, in pixels. */
  side: number;
}

/** How a face seen at an angle is straightened. */
export interface StraightenedFace {
  /** Pixels high it is made: about what it covers in the photo. */
  height: number;
  /** How wide it is for its height, as it really is: 2 for a slab twice as long as high. */
  aspect: number;
  /** Pixels left off each of its sides, so none of what is round it shows. */
  inset: number;
}

/** A surface's maps, from a photo: its colour and its normals, each a square that repeats. */
export interface PhotoTile {
  colour: Raster;
  normal: Raster;
}

/** The whole of it: the face straightened, its middle square taken, its edges met, its light evened, sized, its normals. */
export function photoTile({
  photo,
  corners,
  face = { height: photo.height, aspect: photo.width / photo.height, inset: 0 },
  margin,
  even,
  side,
  relief,
  strength,
}: PhotoTileParams): PhotoTile {
  const flat = corners
    ? straighten({
        photo,
        corners,
        width: Math.round(face.height * face.aspect),
        height: face.height,
        inset: face.inset,
      })
    : photo;
  const patch = middleSquare(flat);
  const met = margin > 0 ? meetEdges(patch, margin) : patch;
  const lit = even > 0 ? evenLight(met, even) : met;
  const colour = resampleTile(lit, side);

  return { colour, normal: tileNormals(colour, { relief, strength }) };
}
