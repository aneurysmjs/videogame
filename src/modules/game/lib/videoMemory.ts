/**
 * What a model costs the graphics card once a game holds it: its maps as they are uploaded, and
 * its mesh. Worked out from what its file says (`ModelInspection`), so `pnpm assets`, the test
 * and the workbench's Assets tab all give one number, and a budget can be held over it
 * (`lib/budgets.ts`). It is the cost of one copy: a game holds a file's maps once however many
 * are drawn with it (`engine/sharedMaps.ts`).
 *
 * What a game holds besides its models (the sun's shadow map, a tier's passes, the scope's
 * square) depends on the tier and on the canvas: only the page knows it, and counts it as it
 * runs (`engine/census.ts`), with these same sums.
 *
 * Imports nothing, so a Node script can import it as it is.
 */

/** A map's size, in pixels. */
export interface MapSize {
  width: number;
  height: number;
}

/**
 * Bytes a pixel of a model's map on the card: four bands of 8 bits. A WebP in a file is a few
 * hundred kilobytes; uploaded it is every pixel in full, whatever it weighed (`RGBA8`, or
 * `SRGB8_ALPHA8` for a colour).
 */
export const MAP_PIXEL_BYTES = 4;

/** A map's levels, its own size the first, each half the last down to one pixel. */
export function mipLevels({ width, height }: MapSize): number {
  return Math.floor(Math.log2(Math.max(width, height, 1))) + 1;
}

/**
 * The pixels of a map, with every level of its mipmaps (about a third more) unless told not: none
 * for a map with no side yet.
 */
export function mapPixels({ width, height }: MapSize, mipmaps: boolean = true): number {
  if (width <= 0 || height <= 0) {
    return 0;
  }
  const levels = mipmaps ? mipLevels({ width, height }) : 1;
  let pixels = 0;
  for (let level = 0; level < levels; level += 1) {
    pixels += Math.max(1, width >> level) * Math.max(1, height >> level);
  }

  return pixels;
}

/**
 * The bytes of a model's map on the card, mipmaps included (every map of a model has them): a
 * 2,048 px one is 22.4 MB, a 1,024 px one 5.6 MB.
 */
export function mapBytes(size: MapSize): number {
  return mapPixels(size) * MAP_PIXEL_BYTES;
}

/**
 * Bytes a vertex is counted at: what a shrunk character's costs as the game holds it. Its file
 * keeps 36 (its place, normal and tangent as 16-bit numbers, its UV, its four bones and their
 * weights), which go up as they are, and the game puts its place back into 32-bit metres beside
 * them (12 more, `engine/dequantize.ts`). A prop's is 20, so a prop is counted a little over:
 * its mesh is a hundredth of its maps.
 */
export const VERTEX_BYTES = 48;

/** Vertices past which a triangle's corners are 32-bit numbers, not 16-bit ones. */
const SHORT_INDEX = 65_535;

/** What of a model its mesh's cost is worked out from. */
export interface MeshCost {
  vertices: number;
  triangles: number;
}

/** The bytes of a mesh on the card: its vertices (`VERTEX_BYTES`) and its triangles' corners. */
export function meshBytes({ vertices, triangles }: MeshCost): number {
  return vertices * VERTEX_BYTES + triangles * 3 * (vertices > SHORT_INDEX ? 4 : 2);
}

/** What of a model's file its video memory is worked out from: a `ModelInspection` has it. */
export interface ModelCost extends MeshCost {
  /** Each texture's longest side, in pixels. */
  textureSides: readonly number[];
}

/**
 * The video memory one copy of a model takes, in bytes: every map of its file, each as a square
 * of its longest side (what every map shipped is: one that is not is counted over, never under),
 * and its mesh.
 */
export function modelVideoBytes({ textureSides, vertices, triangles }: ModelCost): number {
  const maps = textureSides.reduce((sum, side) => sum + mapBytes({ width: side, height: side }), 0);

  return maps + meshBytes({ vertices, triangles });
}

/** What a render target is: its size, what a pixel of it weighs, and how it is sampled. */
export interface TargetSize extends MapSize {
  /** Bytes a pixel: 4 for 8-bit colours or 24-bit depth, 8 for half floats. */
  pixelBytes: number;
  /** Samples a pixel where it is multisampled; 1, or left out, where it is not. */
  samples?: number;
}

/** The bytes of a render target's buffer on the card: no mipmaps, every sample a pixel. */
export function targetBytes({ width, height, pixelBytes, samples = 1 }: TargetSize): number {
  return width * height * pixelBytes * Math.max(1, samples);
}

/** What of one kind a game holds on the graphics card: how many, and their bytes together. */
export interface HeldPart {
  count: number;
  bytes: number;
}

/**
 * What a game holds on the graphics card, counted from what it draws with (`engine/census.ts`):
 * for the benchmark's record. Not the whole of the browser's video memory: the canvas's own
 * picture, the programs and what the browser keeps for itself are not three.js's to count.
 */
export interface Held {
  /** The pictures it draws with: the models' maps, the skeletons' bones, the surroundings. */
  maps: HeldPart;
  /** What it draws into: the sun's shadow map, the pipeline's squares, the scope's. */
  targets: HeldPart;
  /** The meshes: their vertices, their triangles, and each copy's place. */
  meshes: HeldPart;
  /** All three together, in bytes. */
  bytes: number;
  /**
   * Whether the renderer holds one picture for every copy of a file's map (today's does:
   * `engine/sharedMaps.ts`) or one a copy (three.js's new one), as `maps` counts them.
   */
  shared: boolean;
}

/** One picture on the card, as the count sees it. */
export interface PictureSize extends MapSize {
  /** Bytes a pixel: 4 for a model's map, 8 for light kept as half floats, 16 as floats. */
  pixel: number;
  /** Whether it has its smaller copies. */
  mipmaps: boolean;
  /** How many of them it is: 6 for a cube, else 1. */
  faces?: number;
}

/** The bytes one picture takes on the card. */
export function pictureBytes({ width, height, pixel, mipmaps, faces = 1 }: PictureSize): number {
  return mapPixels({ width, height }, mipmaps) * pixel * faces;
}

/** What a game draws into, as the count sees it: a square with its depth, sampled or not. */
export interface DrawnInto extends MapSize {
  /** Bytes a pixel of its colours. */
  pixel: number;
  /** How many pictures of colours it has (the sun's map and a square: 1). */
  colours: number;
  /** Samples a pixel it is drawn with before being resolved: 0 for none. */
  samples: number;
  /** Whether it has a depth of its own, and whether that depth is read as a picture too. */
  depth: boolean;
  depthPicture: boolean;
  mipmaps: boolean;
}

/** Bytes a pixel of depth: 24 bits and a stencil, or 32 as a float. */
export const DEPTH_BYTES = 4;

/**
 * The bytes a target takes: its colours, resolved, and once more a sample where it is drawn
 * with several; its depth, a sample each; and the depth as a picture where it is read.
 */
export function drawnIntoBytes(target: DrawnInto): number {
  const { width, height, pixel, colours, samples, depth, depthPicture, mipmaps } = target;
  const area = width * height;
  const resolved = mapPixels({ width, height }, mipmaps) * pixel * colours;
  const sampled = samples > 0 ? area * pixel * samples * colours : 0;
  const depths = depth ? area * DEPTH_BYTES * Math.max(1, samples) : 0;
  // A depth read as a picture is the depth itself when nothing is sampled, one more when it is.
  const read = depthPicture && samples > 0 ? area * DEPTH_BYTES : 0;

  return resolved + sampled + depths + read;
}
