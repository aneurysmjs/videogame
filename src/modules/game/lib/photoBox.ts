/**
 * A prop made of a box that wears a photo: the face of something photographed at an angle (a
 * slab, a crate) is straightened (`straighten`), laid out on one texture with the box's top and
 * ends (`layOutFaces`, `compose`), and given a normal map worked out from its fine shading
 * (`reliefOf`, `normalMap`); `boxMesh` is the box whose faces land on it. `photoBox` does it all.
 *
 * Pure arithmetic on pixels: `infra/photoBox.ts` reads the photo and writes the .glb, and
 * `scripts/make-wall.mts` makes the yard's wall with it. Imports nothing, so a Node script can
 * import it as it is.
 */

/** Pixels as numbers from 0 to 1, row after row from the top, `channels` numbers a pixel. */
export interface Raster {
  width: number;
  height: number;
  channels: number;
  data: Float64Array;
}

/** A place in a photo, in pixels from its top-left corner. */
export interface Pixel {
  x: number;
  y: number;
}

/** Where a face is in a photo: its four corners. */
export interface FaceCorners {
  topLeft: Pixel;
  topRight: Pixel;
  bottomRight: Pixel;
  bottomLeft: Pixel;
}

/**
 * A projective map from the unit square ((0, 0) its top left, (1, 1) its bottom right) onto a
 * photo: a 3×3 matrix, row after row.
 */
export type Homography = readonly number[];

/** A box's sizes, in metres: along x, up y, and across z. */
export interface BoxSize {
  length: number;
  height: number;
  thickness: number;
}

/** The faces that take pixels; the bottom stands on the floor and takes none. */
export type BoxFace = 'front' | 'top' | 'leftEnd' | 'rightEnd';

/** The order the faces are laid out in, down the texture. */
export const BOX_FACES: readonly BoxFace[] = ['front', 'top', 'leftEnd', 'rightEnd'];

/** Each face's pixels. */
export type FacePixels = Record<BoxFace, Raster>;

/** Where a face's pixels are on the texture: from its left edge, `row` down. */
export interface Island {
  row: number;
  width: number;
  height: number;
}

export type Islands = Record<BoxFace, Island>;

/** A mesh as glTF takes it: three numbers a point and a normal, two a texture coordinate. */
export interface BoxMesh {
  positions: Float32Array<ArrayBuffer>;
  normals: Float32Array<ArrayBuffer>;
  uvs: Float32Array<ArrayBuffer>;
  indices: Uint16Array<ArrayBuffer>;
}

/** A black raster. */
export function raster(width: number, height: number, channels: number): Raster {
  return { width, height, channels, data: new Float64Array(width * height * channels) };
}

/** Each channel's mean over a raster. */
export function meanOf({ width, height, channels, data }: Raster): number[] {
  const sums = Array.from({ length: channels }, () => 0);
  for (let i = 0; i < data.length; i += 1) {
    sums[i % channels] += data[i];
  }
  return sums.map((sum) => sum / (width * height));
}

/** Solves `a x = b` for a square `a` (rows of numbers), by elimination with pivoting. */
function solve(a: readonly (readonly number[])[], b: readonly number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let column = 0; column < n; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < n; row += 1) {
      if (Math.abs(m[row][column]) > Math.abs(m[pivot][column])) {
        pivot = row;
      }
    }
    [m[column], m[pivot]] = [m[pivot], m[column]];
    for (let row = 0; row < n; row += 1) {
      if (row !== column) {
        const factor = m[row][column] / m[column][column];
        for (let k = column; k <= n; k += 1) {
          m[row][k] -= factor * m[column][k];
        }
      }
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

/** The map that takes the unit square's corners to a face's: what straightens it. */
export function homography({
  topLeft,
  topRight,
  bottomRight,
  bottomLeft,
}: FaceCorners): Homography {
  const square = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const rows: number[][] = [];
  const values: number[] = [];
  [topLeft, topRight, bottomRight, bottomLeft].forEach(({ x, y }, corner) => {
    const [s, t] = square[corner];
    rows.push([s, t, 1, 0, 0, 0, -s * x, -t * x], [0, 0, 0, s, t, 1, -s * y, -t * y]);
    values.push(x, y);
  });
  return [...solve(rows, values), 1];
}

/** Where the point (`s`, `t`) of the unit square lands in the photo. */
export function project(h: Homography, s: number, t: number): Pixel {
  const w = h[6] * s + h[7] * t + h[8];
  return { x: (h[0] * s + h[1] * t + h[2]) / w, y: (h[3] * s + h[4] * t + h[5]) / w };
}

export interface StraightenParams {
  photo: Raster;
  corners: FaceCorners;
  width: number;
  height: number;
  /** Pixels left off each side of the face, so none of what is round it shows. */
  inset?: number;
}

/**
 * The face as if seen straight on: `height` rows of `width` pixels, each read from the photo
 * between its pixels (bilinear).
 */
export function straighten({ photo, corners, width, height, inset = 0 }: StraightenParams): Raster {
  const { topLeft, topRight, bottomRight, bottomLeft } = corners;
  const h = homography({
    topLeft: { x: topLeft.x + inset, y: topLeft.y + inset },
    topRight: { x: topRight.x - inset, y: topRight.y + inset },
    bottomRight: { x: bottomRight.x - inset, y: bottomRight.y - inset },
    bottomLeft: { x: bottomLeft.x + inset, y: bottomLeft.y - inset },
  });
  const { channels } = photo;
  const out = raster(width, height, channels);
  const highestX = photo.width - 1.001;
  const highestY = photo.height - 1.001;
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const at = project(h, (column + 0.5) / width, (row + 0.5) / height);
      // Pixel centres are at +0.5.
      const x = Math.min(Math.max(at.x - 0.5, 0), highestX);
      const y = Math.min(Math.max(at.y - 0.5, 0), highestY);
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      const a = (y0 * photo.width + x0) * channels;
      const b = a + photo.width * channels;
      const target = (row * width + column) * channels;
      for (let c = 0; c < channels; c += 1) {
        const top = photo.data[a + c] * (1 - fx) + photo.data[a + channels + c] * fx;
        const bottom = photo.data[b + c] * (1 - fx) + photo.data[b + channels + c] * fx;
        out.data[target + c] = top * (1 - fy) + bottom * fy;
      }
    }
  }
  return out;
}

