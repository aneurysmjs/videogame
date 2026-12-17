import type { Box, Vec3 } from '@/modules/game/lib/level';
import { rayEntersBox } from '@/modules/game/lib/ray';
import { add } from '@/modules/game/lib/vec3';

/**
 * The hitscan engine (phase 7 of the owner's weapon spec): the first thing along a straight line,
 * at once, as plain data and one pure function. Every line through the level asks it: her
 * hitscan gun's shot, the aim through the crosshair (`aimPoint`), a projectile's step
 * (`sweepProjectile`: the bolts, the drones' shots, her flying shots, the rockets) and the laser's
 * beam (`castBeam`). Exact on boxes and in 64 bits, as `lib/ray.ts` is: the physics engine's world
 * is never asked about the level.
 *
 * - **What it can hit** is what it is given: the blocks (the level's, and for the aim the enemies'
 *   boxes too), the targets (whose hit is reported by id), and always the floor (y = 0). Whoever
 *   is not given is not hit: her shots pass the drones, the pieces of a cut and the rockets.
 * - **Between `near` and `far`**, both counted. A ray that starts inside a block meets it at 0, and
 *   one that starts under the floor meets the floor at 0, so a muzzle in a wall hits the wall.
 * - **The nearest wins; at the same distance, the first given**: a block, then the targets in
 *   their order, then the floor. So a shot that grazes cover and someone at once hits the cover.
 */

/** A hitscan weapon's own: how far its shot reaches (the defaults of `Tuning.hitscans[id]`). */
export interface HitscanTuning {
  /** Metres from the muzzle: what it meets further away is not hit. */
  range: number;
}

/** Every hitscan weapon's, by its id: only the weapons that hit at once. */
export type HitscanTunings = Record<string, HitscanTuning>;

/** Someone a ray can hit: a box, and who it is (an enemy's `Target` is one). */
export interface RayTarget extends Box {
  id: number;
}

export interface CastRayParams {
  origin: Vec3;
  /** A unit vector. */
  direction: Vec3;
  /** Metres along it from which a hit counts: 0, unless given. */
  near?: number;
  /** Metres along it up to which a hit counts. */
  far: number;
  /** What stops it without being anyone: the level's blocks (others too, for the aim). */
  blocks: readonly Box[];
  /** Who it can hit, each reported by its id. */
  targets?: readonly RayTarget[];
}

/** Where a ray first met something. */
export interface RayHit {
  /** Metres along the ray. */
  distance: number;
  point: Vec3;
  /** The target met, by id; `null`: a block or the floor. */
  target: number | null;
}

/** The first block, target or floor a ray meets between `near` and `far`, or `null`. */
export function castRay({
  origin,
  direction,
  near = 0,
  far,
  blocks,
  targets = [],
}: CastRayParams): RayHit | null {
  let nearest = Infinity;
  let target: number | null = null;

  for (const block of blocks) {
    const hit = rayEntersBox(origin, direction, block);

    if (hit !== null && hit >= near && hit <= far && hit < nearest) {
      nearest = hit;
    }
  }

  for (const each of targets) {
    const hit = rayEntersBox(origin, direction, each);

    if (hit !== null && hit >= near && hit <= far && hit < nearest) {
      nearest = hit;
      target = each.id;
    }
  }

  if (direction.y < 0) {
    // Under the floor, it is in it at once, as in a block.
    const floor = Math.max(0, -origin.y / direction.y);

    if (floor >= near && floor <= far && floor < nearest) {
      nearest = floor;
      target = null;
    }
  }

  return nearest === Infinity
    ? null
    : { distance: nearest, point: add(origin, direction, nearest), target };
}
