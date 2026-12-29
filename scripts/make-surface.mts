// Makes a surface's maps (src/modules/game/lib/surface.ts) from a photo of a patch of ground or
// wall: a square that repeats without a seam, with a normal map worked out from the photo's
// shading (src/modules/game/lib/photoTile.ts). Then bring it in as any model:
//
//   node scripts/make-surface.mts <photo> <out.glb> [--corners x,y x,y x,y x,y --aspect <n>]
//                                 [--side 1024] [--margin <share>] [--even <share>] [--seamless]
//                                 [--strength 10] [--roughness 0.9]
//   pnpm asset:add <out.glb> --as <id> --kind surface --tile <metres> [--tinted] --source "…"
//
// The photo is taken as seen straight on, and the largest square in its middle is used. A flat
// face seen at an angle is straightened first: --corners are its four corners in the photo, in
// pixels from its top left (top left, top right, bottom right, bottom left), and --aspect how
// wide it really is for its height (2 for a slab twice as long as high).
//
// --margin is the share of the square's side given to making its edges meet (0.12 unless told):
// there the photo's far edge shows through its near one. --seamless is for a picture that
// already repeats: its edges are left as they are. --even is the share of the side past which
// its light is evened out, so no repeat has a bright corner (0.25 unless told; 0 leaves it).
// The same photo and numbers always give the same file, byte for byte. The photo stays in
// assets-raw/ (not in git), as a download from Meshy does.

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { readRaster } from '../src/modules/game/infra/photoBox.ts';
import { photoTileModel } from '../src/modules/game/infra/photoTile.ts';
import type { FaceCorners } from '../src/modules/game/lib/photoBox.ts';
import { photoTile } from '../src/modules/game/lib/photoTile.ts';

/** Pixels: shading under `grain` is the photo's noise (and heavy to ship), over `detail` a stain. */
const RELIEF = { grain: 1, detail: 8 };
/** Pixels left off each side of a straightened face, so none of what is round it shows. */
const INSET = 4;
const USAGE =
  'Usage: node scripts/make-surface.mts <photo> <out.glb> [--corners x,y x,y x,y x,y --aspect <n>] [--side 1024] [--margin 0.12] [--even 0.25] [--seamless] [--strength 10] [--roughness 0.9]';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    corners: { type: 'boolean', default: false },
    aspect: { type: 'string', default: '1' },
    side: { type: 'string', default: '1024' },
    margin: { type: 'string', default: '0.12' },
    even: { type: 'string', default: '0.25' },
    seamless: { type: 'boolean', default: false },
    strength: { type: 'string', default: '10' },
    roughness: { type: 'string', default: '0.9' },
  },
});
const [photoPath, outPath, ...points] = positionals;
if (!photoPath || !outPath || (values.corners ? points.length !== 4 : points.length !== 0)) {
  fail(USAGE);
}

/** `--name value` as a number within `[low, high]`. */
function numberOf(name: keyof typeof values, low: number, high: number): number {
  const value = Number(values[name]);
  if (!Number.isFinite(value) || value < low || value > high) {
    fail(`--${name} ${values[name]}: a number from ${low} to ${high}.`);
  }

  return value;
}

const side = numberOf('side', 16, 4096);
const margin = values.seamless ? 0 : numberOf('margin', 0, 0.45);
const even = numberOf('even', 0, 1);
const aspect = numberOf('aspect', 0.1, 10);

const photo = await readRaster(resolve(photoPath));
let corners: FaceCorners | undefined;
if (values.corners) {
  const [topLeft, topRight, bottomRight, bottomLeft] = points.map((point) => {
    const [x, y] = point.split(',').map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      fail(`--corners ${point}: give each corner as x,y in pixels.`);
    }
    return { x, y };
  });
  corners = { topLeft, topRight, bottomRight, bottomLeft };
}
/** How high the face is in the photo, in pixels: it is straightened to that, never made up larger. */
const height = corners
  ? Math.round(
      (Math.hypot(
        corners.bottomLeft.x - corners.topLeft.x,
        corners.bottomLeft.y - corners.topLeft.y,
      ) +
        Math.hypot(
          corners.bottomRight.x - corners.topRight.x,
          corners.bottomRight.y - corners.topRight.y,
        )) /
        2,
    )
  : photo.height;
/** The square the surface is made of, in pixels of the photo. */
const square = Math.min(height, corners ? Math.round(height * aspect) : photo.width);

const tile = photoTile({
  photo,
  corners,
  face: { height, aspect, inset: INSET },
  margin: Math.round(square * margin),
  even: Math.round(square * (1 - margin) * even),
  side,
  relief: RELIEF,
  strength: numberOf('strength', 0, 100),
});
const name =
  outPath
    .split('/')
    .at(-1)
    ?.replace(/\.glb$/, '') ?? 'surface';
const bytes = await photoTileModel({ tile, name, roughness: numberOf('roughness', 0, 1) });
writeFileSync(resolve(outPath), bytes);
const used = Math.round(square * (1 - margin));
console.log(
  `${outPath}: ${(bytes.length / 1e6).toFixed(2)} MB, maps ${side} px from a square of ${used} px of ${photoPath} (${photo.width}×${photo.height})${used < side ? `: fewer than the ${side} asked for, so nothing is gained past ${used}` : ''}`,
);
