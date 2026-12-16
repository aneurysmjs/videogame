import { CAMERA_COLLISION } from '@/modules/game/lib/cameraCollision';
import type { Orbit } from '@/modules/game/lib/orbit';
import { PLAYER_SIZE } from '@/modules/game/lib/physics';
import type { Fields } from '@/modules/game/lib/tuning';

/**
 * How the camera is set up behind the player, as numbers: where it sits and what it looks at, how
 * far up and down the mouse tilts it, how closely it follows her, when a drone in its way fades,
 * and how hard a blast shakes it. They are content (`content/camera.json`), fitted in the workbench's Camera tab.
 * The rules that use them (`lib/mouse.ts`, `lib/orbit.ts`) and the engine take them as arguments.
 *
 * Angles are in degrees here, as a person sets them; the orbit's own are radians (`orbitOf`).
 */
export interface CameraSettings {
  /**
   * How far it sits from the point it orbits. Always: there is no zoom, and only a block in its
   * way brings it nearer.
   */
  distance: number;
  /**
   * Its height angle above that point at the normal view, where a game starts: 0 is level, 90
   * overhead. The mouse tilts it from there.
   */
  tilt: number;
  /**
   * How high above the player's feet the point it orbits, and looks at, is. At the top of her
   * head she stands in the lower half of the view, and what she aims at is seen over her head.
   * Never higher than her collider (`PLAYER_SIZE`), so the point is never inside a block.
   */
  lookHeight: number;
  /** How wide it sees, top to bottom. */
  fieldOfView: number;
  /**
   * How far to her right it sits, over her shoulder, and the point it looks at with it: she stands
   * left of the middle of the view, and the crosshair in the middle is clear of her. 0 is right
   * behind her, the crosshair on her head.
   */
  shoulder: number;
  /**
   * Its tilt looking as far up as the mouse may take it. Below 0 it sits lower than her head and
   * looks up, so she can aim at what is above her; the floor brings it in.
   */
  tiltAtTop: number;
  /** Its tilt looking as far down as the mouse may take it: at the floor. */
  tiltAtBottom: number;
  /**
   * Degrees it turns for 100 pixels of mouse movement, across as up and down: how quickly the
   * mouse aims. Lower aims finer, higher turns round quicker.
   */
  mouseSpeed: number;
  /**
   * Seconds it trails her along the floor: she is `speed × trail` ahead of the point it looks at
   * on the move. 0 is locked to her. Short for a camera this near, or she runs off toward the
   * edge of the view.
   */
  trail: number;
  /**
   * Seconds it trails her up and down. Longer than `trail`, so a jump is seen as her leaving the
   * floor, not as the world dropping.
   */
  trailUp: number;
  /**
   * A drone is solid from this far off the camera, and fades out nearer. The camera sits among
   * the drones' routes, so one is always passing between it and her, as large on screen as she
   * is.
   */
  droneFadeStart: number;
  /** A drone is hidden at this distance from the camera and closer. */
  droneFadeEnd: number;
  /**
   * Degrees the view turns at most as a grenade bursts at her feet, shaking: less from one
   * further off, none from beyond three of its radii (`lib/shake.ts`). Only what is drawn shakes,
   * never the aim. 0: it never shakes.
   */
  shake: number;
}

/** Where the camera is put, apart from which way it faces: its tilt (degrees) and distance. */
export type CameraView = Pick<CameraSettings, 'tilt' | 'distance'>;

/**
 * The camera's settings, one row a number: the workbench's sliders are drawn from it and the
 * content schema (`infra/content.schema.ts`) is built from it, so the two can't disagree. Each
 * label and hint is a key of the studio's text (`src/modules/studio/locales/`), shown by
 * `SettingSlider`: only an admin's page carries it.
 *
 * The tilts stay inside what an orbit allows (`ORBIT_LIMITS`: never straight up or down), the
 * camera never sits near enough to fade her (only a block or the floor brings it that near), and
 * the point it looks at is never above her collider.
 */