/** How light each pixel is (Rec. 709's weights), as one channel. */
export function shadeOf(colour: Raster): Raster {
  const out = raster(colour.width, colour.height, 1);
  for (let i = 0; i < out.data.length; i += 1) {
    const at = i * colour.channels;
    out.data[i] =
      0.2126 * colour.data[at] + 0.7152 * colour.data[at + 1] + 0.0722 * colour.data[at + 2];
  }
  return out;
}

/** One box blur `radius` either way along a line of `count` values `stride` apart, edges held. */
function boxLine(data: Float64Array, line: BoxLine): void {
  const { start, stride, count, radius, scratch } = line;
  const at = (i: number) => data[start + Math.min(Math.max(i, 0), count - 1) * stride];
  let sum = 0;
  for (let i = -radius; i <= radius; i += 1) {
    sum += at(i);
  }
  const span = 2 * radius + 1;
  for (let i = 0; i < count; i += 1) {
    scratch[i] = sum / span;
    sum += at(i + radius + 1) - at(i - radius);
  }
  for (let i = 0; i < count; i += 1) {
    data[start + i * stride] = scratch[i];
  }
}

interface BoxLine {
  start: number;
  stride: number;
  count: number;
  radius: number;
  scratch: Float64Array;
}

/**
 * A soft blur of a one-channel raster: three box blurs down each column, then three along each
 * row, the edges held. What is left is its shapes larger than `radius`.
 */
export function blur(shade: Raster, radius: number): Raster {
  const { width, height } = shade;
  const data = Float64Array.from(shade.data);
  const scratch = new Float64Array(Math.max(width, height));
  for (let pass = 0; pass < 3; pass += 1) {
    for (let column = 0; column < width; column += 1) {
      boxLine(data, { start: column, stride: width, count: height, radius, scratch });
    }
  }
  for (let pass = 0; pass < 3; pass += 1) {
    for (let row = 0; row < height; row += 1) {
      boxLine(data, { start: row * width, stride: 1, count: width, radius, scratch });
    }
  }
  return { width, height, channels: 1, data };
}

export interface ReliefParams {
  /** Pixels: shading smaller than this is the photo's noise. */
  grain: number;
  /** Pixels: shading larger than this is a stain, colour only. */
  detail: number;
}

/**
 * A photo's shading taken as height, its noise and its stains left out: a pit or a crack is
 * dark, so lower.
 */
export function reliefOf(shade: Raster, { grain, detail }: ReliefParams): Raster {
  const fine = blur(shade, grain);
  const broad = blur(shade, detail);
  return { ...fine, data: fine.data.map((value, i) => value - broad.data[i]) };
}

/**
 * A tangent-space normal map from a height field (three channels, 0 to 1): +x right and +y up
 * the texture, `strength` how steep a slope of the height makes it.
 */
