import type { Vec3 } from '@/modules/game/lib/level';
import type { MoveInput } from '@/modules/game/lib/physics';

/**
 * The third-person camera as plain math: where it sits around the player, how the mouse turns it,
 * and how "forward" follows it. No three.js, so it is unit-testable like the physics.
 *
 * - `yaw` turns around the player (radians). At 0 the camera is on the +z side, looking down -z.
 * - `pitch` is the camera's height angle above the player (radians). 0 is level, π/2 overhead.
 */
export interface Orbit {
  yaw: number;
  pitch: number;
  distance: number;
}

export const ORBIT_LIMITS = {
  /** Never quite level (the camera would graze the floor), never straight down (yaw would flip). */
  minPitch: 0.05,
  maxPitch: 1.35,
  minDistance: 4,
  maxDistance: 16,
  /** Radians per pixel of mouse movement. */
  sensitivity: 0.0025,
  /** Distance per pixel of wheel scroll. */
  zoomSpeed: 0.01,
} as const;

export const DEFAULT_ORBIT: Orbit = { yaw: 0, pitch: 0.5, distance: 10 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Apply mouse movement: moving right turns the view right, moving up looks up (not inverted).
 * Yaw is kept in (-π, π] so it never grows without bound over a long session.
 */
export function look(orbit: Orbit, movementX: number, movementY: number): Orbit {
  const yaw = orbit.yaw - movementX * ORBIT_LIMITS.sensitivity;

  return {
    ...orbit,
    yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
    pitch: clamp(
      orbit.pitch + movementY * ORBIT_LIMITS.sensitivity,
      ORBIT_LIMITS.minPitch,
      ORBIT_LIMITS.maxPitch,
    ),
  };
}

/** Apply a wheel scroll: scrolling down (positive `deltaY`) pulls the camera back. */
export function zoom(orbit: Orbit, deltaY: number): Orbit {
  return {
    ...orbit,
    distance: clamp(
      orbit.distance + deltaY * ORBIT_LIMITS.zoomSpeed,
      ORBIT_LIMITS.minDistance,
      ORBIT_LIMITS.maxDistance,
    ),
  };
}

/** The camera's position relative to the point it orbits. */
export function orbitOffset({ yaw, pitch, distance }: Orbit): Vec3 {
  const horizontal = Math.cos(pitch) * distance;

  return {
    x: Math.sin(yaw) * horizontal,
    y: Math.sin(pitch) * distance,
    z: Math.cos(yaw) * horizontal,
  };
}

/**
 * Turn camera-relative intent (x = right, z = toward the camera, as the keyboard reports it) into
 * world axes for the physics. "Forward" is always where the camera looks, whichever way it faces.
 */
export function cameraRelative(input: MoveInput, yaw: number): MoveInput {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);

  return {
    ...input,
    x: input.x * cos + input.z * sin,
    z: -input.x * sin + input.z * cos,
  };
}
