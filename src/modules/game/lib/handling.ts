import { chance } from '@/modules/game/lib/hash';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Shot } from '@/modules/game/lib/shooting';
import { add, cross, length, scale, sub, UP, unit } from '@/modules/game/lib/vec3';

/**
 * How a weapon handles as she fires it (phase 9 of the owner's weapon spec), as pure functions:
 * where its shots go of what the crosshair asks. Unlike its seen recoil (`lib/recoil.ts`), this is
 * the rules': it moves where her shots land.
 *
 * - **Recoil**: each shot turns her aim up by `vertical` and left or right by a roll of up to
 *   `horizontal`, added up in her weapon's record (`Handling`, `WeaponState.handling`). The next
 *   shot's aim ray is turned by it before the crosshair's point is found (`turnAim`), so the
 *   first shot goes to the crosshair, and a burst held climbs and wanders. Her mouse, the camera
 *   and the aim ray stay where she put them: pulling the mouse down against the climb keeps the
 *   shots on, as the offset is added to wherever she aims.
 * - **Spread**: each shot leaves within a cone round its line from the muzzle to that point
 *   (`spreadShot`), evenly over its disc, as wide as `coneOf` says: the weapon's `spread`, what its
 *   firing has added (`bloom` a shot, `maxBloom` at most), more as she moves (`moving` at her full
 *   speed) and in the air (`jumping`).
 * - **Recovery**: the offset and what firing added to the spread come back at `recovery` degrees a
 *   second (`recover`), counted by the record's `update`, only once the weapon has stopped firing
 *   (its cooldown out): nothing recovers in the middle of a burst.
 *
 * Every roll is a hash of the game's seed and a count kept in the state (`chance`), never
 * `Math.random()`, so a game replays the same. Nothing here reads what is drawn: the view is
 * turned by the record's offset to show it, and never the other way round.
 */

/** How a weapon handles as she fires it: all in degrees, but `recovery`. */
export interface HandlingTuning {
  /** Degrees: how far off its line her first shot may go, standing still (the cone's half-angle). */
  spread: number;
  /** Degrees each shot adds to the spread, until it comes back. */
  bloom: number;
  /** Degrees at most that firing adds to the spread. */
  maxBloom: number;
  /** Degrees added to the spread at her full speed over the floor, less as she goes slower. */
  moving: number;
  /** Degrees added to the spread while she is off the ground. */
  jumping: number;
  /** Degrees each shot turns her aim up. */
  vertical: number;
  /** Degrees each shot turns her aim left or right at most, which way and how far rolled. */
  horizontal: number;
  /** Degrees a second her aim and the spread come back, once the weapon has stopped firing. */
  recovery: number;
}

/** Every weapon's handling, by its id: only the weapons that have one. */
export type HandlingTunings = Record<string, HandlingTuning>;

/**
 * How far a weapon's firing has thrown her aim off, in degrees: the recoil's offset from the
 * crosshair (`up`, `right`: negative is down, left) and what it has added to the spread
 * (`bloom`). `null` in a record: settled.
 */
export interface Handling {
  up: number;
  right: number;
  bloom: number;
}

/** How far an aim is turned: degrees up, then degrees right. */
export type AimTurn = Pick<Handling, 'up' | 'right'>;

/**
 * Counted a step at a time, an offset would stop a hair short of none: what is within a millionth
 * of a degree of it is none, as for a cooldown (`countDown`).
 */
const NEAR = 1e-6;

const radians = (degrees: number) => (degrees * Math.PI) / 180;

export interface ClimbParams {
  tuning: HandlingTuning;
  /** What the horizontal kick is rolled from: the same numbers, the same kick. */
  roll: readonly number[];
}

/**
 * `handling` after a shot: her aim turned up by `vertical` and left or right by a roll of up to
 * `horizontal`, and the spread grown by `bloom` (to `maxBloom` at most). `null` if it is still
 * settled (a weapon that neither kicks nor spreads more).
 */
export function climb(handling: Handling | null, { tuning, roll }: ClimbParams): Handling | null {
  const was = handling ?? { up: 0, right: 0, bloom: 0 };
  const next: Handling = {
    up: was.up + tuning.vertical,
    right: was.right + tuning.horizontal * (2 * chance(roll) - 1),
    bloom: Math.max(was.bloom, Math.min(tuning.maxBloom, was.bloom + tuning.bloom)),
  };

  return next.up === 0 && next.right === 0 && next.bloom === 0 ? null : next;
}

export interface RecoverParams {
  tuning: HandlingTuning;
  dt: number;
}

/**
 * `handling` `dt` seconds on, once its weapon has stopped firing: its offset straight back toward
 * the crosshair and its spread back toward the weapon's own, each by `recovery` degrees a second.
 * `null` once both are back; the very same `null` when it was settled.
 */
