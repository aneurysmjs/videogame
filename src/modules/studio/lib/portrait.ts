import type { Vec3 } from '@/modules/game/lib/level';

/**
 * How a character's portrait is framed (the loadout screen's showcase and cards, captured in the
 * workbench's Fit tab): his whole body, the same for everyone, worked out from his height alone,
 * so every portrait shows its character as large and as placed as the others. Pure: the Fit
 * preview draws it.
 */

/** A portrait's size, in pixels: tall (2:3), for his whole body. */
export const PORTRAIT_WIDTH = 512;
export const PORTRAIT_HEIGHT = 768;

/** The frame's bottom and top, as shares of his height: from under his feet to over his head. */
const FEET = -0.03;
const TOP = 1.05;
/** The lens, top to bottom, in degrees: long, so he is not stretched toward the edges. */
const FOV = 22;
/**
 * How far round from his front the camera is, in degrees: three-quarter, to his right (-x), the
 * side he holds his weapon on, so it shows across his body.
 */
const TURN = 30;

/** The camera a portrait is drawn with: where it is, the point it looks at, its lens (degrees). */
export interface PortraitView {
  eye: Vec3;
  target: Vec3;
  fov: number;
}

/**
 * The camera for the portrait of a character `height` tall, standing with his feet at the origin
 * and facing +z: level with the middle of the frame, as far off as fits him from under his feet
 * to over his head in the lens, three-quarter front. The frame is `PORTRAIT_WIDTH` by
 * `PORTRAIT_HEIGHT`.
 */
export function portraitView(height: number): PortraitView {
  const middle = ((TOP + FEET) / 2) * height;
  const distance = ((TOP - FEET) * height) / 2 / Math.tan(((FOV / 2) * Math.PI) / 180);
  const turn = (TURN * Math.PI) / 180;

  return {
    eye: { x: -distance * Math.sin(turn), y: middle, z: distance * Math.cos(turn) },
    target: { x: 0, y: middle, z: 0 },
    fov: FOV,
  };
}