export function normalMap(height: Raster, strength: number): Raster {
  const { width, height: rows } = height;
  const out = raster(width, rows, 3);
  const at = (row: number, column: number) => height.data[row * width + column];
  // Central differences, one-sided at the edges: over two pixels inside, one at an edge.
  const span = (i: number, last: number) => (i === 0 || i === last ? 1 : 2);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < width; column += 1) {
      const right =
        (at(row, Math.min(column + 1, width - 1)) - at(row, Math.max(column - 1, 0))) /
        span(column, width - 1);
      const down =
        (at(Math.min(row + 1, rows - 1), column) - at(Math.max(row - 1, 0), column)) /
        span(row, rows - 1);
      const x = -strength * right;
      const y = strength * down;
      const length = Math.hypot(x, y, 1);
      const target = (row * width + column) * 3;
      out.data[target] = (x / length) * 0.5 + 0.5;
      out.data[target + 1] = (y / length) * 0.5 + 0.5;
      out.data[target + 2] = (1 / length) * 0.5 + 0.5;
    }
  }
  return out;
}

/** Rows `from` to `from + count` of a raster. */
function rowsOf(source: Raster, from: number, count: number): Raster {
  const size = source.width * source.channels;
  return { ...source, height: count, data: source.data.slice(from * size, (from + count) * size) };
}

/** Columns turned into rows: row `i` is column `i` (or the `i`-th from the right), top first. */
function columnsAsRows(source: Raster, count: number, fromRight: boolean): Raster {
  const { width, height, channels } = source;
  const out = raster(height, count, channels);
  for (let row = 0; row < count; row += 1) {
    const column = fromRight ? width - 1 - row : row;
    for (let i = 0; i < height; i += 1) {
      for (let c = 0; c < channels; c += 1) {
        out.data[(row * height + i) * channels + c] =
          source.data[(i * width + column) * channels + c];
      }
    }
  }
  return out;
}

/**
 * Each face's pixels, from the front's: the top and the ends are bands of the front, `band`
 * pixels deep, mirrored at the edge they share with it, so a chipped corner of the front goes
 * round onto them as a real one would. The top's rows go from its front edge back (the front's
 * top, going down); each end's rows go from its front edge back, its columns from the top down.
 */
export function facesOf(front: Raster, band: number): FacePixels {
  return {
    front, // the back too, mirrored as seen from behind
    top: rowsOf(front, 0, band),
    leftEnd: columnsAsRows(front, band, false),
    rightEnd: columnsAsRows(front, band, true),
  };
}

export interface LayOutFacesParams {
  /** The texture's side, in pixels. */
  side: number;
  /** Pixels between two islands, so they do not bleed into each other in the distance. */
  gap: number;
}

/** Where each face goes: one under the other, `gap` apart, each from the left edge. */
export function layOutFaces(faces: FacePixels, { side, gap }: LayOutFacesParams): Islands {
  let row = 0;
  const islands = {} as Islands;
  for (const face of BOX_FACES) {
    const { width, height } = faces[face];
    if (width > side) {
      throw new Error(`The ${face} is ${width} px wide, on a ${side} px texture.`);
    }
    islands[face] = { row, width, height };
    row += height + gap;
  }
  if (row - gap > side) {
    throw new Error(`The faces take ${row - gap} rows of a ${side} px texture.`);
  }
  return islands;
}

export interface ComposeParams extends LayOutFacesParams {
  islands: Islands;
  /** What the rest of the texture is: one number a channel. */
  fill: readonly number[];
}

/**
 * One texture from the faces' pixels, each island grown into the gap round it by its own edge
 * pixels (so the distant, blurred copies of the texture blend it with itself), the rest `fill`.
 */
export function compose(faces: FacePixels, { islands, side, gap, fill }: ComposeParams): Raster {
  const { channels } = faces.front;
  const out = raster(side, side, channels);
  for (let i = 0; i < side * side; i += 1) {
    for (let c = 0; c < channels; c += 1) {
      out.data[i * channels + c] = fill[c];
    }
  }
  const grow = Math.floor(gap / 2);
  for (const face of BOX_FACES) {
    const pixels = faces[face];
    const { row, width, height } = islands[face];
    for (let r = Math.max(row - grow, 0); r < Math.min(row + height + grow, side); r += 1) {
      const from = Math.min(Math.max(r - row, 0), height - 1);
      for (let column = 0; column < Math.min(width + grow, side); column += 1) {
        const source = (from * width + Math.min(column, width - 1)) * channels;
        const target = (r * side + column) * channels;
        for (let c = 0; c < channels; c += 1) {
          out.data[target + c] = pixels.data[source + c];
        }
      }
    }
  }
  return out;
}

