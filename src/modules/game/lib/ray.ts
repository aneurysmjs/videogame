import type { Box, Vec3 } from '@/modules/game/lib/level';

/**
 * Ray geometry shared by the camera (staying in front of blocks), shooting (aim, hits) and
 * anything that needs a line of sight (enemies, drones).
 *
 * The most called code of a step: every enemy's line of sight and every drone's way are asked of
 * every block, sixty times a second. So `rayEntersBox` spells out its three axes, and `clearLine`
 * is a loop: a list of the axes walked for each box, and a function made for each line, were a
 * sixth of a step's time and a third of its slowest steps (see The step, "What a step costs").
 */

const EPSILON = 1e-9;

/**
 * Where a ray first enters a box, as a distance along `direction` (a unit vector), or `null` if it
 * misses. A ray starting inside the box enters it at 0. The slab method: intersect the ray's
 * extent within each axis' pair of planes, x, then y, then z, each the same lines over its own
 * axis.
 */
export function rayEntersBox(origin: Vec3, direction: Vec3, box: Box): number | null {
  let near = -Infinity;
  let far = Infinity;

  if (Math.abs(direction.x) < EPSILON) {
    // Parallel to this pair of planes: inside them throughout, or never.
    if (origin.x < box.min.x || origin.x > box.max.x) {
      return null;
    }
  } else {
    const t1 = (box.min.x - origin.x) / direction.x;
    const t2 = (box.max.x - origin.x) / direction.x;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));

    if (near > far || far < 0) {
      return null;
    }
  }

  if (Math.abs(direction.y) < EPSILON) {
    if (origin.y < box.min.y || origin.y > box.max.y) {
      return null;
    }
  } else {
    const t1 = (box.min.y - origin.y) / direction.y;
    const t2 = (box.max.y - origin.y) / direction.y;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));

    if (near > far || far < 0) {
      return null;
    }
  }

  if (Math.abs(direction.z) < EPSILON) {
    if (origin.z < box.min.z || origin.z > box.max.z) {
      return null;
    }
  } else {
    const t1 = (box.min.z - origin.z) / direction.z;
    const t2 = (box.max.z - origin.z) / direction.z;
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

  for (const box of boxes) {
    const hit = rayEntersBox(from, direction, box);

    if (hit !== null && hit < length) {
      return false;
    }
  }

  return true;
}
