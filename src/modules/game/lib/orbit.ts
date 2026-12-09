import type { Vec3 } from '@/modules/game/lib/level';

/**
 * The third-person camera as plain math: where it sits around the player and how the mouse turns
 * it. No three.js, so it is unit-testable like the physics.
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
  sensitivity: 0.005,
  /** Distance per pixel of wheel scroll. */
  zoomSpeed: 0.01,
} as const;

export const DEFAULT_ORBIT: Orbit = { yaw: 0, pitch: 0.4, distance: 9 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** An angle in (-π, π], so angles never grow without bound and differences go the short way. */
export function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** The character heading that looks the same way as a camera at `yaw` (`facing` convention). */
export function headingFromCameraYaw(yaw: number): number {
  return wrapAngle(yaw + Math.PI);
}

/** The camera yaw that sits directly behind a character facing `heading`. */
export function cameraYawBehind(heading: number): number {
  return wrapAngle(heading + Math.PI);
}

/** Apply mouse movement: moving right turns the view right, moving up looks up (not inverted). */
export function look(orbit: Orbit, movementX: number, movementY: number): Orbit {
  return {
    ...orbit,
    yaw: wrapAngle(orbit.yaw - movementX * ORBIT_LIMITS.sensitivity),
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
