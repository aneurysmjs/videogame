import type { Box, Vec3 } from '@/modules/game/lib/level';

/**
 * Keeps the camera from passing through blocks: if a block sits between the character and where
 * the camera wants to be, the camera moves in front of it. Pure: rays against boxes.
 */

export const CAMERA_COLLISION = {
  /** Space kept between the camera and a block, so the near plane doesn't clip into it. */
  padding: 0.3,
  /**
   * Never closer than this to the character. Small on purpose: with your back to a wall the
   * camera must still end up on *this* side of it, right behind the character's head (which the
   * engine fades out at that range, see `characterOpacity`).
   */
  minDistance: 0.35,
  /** The character is solid beyond this camera distance and fades out below it. */
  fadeStart: 1.6,
  /** ...and is fully hidden at this distance and closer. */
  fadeEnd: 0.7,
  /**
   * How fast the camera eases back out once the way is clear, per second. Pulling in is instant
   * (or you'd see through the wall for a frame); easing out avoids a jolt as it clears an edge.
   */
  easeOutRate: 4,
} as const;

const EPSILON = 1e-9;

/**
 * Where a ray first enters a box, as a distance along `direction` (a unit vector), or `null` if it
 * misses. A ray starting inside the box enters it at 0. The slab method: intersect the ray's
 * extent within each axis' pair of planes.
 */
export function rayEntersBox(origin: Vec3, direction: Vec3, box: Box): number | null {
  let near = -Infinity;
  let far = Infinity;

  for (const axis of ['x', 'y', 'z'] as const) {
    const o = origin[axis];
    const d = direction[axis];
    const min = box.min[axis];
    const max = box.max[axis];

    if (Math.abs(d) < EPSILON) {
      // Parallel to this pair of planes: inside them throughout, or never.
      if (o < min || o > max) {
        return null;
      }
      continue;
    }

    const t1 = (min - o) / d;
    const t2 = (max - o) / d;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));

    if (near > far || far < 0) {
      return null;
    }
  }

  return Math.max(near, 0);
}

/**
 * How far the camera can sit from `focus` along `direction` (unit vector, from the character
 * toward the camera) without a block in between, capped at `wanted`.
 */
export function clearDistance(
  focus: Vec3,
  direction: Vec3,
  wanted: number,
  boxes: readonly Box[],
): number {
  let clear = wanted;

  for (const box of boxes) {
    const hit = rayEntersBox(focus, direction, box);

    if (hit !== null && hit < clear + CAMERA_COLLISION.padding) {
      clear = hit - CAMERA_COLLISION.padding;
    }
  }

  return Math.max(CAMERA_COLLISION.minDistance, Math.min(wanted, clear));
}

/** Move the camera's actual distance toward the clear one: in at once, back out smoothly. */
export function approachDistance(current: number, clear: number, dt: number): number {
  if (clear <= current) {
    return clear;
  }

  return current + (clear - current) * (1 - Math.exp(-CAMERA_COLLISION.easeOutRate * dt));
}

/** How solid to draw the character with the camera this close: 1 far away, 0 right behind it. */
export function characterOpacity(cameraDistance: number): number {
  const t =
    (cameraDistance - CAMERA_COLLISION.fadeEnd) /
    (CAMERA_COLLISION.fadeStart - CAMERA_COLLISION.fadeEnd);

  return Math.max(0, Math.min(1, t));
}
