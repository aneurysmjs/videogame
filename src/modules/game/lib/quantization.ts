/**
 * How a skinned mesh's vertices were packed into 16-bit integers, kept in the file so the game
 * can put them back exactly as they were (`engine/dequantize.ts`).
 *
 * Shrinking (`infra/assetShrink.ts`) quantizes a model's mesh: every point is stored as where it
 * is in a box from -1 to 1, about half the bytes. For a skinned mesh, gltf-transform folds the
 * way back (`offset + scale × stored`) into the skeleton's inverse bind matrices, so the model
 * still draws right; but the numbers in the geometry are then no longer metres, and the game
 * works on them (the hands closed at load, the pose worked out to be cut, the slicer). So the
 * way back is written in the mesh's extras, and on load the geometry and the bind matrices are
 * both put back as they were before: everything after sees the file as it was, to 16 bits.
 *
 * Imports nothing, so a Node script can import it as it is.
 */

/** The key, in a mesh's extras (and in three.js, its `userData`). */
export const QUANTIZATION = 'quantization';

/** A stored point `q` was the point `offset + scale × q`. */
export interface Quantization {
  offset: [number, number, number];
  scale: number;
}

/** Whether `value` (a mesh's `userData[QUANTIZATION]`) is a `Quantization`. */
export function isQuantization(value: unknown): value is Quantization {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { offset, scale } = value as Partial<Quantization>;

  return (
    typeof scale === 'number' &&
    scale > 0 &&
    Array.isArray(offset) &&
    offset.length === 3 &&
    offset.every((each) => typeof each === 'number' && Number.isFinite(each))
  );
}
