import type { Vec3 } from '@/modules/game/lib/level';
import { headingFromCameraYaw, wrapAngle } from '@/modules/game/lib/orbit';
import type { MoveInput } from '@/modules/game/lib/physics';

/**
 * Character controls, third-person style: the camera's direction is where you are aiming.
 *
 * - The mouse turns the camera; A/D (or ←/→) turn it too, so the keyboard alone is enough.
 * - **The character faces what the pointer is over**, walking or standing: move the pointer and
 *   she turns to it, as in any third-person shooter. With no pointer over the game, that is what
 *   is in the middle of the view: the way the camera looks.
 * - She walks relative to the camera, wherever she faces: W forward, S back (slower), Q/E
 *   strafe.
 *
 * Pure: it turns keyboard intent plus the camera and the pointer into a new aim, heading and
 * world-space input.
 */

/** What the keys ask for, each axis in [-1, 1]. Positive is forward / turn right / strafe right. */
export interface ControlIntent {
  forward: number;
  turn: number;
  strafe: number;
  /** True only on the step the jump key was pressed. */
  jump: boolean;
}

export interface Aim {
  /** The camera's yaw (see `Orbit`): the direction the player is looking. */
  cameraYaw: number;
  /** The character's heading (`PlayerState.facing` convention: 0 faces +z). */
  heading: number;
}

export const CONTROLS = {
  /** Radians per second when turning with A/D: a half turn in about a second. */
  turnSpeed: 3,
  /** Walking backwards is slower, as in most games: it is for small corrections, not travel. */
  backwardScale: 0.6,
  /**
   * Metres over the floor between her and the point the pointer is over, below which she does
   * not turn to it: a point almost under her has no clear way to face.
   */
  nearestPoint: 0.5,
} as const;

export function isMoving(intent: ControlIntent): boolean {
  return intent.forward !== 0 || intent.turn !== 0 || intent.strafe !== 0;
}

/**
 * The heading from `from` to `to` over the floor, or `null` when `to` is nearly straight above or
 * below it (`CONTROLS.nearestPoint`).
 */
export function headingToward(from: Vec3, to: Vec3): number | null {
  const dx = to.x - from.x;
  const dz = to.z - from.z;

  return Math.hypot(dx, dz) < CONTROLS.nearestPoint ? null : Math.atan2(dx, dz);
}

/** The new aim, and the input to hand the physics. */
export interface ControlStep extends Aim {
  move: MoveInput;
}

export interface ApplyControlsParams {
  /** The camera and her heading, as the last step left them. */
  aim: Aim;
  /**
   * The heading toward what the pointer is over (`headingToward`), or `null` when there is none
   * to take (she is down, or it is almost under her). Without one, moving faces her where the
   * camera looks, and standing still keeps the heading she has.
   */
  pointing: number | null;
  dt: number;
}

/** One step of control: the new aim, and the input to hand the physics. */
export function applyControls(
  intent: ControlIntent,
  { aim, pointing, dt }: ApplyControlsParams,
): ControlStep {
  // Turning right is clockwise seen from above: the same direction as moving the mouse right.
  const cameraYaw = wrapAngle(aim.cameraYaw - intent.turn * CONTROLS.turnSpeed * dt);
  // Where the camera looks, along the floor: the way she walks.
  const ahead = headingFromCameraYaw(cameraYaw);
  const heading = pointing ?? (isMoving(intent) ? ahead : aim.heading);

  const forward = intent.forward < 0 ? intent.forward * CONTROLS.backwardScale : intent.forward;

  // The camera's forward and right vectors on the ground plane.
  const forwardX = Math.sin(ahead);
  const forwardZ = Math.cos(ahead);
  const rightX = -Math.cos(ahead);
  const rightZ = Math.sin(ahead);

  return {
    cameraYaw,
    heading,
    move: {
      x: forwardX * forward + rightX * intent.strafe,
      z: forwardZ * forward + rightZ * intent.strafe,
      jump: intent.jump,
      // Face the pointer even while backing up or strafing, rather than the direction of travel.
      facing: heading,
    },
  };
}