export function recover(handling: Handling | null, { tuning, dt }: RecoverParams): Handling | null {
  if (handling === null) {
    return null;
  }

  const back = tuning.recovery * dt;
  const off = Math.hypot(handling.up, handling.right);
  const share = off - back <= NEAR ? 0 : (off - back) / off;
  const bloom = handling.bloom - back <= NEAR ? 0 : handling.bloom - back;

  return share === 0 && bloom === 0
    ? null
    : { up: handling.up * share, right: handling.right * share, bloom };
}

/** Her speed over the floor as a share of her full `speed`: 0 standing, 1 at a run or faster. */
export function movingShare(velocity: Vec3, speed: number): number {
  return speed > 0 ? Math.min(1, Math.hypot(velocity.x, velocity.z) / speed) : 0;
}

export interface ConeParams {
  tuning: HandlingTuning;
  /** What her firing has thrown off (`null`: settled). */
  handling: Handling | null;
  /** Her speed over the floor as a share of her full speed (`movingShare`). */
  moving: number;
  /** She is off the ground. */
  airborne: boolean;
}

/**
 * Degrees a shot fired now may go off its line (the cone's half-angle): the weapon's spread, what
 * its firing added, and more as she moves and while she is in the air.
 */
export function coneOf({ tuning, handling, moving, airborne }: ConeParams): number {
  return (
    tuning.spread +
    (handling?.bloom ?? 0) +
    tuning.moving * Math.min(1, Math.max(0, moving)) +
    (airborne ? tuning.jumping : 0)
  );
}

/**
 * `direction` turned `up` degrees, then `right`, as a camera looking along it (with no roll) is
 * turned: about its right first (its pitch), then about its own up as that left it (its yaw). The
 * view is turned so (`createGame`'s `seen`: `rotateX(up)`, then `rotateY(-right)`), so the middle
 * of what is drawn is where the turned ray goes. Straight up or down, it is not turned.
 */
export function turnAim(direction: Vec3, { up, right }: AimTurn): Vec3 {
  if (up === 0 && right === 0) {
    return direction;
  }

  const across = unit(cross(direction, UP));
  if (!across) {
    return direction;
  }

  const over = cross(across, direction);
  const pitch = radians(up);
  const yaw = radians(right);
  const pitched = add(scale(direction, Math.cos(pitch)), over, Math.sin(pitch));

  return unit(add(scale(pitched, Math.cos(yaw)), across, Math.sin(yaw))) ?? direction;
}

export interface SpreadShotParams {
  /** Degrees: the cone's half-angle (`coneOf`). */
  cone: number;
  /** What the shot's place in the cone is rolled from: the same numbers, the same place. */
  roll: readonly number[];
}

/**
 * `shot` sent somewhere within a cone of `cone` degrees round its line, from its origin as far as
 * its target was: evenly over the cone's disc, as rolled. Not turned with no cone, nor when its
 * target is at its origin.
 */
export function spreadShot(shot: Shot, { cone, roll }: SpreadShotParams): Shot {
  const toward = sub(shot.target, shot.origin);
  const along = unit(toward);
  if (cone <= 0 || !along) {
    return shot;
  }

  // Square to the line: across it (or, along the vertical, across the world), and over it.
  const across = unit(cross(along, UP)) ?? { x: 1, y: 0, z: 0 };
  const over = cross(across, along);
  // Evenly over the disc: as far out as the square root of a roll, round as another.
  const off = radians(cone) * Math.sqrt(chance([...roll, 1]));
  const round = 2 * Math.PI * chance([...roll, 2]);
  const aside = add(scale(across, Math.cos(round)), over, Math.sin(round));
  const direction = add(scale(along, Math.cos(off)), aside, Math.sin(off));

  return { origin: shot.origin, target: add(shot.origin, direction, length(toward)) };
}

/**
 * The turn drawn `alpha` of the way from one step's (`from`) to the next's (`to`), so the view
 * eases between steps as the bodies do: `null` for none at either end.
 */
export function aimTurnAt(from: AimTurn | null, to: AimTurn | null, alpha: number): AimTurn {
  const a = from ?? { up: 0, right: 0 };
  const b = to ?? { up: 0, right: 0 };

  return { up: a.up + (b.up - a.up) * alpha, right: a.right + (b.right - a.right) * alpha };
}

export interface SpreadPixelsParams {
  /** Degrees: the cone's half-angle (`coneOf`). */
  cone: number;
  /** Degrees: the view's field of view, top to bottom. */
  fieldOfView: number;
  /** Pixels: how tall the view is. */
  height: number;
}

/**
 * How far from the middle of the view the edge of a cone of `cone` degrees is drawn, in pixels:
 * what the crosshair opens to. 0 with no cone.
 */
export function spreadPixels({ cone, fieldOfView, height }: SpreadPixelsParams): number {
  if (cone <= 0 || fieldOfView <= 0 || height <= 0) {
    return 0;
  }

  return ((height / 2) * Math.tan(radians(cone))) / Math.tan(radians(fieldOfView / 2));
}
