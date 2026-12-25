import { type CameraSettings, radians } from '@/modules/game/lib/camera';
import type { Vec3 } from '@/modules/game/lib/level';
import { type Orbit, wrapAngle } from '@/modules/game/lib/orbit';

/**
 * Looking through a weapon's scope, as pure functions: the right button held brings the weapon
 * up to her eye, the camera goes from over her shoulder to behind the scope (first person), and
 * the lens in the middle of the view shows what she aims at `zoom` times nearer, with the world
 * around it as it was. Let go, and it all goes back.
 *
 * **Only seen** (the owner's call, 2026-12-24): her shots, their spread and how she moves stay as
 * they are, and the rules never hear of it. The aim stays the ray through the middle of the view,
 * which is the middle of the lens. So nothing of it is in the game's state: the engine holds how far
 * up the scope is (`share`), on real time as the camera goes, and asks the rules only which weapon
 * is in her hand and whether it may be looked through (`scopeOf`, `lib/step/readouts.ts`).
 *
 * `share` goes from 0 (over her shoulder) to 1 (her eye at the scope) in the scope's `time`, and
 * back as fast. The camera and the weapon come up over all of it (`raisedAt`); the lens shows and
 * zooms in over its last part (`lensAt`), once the weapon is up to her eye.
 *
 * **What the crosshair is on stays under it**, going in and coming out: the camera's ray through
 * the middle of the view passes through the point it turns about (`sightPivot`), which moves from
 * over her shoulder to her eye, so the camera is turned as it moves (`turnToward`) until the ray
 * from where it ends up passes through what the crosshair was on as the scope began to move.
 */

/** What makes a weapon one she can look through (`WeaponDefinition.scope`): only hers. */
export interface ScopeTuning {
  /** How many times nearer the lens shows what she aims at: 4 shows it 4 times as large. */
  zoom: number;
  /** Seconds to bring it up to her eye, and as many to put it back down. */
  time: number;
}

/** Every scope, by its weapon's id: only the weapons that have one. */
export type ScopeTunings = Record<string, ScopeTuning>;

export const SCOPE = {
  /**
   * The lens's radius, as a share of the view's height: the lens is about half the view tall, and
   * the weapon's rear shows under its eyepiece.
   */
  lens: 0.24,
  /**
   * How far the scope has come up (`share`) before the lens shows: the weapon comes up to her eye
   * first, then she looks through it.
   */
  lensFrom: 0.55,
  /** Metres her eye is under the point the camera looks at over her (its `lookHeight`). */
  eyeBelow: 0.12,
} as const;

export interface ScopeShareParams {
  /** Whether she looks through it now: the right button held, with a weapon that has a scope. */
  wanted: boolean;
  /** Real seconds since the last frame: the scope comes up as the camera goes, on real time. */
  real: number;
  /** Seconds it takes all the way, up or down (the scope's `time`). */
  time: number;
}

/**
 * How far up the scope is a frame on: toward 1 while she looks through it, toward 0 otherwise,
 * all the way in `time` seconds. With no time, at once.
 */
export function scopeShare(share: number, { wanted, real, time }: ScopeShareParams): number {
  const to = wanted ? 1 : 0;

  if (time <= 0) {
    return to;
  }

  const step = real / time;

  return wanted ? Math.min(to, share + step) : Math.max(to, share - step);
}

/** 0 at or below `from`, 1 at or above `to`, easing in and out between. */
function smooth(value: number, from: number, to: number): number {
  const t = Math.max(0, Math.min(1, (value - from) / (to - from)));

  return t * t * (3 - 2 * t);
}

/** How far the weapon and the camera have come up to her eye at `share`: eased, 0 to 1. */
export function raisedAt(share: number): number {
  return smooth(share, 0, 1);
}

/** How much the lens shows at `share`: none until the weapon is up (`SCOPE.lensFrom`), then all. */
export function lensAt(share: number): number {
  return smooth(share, SCOPE.lensFrom, 1);
}

/** How many times nearer the lens shows at `share`: from 1 as it starts to show, to `zoom`. */
export function zoomAt(zoom: number, share: number): number {
  return 1 + (zoom - 1) * lensAt(share);
}

/**
 * The field of view, in degrees top to bottom, that shows what `fieldOfView` does `zoom` times
 * larger: what the view would be, zoomed. What is in the lens is that view, cut to the lens, so an
 * angle round the aim is as many pixels in the lens as it would be in that view: the circle round
 * the crosshair and the spread (`spreadPixels`) are measured with it.
 */
export function zoomedFieldOfView(fieldOfView: number, zoom: number): number {
  return (2 * Math.atan(Math.tan(radians(fieldOfView) / 2) / zoom) * 180) / Math.PI;
}

/**
 * The field of view of the camera that draws the lens, square, in degrees: the zoomed view
 * (`zoomedFieldOfView`) cut to the lens, which is `lens` of the view's height in radius
 * (`SCOPE.lens`). Drawn on the lens, each of its pixels lands where the zoomed view would have it.
 */
