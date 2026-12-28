import type { Vec3 } from '@/modules/game/lib/level';
import { cross, dot, length, scale, sub, unit } from '@/modules/game/lib/vec3';

/**
 * The box the sun's shadows are drawn from, fitted to a level: pure geometry, no rule reads it.
 *
 * The sun's one shadow map shows the whole level from where the sun stands, so nothing pops in
 * or out of shadow as a player moves and no edge swims. How fine its shadows are is then the
 * box's size over the map's: the smaller the box that still holds the level, the sharper.
 *
 * A level is a square floor and what stands on it, seen from the sun as a slanted slab. The box
 * is turned about the sun's own line of sight until one side of the floor runs along it (the
 * floor is then a parallelogram with a level base, not a diamond), and is the smallest such box
 * that holds the floor and everything up to `height` above it.
 */

/** The sun's shadow camera: which way is up in its picture, and the box it sees, metres. */
export interface SunBox {
  /** What the camera holds upright, as it looks from the sun at the level's middle. */
  up: Vec3;
  /** The box's sides in the camera's own frame, as three.js's camera takes them. */
  left: number;
  right: number;
  bottom: number;
  top: number;
  /**
   * From the sun along its line of sight: where the box begins and ends. It begins behind the
   * sun (a `near` under 0) where the level reaches past where the sun stands.
   */
  near: number;
  far: number;
}

export interface FitSunParams {
  /** Where the sun stands. It looks at the level's middle, the origin. */
  sun: Vec3;
  /** Half the level's side, metres: its floor is that far each way from its middle. */
  halfExtent: number;
  /** How high above the floor something still casts a shadow, metres. */
  height: number;
  /** Metres left free round the level in the picture, and twice that along the sun's sight. */
  margin?: number;
}

/** The two ways the floor's sides run. */
const SIDES: readonly Vec3[] = [
  { x: 1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
];

/** The box with `across` running along its picture, round every corner of the level's slab. */
function boxAlong(across: Vec3, { sun, halfExtent, height, margin = 0.5 }: FitSunParams): SunBox {
  const toSun = unit(sun) as Vec3;
  const up = cross(toSun, across);
  const from = length(sun);
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  let near = Infinity;
  let far = -Infinity;

  for (const x of [-halfExtent, halfExtent]) {
    for (const y of [0, height]) {
      for (const z of [-halfExtent, halfExtent]) {
        const corner = { x, y, z };
        const seenAcross = dot(corner, across);
        const seenUp = dot(corner, up);
        const away = from - dot(corner, toSun);
        left = Math.min(left, seenAcross);
        right = Math.max(right, seenAcross);
        bottom = Math.min(bottom, seenUp);
        top = Math.max(top, seenUp);
        near = Math.min(near, away);
        far = Math.max(far, away);
      }
    }
  }

  return {
    up,
    left: left - margin,
    right: right + margin,
    bottom: bottom - margin,
    top: top + margin,
    // Behind where the sun stands, where the level reaches that far: the box has no eye to be
    // in front of, and cutting it short there would take the shadows of what stands tallest.
    near: near - 2 * margin,
    far: far + 2 * margin,
  };
}

/** How much of the map a box spends: its picture's area, square metres. */
function areaOf(box: SunBox): number {
  return (box.right - box.left) * (box.top - box.bottom);
}

/**
 * The smallest box, turned to one of the floor's sides, that holds the level as the sun sees it
 * (above). A sun in line with one of the floor's sides is fitted along the other.
 */
export function fitSun(params: FitSunParams): SunBox {
  const toSun = unit(params.sun);
  if (!toSun) {
    throw new Error('The sun stands at the middle of the level: it has no direction.');
  }

  const boxes = SIDES.flatMap((side) => {
    // The side as the sun sees it: what of it lies across its line of sight.
    const across = unit(sub(side, scale(toSun, dot(side, toSun))));

    return across ? [boxAlong(across, params)] : [];
  });

  return boxes.reduce((best, box) => (areaOf(box) < areaOf(best) ? box : best));
}

/** How much of the level one of the map's pixels covers, metres, across and up its picture. */
export interface SunTexel {
  across: number;
  up: number;
}

/** What a pixel of a map `mapSize` pixels a side covers of `box`. */
export function sunTexel(box: SunBox, mapSize: number): SunTexel {
  return { across: (box.right - box.left) / mapSize, up: (box.top - box.bottom) / mapSize };
}
