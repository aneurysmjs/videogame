import { headingFromCameraYaw, wrapAngle } from '@/modules/game/lib/orbit';
import type { MoveInput } from '@/modules/game/lib/physics';

/**
 * Character controls, third-person style: the camera's direction is where you are aiming.
 *
 * - The mouse turns the camera; A/D (or ←/→) turn it too, so the keyboard alone is enough.
 * - While any movement key is held, the character faces where the camera looks and walks
 *   relative to it: W forward, S back (slower), Q/E strafe.
 * - Standing still, the camera orbits freely and the character keeps its heading, so you can
 *   look around without turning.
 *
 * Pure: it turns keyboard intent plus the camera into a new aim, heading and world-space input.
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
} as const;

export function isMoving(intent: ControlIntent): boolean {
  return intent.forward !== 0 || intent.turn !== 0 || intent.strafe !== 0;
}

/** The new aim, and the input to hand the physics. */
export interface ControlStep extends Aim {
  move: MoveInput;
}

/** One step of control: the new aim, and the input to hand the physics. */
export function applyControls(intent: ControlIntent, aim: Aim, dt: number): ControlStep {
  // Turning right is clockwise seen from above: the same direction as moving the mouse right.
  const cameraYaw = wrapAngle(aim.cameraYaw - intent.turn * CONTROLS.turnSpeed * dt);
  // Moving means facing where you look; standing still keeps the heading you had.
  const heading = isMoving(intent) ? headingFromCameraYaw(cameraYaw) : aim.heading;

  const forward = intent.forward < 0 ? intent.forward * CONTROLS.backwardScale : intent.forward;

  // The heading's forward and right vectors on the ground plane.
  const forwardX = Math.sin(heading);
  const forwardZ = Math.cos(heading);
  const rightX = -Math.cos(heading);
  const rightZ = Math.sin(heading);

  return {
    cameraYaw,
    heading,
    move: {
      x: forwardX * forward + rightX * intent.strafe,
      z: forwardZ * forward + rightZ * intent.strafe,
      jump: intent.jump,
      // Face the heading even while backing up or strafing, rather than the direction of travel.
      facing: heading,
    },
  };
}