export const CAMERA_FIELDS: Fields<CameraSettings> = [
  {
    key: 'distance',
    label: 'camera.distance.label',
    hint: 'camera.distance.hint',
    min: CAMERA_COLLISION.fadeStart,
    max: 20,
    step: 0.1,
    unit: 'm',
  },
  {
    key: 'tilt',
    label: 'camera.tilt.label',
    hint: 'camera.tilt.hint',
    min: 3,
    max: 77,
    step: 1,
    unit: '°',
  },
  {
    key: 'lookHeight',
    label: 'camera.lookHeight.label',
    hint: 'camera.lookHeight.hint',
    min: 0.8,
    max: PLAYER_SIZE.height,
    step: 0.05,
    unit: 'm',
  },
  {
    key: 'fieldOfView',
    label: 'camera.fieldOfView.label',
    hint: 'camera.fieldOfView.hint',
    min: 35,
    max: 90,
    step: 1,
    unit: '°',
  },
  {
    key: 'shoulder',
    label: 'camera.shoulder.label',
    hint: 'camera.shoulder.hint',
    min: 0,
    max: 1.5,
    step: 0.05,
    unit: 'm',
  },
  {
    key: 'tiltAtTop',
    label: 'camera.tiltAtTop.label',
    hint: 'camera.tiltAtTop.hint',
    min: -70,
    max: 77,
    step: 1,
    unit: '°',
  },
  {
    key: 'tiltAtBottom',
    label: 'camera.tiltAtBottom.label',
    hint: 'camera.tiltAtBottom.hint',
    min: 3,
    max: 77,
    step: 1,
    unit: '°',
  },
  {
    key: 'mouseSpeed',
    label: 'camera.mouseSpeed.label',
    hint: 'camera.mouseSpeed.hint',
    min: 4,
    max: 60,
    step: 1,
    unit: '°',
  },
  {
    key: 'trail',
    label: 'camera.trail.label',
    hint: 'camera.trail.hint',
    min: 0,
    max: 0.5,
    step: 0.01,
    unit: 's',
  },
  {
    key: 'trailUp',
    label: 'camera.trailUp.label',
    hint: 'camera.trailUp.hint',
    min: 0,
    max: 1,
    step: 0.01,
    unit: 's',
  },
  {
    key: 'droneFadeStart',
    label: 'camera.droneFadeStart.label',
    hint: 'camera.droneFadeStart.hint',
    min: 0,
    max: 8,
    step: 0.1,
    unit: 'm',
  },
  {
    key: 'droneFadeEnd',
    label: 'camera.droneFadeEnd.label',
    hint: 'camera.droneFadeEnd.hint',
    min: 0,
    max: 8,
    step: 0.1,
    unit: 'm',
  },
  {
    key: 'shake',
    label: 'camera.shake.label',
    hint: 'camera.shake.hint',
    min: 0,
    max: 6,
    step: 0.1,
    unit: '°',
  },
];

export function radians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/** The orbit at `view` (its tilt and distance), facing `yaw`: a game starts at its settings'. */
export function orbitOf({ tilt, distance }: CameraView, yaw = 0): Orbit {
  return { yaw, pitch: radians(tilt), distance };
}

/**
 * How much of the gap to the player the camera's focus closes in `dt` seconds when it trails her
 * by `trail` seconds: all of it with no trail. Frame-rate independent.
 */
export function catchUp(trail: number, dt: number): number {
  return trail <= 0 ? 1 : 1 - Math.exp(-dt / trail);
}

/** When a drone near the camera fades. */
export type DroneFade = Pick<CameraSettings, 'droneFadeStart' | 'droneFadeEnd'>;

/**
 * How solid to draw a drone this far from the camera: 1 from `droneFadeStart` out, 0 at
 * `droneFadeEnd` and closer, so one that flies between the camera and the player fades out
 * instead of filling the screen. With nothing to fade through (the start no further than the
 * end), it is there or it is not.
 */
export function droneOpacity(
  distance: number,
  { droneFadeStart, droneFadeEnd }: DroneFade,
): number {
  if (droneFadeStart <= droneFadeEnd) {
    return distance > droneFadeEnd ? 1 : 0;
  }

  return Math.max(0, Math.min(1, (distance - droneFadeEnd) / (droneFadeStart - droneFadeEnd)));
}

/**
 * What is wrong with `camera` that its rows can't see, each as a sentence that says what to fix
 * (English, like the content's other checks): its normal view is one the mouse may tilt it to,
 * and a drone has something to fade through.
 */
export function cameraProblems(camera: CameraSettings): string[] {
  const problems: string[] = [];
  const { tilt, tiltAtTop, tiltAtBottom } = camera;

  if (tilt < tiltAtTop || tilt > tiltAtBottom) {
    problems.push(
      `The camera's tilt (${tilt}°) is not between its tilt looking up (${tiltAtTop}°) and looking down (${tiltAtBottom}°): a game starts at it, and the mouse tilts it no further than those two.`,
    );
  }
  if (camera.droneFadeStart <= camera.droneFadeEnd) {
    problems.push(
      `A drone is solid from ${camera.droneFadeStart} m off the camera and hidden within ${camera.droneFadeEnd} m: it fades between the two, so the first is the further.`,
    );
  }

  return problems;
}
