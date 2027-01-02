import type { Vec3 } from '@/modules/game/lib/level';

/**
 * Where a player is between two of the server's ticks. One function for both who ask it: the page,
 * to draw the other player (`lib/online/interpolation.ts`), and the server, to work out where she
 * was drawn on another's screen (`lib/online/lookBack.ts`). Apart from both, so the two can't drift
 * apart: what the site alone runs is not in the `rules` hash, and this is.
 */
export const SLIDE = {
  /** A move between two ticks longer than this, in metres, is not slid: she was put there. */
  snapDistance: 3,
} as const;

/** Where she is between two places, and whether she jumped too far to slide between them. */
export interface Slid {
  position: Vec3;
  jumped: boolean;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
}

/** Whether `t` of the way from one tick to the next is nearer the first. */
export function nearerFirst(t: number): boolean {
  return t < 0.5;
}

/** `t` of the way from `from` to `to`: on the line between, or, too far apart, at the nearer. */
export function slide(from: Vec3, to: Vec3, t: number): Slid {
  const jumped = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) > SLIDE.snapDistance;

  return jumped
    ? { position: nearerFirst(t) ? from : to, jumped }
    : { position: lerpVec(from, to, t), jumped };
}