export function lensFieldOfView(zoomed: number, lens: number = SCOPE.lens): number {
  return (2 * Math.atan(2 * lens * Math.tan(radians(zoomed) / 2)) * 180) / Math.PI;
}

/**
 * The share of its speed the mouse turns the camera at, the lens zoomed `zoom` times at `share`
 * (`zoomAt`): slower as it zooms, so the mouse moves what is in the lens as far over the screen
 * as it moved the view before.
 */
export function scopedAimSpeed(zoom: number, share: number): number {
  return 1 / zoomAt(zoom, share);
}

export interface SightPivotParams {
  /** Where she stands: her feet. */
  feet: Vec3;
  /** Which way the camera faces round her (`Orbit.yaw`): her right is its right. */
  yaw: number;
  /** How it is set up, over her shoulder. */
  lens: FollowLens;
  /** Metres to her right the weapon in her hand is held. */
  side: number;
  /** How far up the scope is: the camera's place at that share (`sightPlace`). */
  share: number;
}

/**
 * The point the camera turns about with the scope `share` of the way up, for her standing at
 * `feet`: over her shoulder at 0, her eye at the scope at 1. The ray through the middle of the
 * view, the aim, passes through it, whatever the camera's distance behind it. Where the camera
 * puts it once it has caught up with her (`engine/followCamera.ts`), as a block beside her does
 * not bring it in.
 */
export function sightPivot({ feet, yaw, lens, side, share }: SightPivotParams): Vec3 {
  const at = sightPlace(share, { lens, side });

  return {
    x: feet.x + Math.cos(yaw) * at.shoulder,
    y: feet.y + at.lookHeight,
    z: feet.z - Math.sin(yaw) * at.shoulder,
  };
}

/** How far to turn the camera: right round her (`Orbit.yaw`) and down (`Orbit.pitch`), radians. */
export interface OrbitTurn {
  yaw: number;
  pitch: number;
}

/** No turn. */
export const NO_TURN: OrbitTurn = { yaw: 0, pitch: 0 };

export interface TurnTowardParams {
  /** What the crosshair should be on. */
  point: Vec3;
  /** The point the camera turns about (`sightPivot`): its aim passes through it. */
  pivot: Vec3;
  /** How it is turned now. */
  orbit: Orbit;
}

/**
 * How far to turn a camera turned as `orbit` for its aim, through `pivot`, to pass through
 * `point`: the yaw the short way round. None for a point at the pivot itself.
 */
export function turnToward({ point, pivot, orbit }: TurnTowardParams): OrbitTurn {
  // The camera sits away from the pivot along `orbitOffset`, and looks the other way.
  const x = pivot.x - point.x;
  const y = pivot.y - point.y;
  const z = pivot.z - point.z;
  const far = Math.hypot(x, y, z);

  if (far < 1e-6) {
    return NO_TURN;
  }

  return {
    yaw: wrapAngle(Math.atan2(x, z) - orbit.yaw),
    pitch: Math.asin(y / far) - orbit.pitch,
  };
}

/**
 * How far along a move of the scope is, 0 to 1: from where it was raised (`raisedAt`) as it began
 * to move, `from`, to where it is going, `to` (1 up, 0 down), now that it is raised `raised`. All
 * of it for a move that has nowhere to go.
 */
export function moveProgress(from: number, to: number, raised: number): number {
  const span = to - from;

  return span === 0 ? 1 : Math.max(0, Math.min(1, (raised - from) / span));
}

/** What of the camera's settings it is placed with, over her shoulder. */
export type FollowLens = Pick<CameraSettings, 'shoulder' | 'lookHeight' | 'trail' | 'trailUp'>;

export interface SightPlaceParams {
  /** How it is set up, over her shoulder. */
  lens: FollowLens;
  /**
   * Metres to her right the weapon in her hand is held (its hold's `side`): her eye at the scope
   * is over it.
   */
  side: number;
}

/**
 * Where the camera is, between over her shoulder (`share` 0) and her eye at the scope (1): its
 * settings, and how much of its distance behind the point it turns about it keeps.
 */
export interface SightPlace extends FollowLens {
  /** The share of its distance it keeps: all of it over her shoulder, none at her eye. */
  keep: number;
}

/**
 * The camera `share` of the way up to her eye at the scope: it comes in from behind her to the
 * point it turns about, which moves from over her shoulder to over the weapon in her hand, and
 * down from over her head to her eye; and it follows her more closely as it comes, never behind
 * her at all at her eye (no trail), or her weapon would be ahead of it as she runs.
 */
export function sightPlace(share: number, { lens, side }: SightPlaceParams): SightPlace {
  const up = raisedAt(share);

  return {
    shoulder: lens.shoulder + (side - lens.shoulder) * up,
    lookHeight: lens.lookHeight - SCOPE.eyeBelow * up,
    trail: lens.trail * (1 - up),
    trailUp: lens.trailUp * (1 - up),
    keep: 1 - up,
  };
}
