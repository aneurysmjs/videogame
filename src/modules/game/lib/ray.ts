import type { Box, Vec3 } from '@/modules/game/lib/level';

/**
 * Ray geometry shared by the camera (staying in front of blocks), shooting (aim, hits) and
 * anything that needs a line of sight (enemies, drones).
 */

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

/** Whether nothing in `boxes` stands between two points. */
export function clearLine(from: Vec3, to: Vec3, boxes: readonly Box[]): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dy, dz);

  if (length < 1e-6) {
    return true;
  }

  const direction = { x: dx / length, y: dy / length, z: dz / length };

  return boxes.every((box) => {
    const hit = rayEntersBox(from, direction, box);
    return hit === null || hit >= length;
  });
}
