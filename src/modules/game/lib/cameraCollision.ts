import type { Box, Vec3 } from '@/modules/game/lib/level';
import { rayEntersBox } from '@/modules/game/lib/ray';

/**
 * Keeps the camera from passing through blocks and the floor: if a block sits between the
 * character and where the camera wants to be, the camera moves in front of it, and looking up it
 * comes in rather than sink below the floor. Pure: rays against boxes and the floor (y = 0).
 */

export const CAMERA_COLLISION = {
  /** Space kept between the camera and a block, so the near plane doesn't clip into it. */
  padding: 0.3,
  /**
   * The camera's least height over the floor. Looking up it sits below her head, behind her, and
   * comes in along its line rather than go lower.
   */
  floorClearance: 0.25,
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

export interface ClearDistanceParams {
  focus: Vec3;
  direction: Vec3;
  wanted: number;
  boxes: readonly Box[];
}

/**
 * How far the camera can sit from `focus` along `direction` (unit vector, from the character
 * toward the camera) without a block in between, nor lower than `floorClearance`, capped at
 * `wanted`.
 */
export function clearDistance(params: ClearDistanceParams): number {
  return Math.max(CAMERA_COLLISION.minDistance, roomBefore(params));
}

/**
 * How far over her shoulder the camera can turn about: from `focus` along `direction` (her right,
 * as the camera faces), capped at `wanted`, short of any block there. Unlike the camera's
 * distance it goes down to 0: beside a wall it turns about her head, as with no shoulder at all.
 */
export function clearShoulder(params: ClearDistanceParams): number {
  return Math.max(0, roomBefore(params));
}

/**
 * How far along the ray there is room: `padding` short of the first block, no lower than
 * `floorClearance` over the floor, at most `wanted`.
 */
function roomBefore({ focus, direction, wanted, boxes }: ClearDistanceParams): number {
  let clear = wanted;

  if (direction.y < 0) {
    clear = Math.min(clear, (focus.y - CAMERA_COLLISION.floorClearance) / -direction.y);
  }

  for (const box of boxes) {
    const hit = rayEntersBox(focus, direction, box);

    if (hit !== null && hit < clear + CAMERA_COLLISION.padding) {
      clear = hit - CAMERA_COLLISION.padding;
    }
  }

  return Math.min(wanted, clear);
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
