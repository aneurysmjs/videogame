import type { Vec3 } from '@/modules/game/lib/level';

/**
 * Vector and rotation arithmetic on plain data, for the laser and the pieces it cuts. Everything
 * returns a new value; nothing is changed in place.
 */

/** A rotation, as a unit quaternion. */
export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const ZERO: Vec3 = { x: 0, y: 0, z: 0 };
export const UP: Vec3 = { x: 0, y: 1, z: 0 };
/** No rotation at all. */
export const UNTURNED: Quat = { x: 0, y: 0, z: 0, w: 1 };

/** `a + b · scale`. */
export function add(a: Vec3, b: Vec3, scale = 1): Vec3 {
  return { x: a.x + b.x * scale, y: a.y + b.y * scale, z: a.z + b.z * scale };
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale(v: Vec3, by: number): Vec3 {
  return { x: v.x * by, y: v.y * by, z: v.z * by };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

/** `v` at length 1, or `null` when it is too short to point anywhere. */
export function unit(v: Vec3): Vec3 | null {
  const size = length(v);

  return size < 1e-6 ? null : { x: v.x / size, y: v.y / size, z: v.z / size };
}

/** From `a` (`t` = 0) to `b` (`t` = 1). */
export function lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
}

/** `v` no longer than `max`. */
export function capped(v: Vec3, max: number): Vec3 {
  const size = length(v);

  return size > max ? scale(v, max / size) : v;
}

/** `v` turned by `q`. */
export function rotate(q: Quat, v: Vec3): Vec3 {
  // v + 2w(u × v) + 2u × (u × v), with u the quaternion's vector part.
  const u = { x: q.x, y: q.y, z: q.z };
  const once = cross(u, v);
  const twice = cross(u, once);

  return {
    x: v.x + 2 * (q.w * once.x + twice.x),
    y: v.y + 2 * (q.w * once.y + twice.y),
    z: v.z + 2 * (q.w * once.z + twice.z),
  };
}

/** `v` turned back by `q`: from the world into the frame `q` turns. */
export function unrotate(q: Quat, v: Vec3): Vec3 {
  return rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, v);
}

/**
 * From turn `a` (`t` = 0) to turn `b` (`t` = 1), the short way round: close enough to a steady turn
 * for the small turns of one step.
 */
export function turnBetween(a: Quat, b: Quat, t: number): Quat {
  const sign = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const x = a.x + (sign * b.x - a.x) * t;
  const y = a.y + (sign * b.y - a.y) * t;
  const z = a.z + (sign * b.z - a.z) * t;
  const w = a.w + (sign * b.w - a.w) * t;
  const size = Math.hypot(x, y, z, w);

  return { x: x / size, y: y / size, z: z / size, w: w / size };
}

/** How far apart two turns are, in radians. */
export function angleBetween(a: Quat, b: Quat): number {
  const cos = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);

  return 2 * Math.acos(Math.min(1, cos));
}

/** `q` after spinning at `spin` (radians per second about each world axis) for `dt` seconds. */
export function spun(q: Quat, spin: Vec3, dt: number): Quat {
  const half = dt / 2;
  const x = q.x + half * (spin.x * q.w + spin.y * q.z - spin.z * q.y);
  const y = q.y + half * (spin.y * q.w + spin.z * q.x - spin.x * q.z);
  const z = q.z + half * (spin.z * q.w + spin.x * q.y - spin.y * q.x);
  const w = q.w - half * (spin.x * q.x + spin.y * q.y + spin.z * q.z);
  const size = Math.hypot(x, y, z, w);

  return { x: x / size, y: y / size, z: z / size, w: w / size };
}

/**
 * The turn that points +z along `direction` (a unit vector), the shortest way round: how
 * something that flies nose first along +z in its own frame is turned in the world.
 */
export function facingAlong(direction: Vec3): Quat {
  // Half way between +z and `direction`; straight back, a half turn about y.
  const w = 1 + direction.z;

  if (w < 1e-9) {
    return { x: 0, y: 1, z: 0, w: 0 };
  }

  const size = Math.hypot(direction.y, direction.x, w);

  return { x: -direction.y / size, y: direction.x / size, z: 0, w: w / size };
}
