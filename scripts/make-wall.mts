// Makes the yard's wall (the prop `wall`) from a photo of a worn concrete slab: a box, 12
// triangles and one material, that wears the slab's front, straightened, as its colour, with a
// normal map worked out from the photo's shading (src/modules/game/lib/photoBox.ts). Then bring
// it in as any prop:
//
//   node scripts/make-wall.mts assets-raw/worn-concrete.png assets-raw/wall.glb
//   pnpm asset:add assets-raw/wall.glb --as wall --kind prop --fit tile --replace --source \
//     "Meshy.ai: an image of a slab (worn-concrete.png), straightened onto a box by scripts/make-wall.mts"
//
// The photo, an image Meshy.ai generated, shows one slab at an angle on a grey backdrop, not a
// flat texture: FRONT is where its front's corners are, read off it. Change the wall by changing
// the numbers here; the same photo and numbers always give the same file, byte for byte. The
// photo stays in assets-raw/ (not in git), as a download from Meshy does.

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { photoBoxModel, readRaster } from '../src/modules/game/infra/photoBox.ts';
import { type BoxSize, type FaceCorners, photoBox } from '../src/modules/game/lib/photoBox.ts';

/** The slab's front in the photo, in pixels from its top-left corner (chipped corners included). */
const FRONT: FaceCorners = {
  topLeft: { x: 100, y: 315 },
  topRight: { x: 971, y: 245 },
  bottomRight: { x: 968, y: 653 },
  bottomLeft: { x: 109, y: 784 },
};
/** Pixels left off each side of the front, so none of the backdrop shows. */
const INSET = 4;
/**
 * One segment, one slab: as long as the photo's front is for its height (twice), as high and as
 * thick as the yard's walls. The tile fit lays one on each of them (3.5 m and 5 m), and one more
 * every 5.2 m on a longer wall, their chipped ends meeting like precast panels.
 */
const SIZE: BoxSize = { length: 5.2, height: 2.6, thickness: 0.8 };
/** The texture's side: the prop's budget. */
const SIDE = 1024;
/** Pixels between two faces on the texture. */
const GAP = 8;
/** Pixels: shading under `grain` is the photo's noise (and heavy to ship), over `detail` a stain. */
const RELIEF = { grain: 1, detail: 8 };
/** How steep the normal map makes the photo's shading. */
const STRENGTH = 10;
const ROUGHNESS = 0.92;

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const [photoPath, outPath] = process.argv.slice(2);
if (!photoPath || !outPath) {
  fail('Usage: node scripts/make-wall.mts <photo.png> <out.glb>');
}

const photo = await readRaster(resolve(photoPath));
const box = photoBox({
  photo,
  corners: FRONT,
  inset: INSET,
  size: SIZE,
  side: SIDE,
  gap: GAP,
  relief: RELIEF,
  strength: STRENGTH,
});
const bytes = await photoBoxModel({ box, name: 'wall', roughness: ROUGHNESS });
writeFileSync(resolve(outPath), bytes);
console.log(
  `${outPath}: ${(bytes.length / 1e6).toFixed(2)} MB, ${box.mesh.indices.length / 3} triangles, textures ${SIDE} px, from ${photoPath} (${photo.width}×${photo.height})`,
);