/** An island's edges on the texture, as glTF's texture coordinates (v runs down). */
interface IslandEdges {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function edgesOf({ row, width, height }: Island, side: number): IslandEdges {
  return { left: 0, right: width / side, top: row / side, bottom: (row + height) / side };
}

type Point = readonly [number, number, number];
type TexturePoint = readonly [number, number];

export interface BoxMeshParams {
  size: BoxSize;
  islands: Islands;
  side: number;
}

/**
 * The box, 12 triangles, in glTF's frame: x along it from 0, y up from the floor, z across it
 * about 0, the front facing +z. Each face is on its island: the front and the back share theirs
 * (seen from behind, the back is the front mirrored), the top's and the ends' front edges are
 * their islands' first rows, and the bottom, never seen, takes one point of the top's.
 */
export function boxMesh({ size, islands, side }: BoxMeshParams): BoxMesh {
  const { length, height, thickness } = size;
  const [x0, x1, y0, y1, front, back] = [0, length, 0, height, thickness / 2, -thickness / 2];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const quad = (points: readonly Point[], coordinates: readonly TexturePoint[]) => {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const norm = Math.hypot(n[0], n[1], n[2]);
    const first = positions.length / 3;
    points.forEach((point, i) => {
      positions.push(...point);
      normals.push(n[0] / norm, n[1] / norm, n[2] / norm);
      uvs.push(...coordinates[i]);
    });
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };

  let { left, right, top, bottom } = edgesOf(islands.front, side);
  quad(
    [
      [x0, y0, front],
      [x1, y0, front],
      [x1, y1, front],
      [x0, y1, front],
    ],
    [
      [left, bottom],
      [right, bottom],
      [right, top],
      [left, top],
    ],
  );
  quad(
    [
      [x1, y0, back],
      [x0, y0, back],
      [x0, y1, back],
      [x1, y1, back],
    ],
    [
      [right, bottom],
      [left, bottom],
      [left, top],
      [right, top],
    ],
  );
  ({ left, right, top, bottom } = edgesOf(islands.top, side));
  quad(
    [
      [x0, y1, front],
      [x1, y1, front],
      [x1, y1, back],
      [x0, y1, back],
    ],
    [
      [left, top],
      [right, top],
      [right, bottom],
      [left, bottom],
    ],
  );
  // The ends: turned, the height along u from the top, the front edge on the first row.
  ({ left, right, top, bottom } = edgesOf(islands.leftEnd, side));
  quad(
    [
      [x0, y0, back],
      [x0, y0, front],
      [x0, y1, front],
      [x0, y1, back],
    ],
    [
      [right, bottom],
      [right, top],
      [left, top],
      [left, bottom],
    ],
  );
  ({ left, right, top, bottom } = edgesOf(islands.rightEnd, side));
  quad(
    [
      [x1, y0, front],
      [x1, y0, back],
      [x1, y1, back],
      [x1, y1, front],
    ],
    [
      [right, top],
      [right, bottom],
      [left, bottom],
      [left, top],
    ],
  );
  ({ left, right, top, bottom } = edgesOf(islands.top, side));
  const middle: TexturePoint = [(left + right) / 2, (top + bottom) / 2];
  quad(
    [
      [x0, y0, front],
      [x0, y0, back],
      [x1, y0, back],
      [x1, y0, front],
    ],
    [middle, middle, middle, middle],
  );

  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    uvs: Float32Array.from(uvs),
    indices: Uint16Array.from(indices),
  };
}

export interface PhotoBoxParams {
  photo: Raster;
  /** The face's corners in the photo. */
  corners: FaceCorners;
  /** Pixels left off each side of the face. */
  inset: number;
  size: BoxSize;
  /** The texture's side, in pixels: the front takes its whole width. */
  side: number;
  /** Pixels between two islands. */
  gap: number;
  relief: ReliefParams;
  /** How steep the normal map makes the photo's shading. */
  strength: number;
}

export interface PhotoBox {
  /** The colour, as the photo's own (sRGB). */
  colour: Raster;
  normal: Raster;
  mesh: BoxMesh;
}

/** The whole recipe: the photo's face on a box of `size`, its colour, normal map and mesh. */
export function photoBox({
  photo,
  corners,
  inset,
  size,
  side,
  gap,
  relief,
  strength,
}: PhotoBoxParams): PhotoBox {
  const front = straighten({
    photo,
    corners,
    inset,
    width: side,
    height: Math.round((side * size.height) / size.length),
  });
  const band = Math.round((side * size.thickness) / size.length);
  const faces = facesOf(front, band);
  const islands = layOutFaces(faces, { side, gap });
  const colour = compose(faces, { islands, side, gap, fill: meanOf(front) });
  const height = compose(facesOf(reliefOf(shadeOf(front), relief), band), {
    islands,
    side,
    gap,
    fill: [0],
  });

  return { colour, normal: normalMap(height, strength), mesh: boxMesh({ size, islands, side }) };
}
