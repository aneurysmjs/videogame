import { characterTuningOf } from '@/modules/game/lib/character';
import type { Target } from '@/modules/game/lib/enemies';
import {
  coneOf,
  type Handling,
  type HandlingTuning,
  movingShare,
} from '@/modules/game/lib/handling';
import { castRay } from '@/modules/game/lib/hitscan';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import type { PlayerState } from '@/modules/game/lib/physics';
import type { RocketBallistics } from '@/modules/game/lib/rockets';
import { sightedTarget } from '@/modules/game/lib/rocketSight';
import { aimPoint, muzzleFor, type Shot, weaponPoseFor } from '@/modules/game/lib/shooting';
import type { AimRay } from '@/modules/game/lib/step/input';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import { add, dot, sub } from '@/modules/game/lib/vec3';
import type { Hold } from '@/modules/game/lib/weapon';

/**
 * Where her weapon's shot goes, from the crosshair's ray: the shot a gun fires (`aimShot`), and
 * what her launcher makes of it (`sightedShot`, allowing for the drop; `rocketShot`, never from
 * inside a wall), and how far off its line a shot may go as she is now (`coneNow`). Geometry
 * only: what fires, and when, is the weapon's part (`step/parts/weapon.ts`).
 */

export interface AimShotParams {
  aim: AimRay;
  level: Level;
  /** Where the player stands now, and how she holds her weapon. */
  feet: Vec3;
  hold: Hold;
  targets: readonly Target[];
}

/**
 * The shot the crosshair asks for: the aim ray finds what it points at beyond the character, and the
 * shot flies from her muzzle to that point.
 */
export function aimShot({ aim, level, feet, hold, targets }: AimShotParams): Shot {
  const target = aimPoint({
    origin: aim.origin,
    direction: aim.direction,
    level,
    minDistance: aim.near,
    targets,
  });

  return { origin: muzzleFor(feet, target, hold), target };
}

export interface RocketShotParams {
  /** The shot the crosshair asks of her launcher (`aimShot`): from its muzzle to the point. */
  shot: Shot;
  level: Level;
  /** Where she stands now, and how she holds her launcher. */
  feet: Vec3;
  hold: Hold;
  /** The enemies, as they stand now. */
  targets: readonly Target[];
  /** Half a rocket's length: its nose is that far ahead of it. */
  reach: number;
}

/**
 * Her rocket's shot, along her launcher: out from her shoulder through its muzzle, never back the
 * other way, and from no further out than the first thing between her shoulder and the rocket's
 * nose. Her launcher is long: up against a wall, the crosshair's point is nearer her shoulder than
 * its muzzle, which is in the wall or past it. A shot from there to the point went back past her,
 * and a rocket made there burst inside the wall, where its blast reached no one, or flew on from
 * its far side. Its nose put on what is in the way, it bursts there, her in its blast.
 */
export function rocketShot({ shot, level, feet, hold, targets, reach }: RocketShotParams): Shot {
  const { pivot, direction } = weaponPoseFor(feet, shot.target, hold);
  const inTheWay = castRay({
    origin: pivot,
    direction,
    far: hold.length + reach,
    blocks: level.blocks,
    targets,
  });

  if (!inTheWay && dot(sub(shot.target, shot.origin), direction) > 0) {
    return shot;
  }

  // Its nose on what is in the way (or, with nothing, at the muzzle), on along her launcher.
  const from = inTheWay ? add(pivot, direction, inTheWay.distance - reach) : shot.origin;

  return { origin: from, target: add(from, direction, 1) };
}

export interface SightedShotParams {
  /** The shot the crosshair asks of her launcher (`aimShot`): from its muzzle to the point. */
  shot: Shot;
  rocket: RocketBallistics;
  /** Where she stands now, and how she holds her launcher. */
  feet: Vec3;
  hold: Hold;
}

/**
 * Her launcher's shot, allowing for the drop as a rocketeer does: the tube pointed over the
 * crosshair's point by what the rocket falls on the way there (`sightedTarget`), so its path
 * comes down through it, and the rocket sent from the muzzle as the tube, so pointed, puts it.
 * The tube is drawn pointed there too (the step's `aim`).
 */
export function sightedShot({ shot, rocket, feet, hold }: SightedShotParams): Shot {
  // From the muzzle pointed at the point, then again from where the raised tube puts it: it
  // leaves along the tube, pointed at what that says.
  const raised = muzzleFor(feet, sightedTarget(rocket, shot), hold);
  const target = sightedTarget(rocket, { origin: raised, target: shot.target });

  return { origin: muzzleFor(feet, target, hold), target };
}

export interface ConeNowParams {
  /** How the weapon handles, as tuned now. */
  tuning: HandlingTuning;
  /** What its firing has thrown off, as its record has it. */
  handling: Handling | null;
  /** Her, as she goes now: how fast over the floor, and whether on it. */
  player: PlayerState;
}

/**
 * Degrees a shot fired now may go off its line (`coneOf`): the weapon's spread, what its firing
 * added, and more as she goes (her speed over the floor, as a share of her full speed) and while
 * she is off the ground. The one cone for the shot and for what the crosshair opens to.
 */
export function coneNow(setup: GameSetup, { tuning, handling, player }: ConeNowParams): number {
  return coneOf({
    tuning,
    handling,
    moving: movingShare(player.velocity, characterTuningOf(setup).speed),
    airborne: !player.grounded,
  });
}
