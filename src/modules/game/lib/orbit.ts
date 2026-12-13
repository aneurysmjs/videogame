import type { Vec3 } from '@/modules/game/lib/level';

/**
 * The third-person camera as plain math: where it sits around the player and how the mouse turns
 * it. No three.js, so it is unit-testable like the physics.
 *
 * - `yaw` turns around the player (radians). At 0 the camera is on the +z side, looking down -z.
 * - `pitch` is the camera's height angle above the player (radians). 0 is level, π/2 overhead.
 * - `distance` is how far it sits from the point it orbits (`CameraSettings.lookHeight` above
 *   her feet: the top of her head). Nothing a player does changes it: there is no zoom.
 *
 * Where it sits is the camera's settings (`lib/camera.ts`, content): `orbitOf` gives the orbit
 * at a tilt and a distance.
 */
export interface Orbit {
  yaw: number;
  pitch: number;
  distance: number;
}

export const ORBIT_LIMITS = {
  /**
   * Never straight up or straight down (yaw would flip). Below 0 the camera is lower than her
   * head, behind her, looking up: the floor brings it in (`lib/cameraCollision.ts`).
   */
  minPitch: -1.25,
  maxPitch: 1.35,
} as const;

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

/**
 * Turn the view `right` radians to the right and `down` radians further down (negative: left,
 * up), as the mouse does moved right or down (not inverted). It stays between level and overhead.
 */
export function look(orbit: Orbit, right: number, down: number): Orbit {
  return {
    ...orbit,
    yaw: wrapAngle(orbit.yaw - right),
    pitch: clamp(orbit.pitch + down, ORBIT_LIMITS.minPitch, ORBIT_LIMITS.maxPitch),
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
