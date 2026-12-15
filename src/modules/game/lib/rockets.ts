import type { Target } from '@/modules/game/lib/enemies';
import type { FragmentSpec } from '@/modules/game/lib/fragments';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { MOVEMENT } from '@/modules/game/lib/physics';
import { clearLine } from '@/modules/game/lib/ray';
import { type Shot, sweepProjectile } from '@/modules/game/lib/shooting';
import { add, dot, length, sub, unit } from '@/modules/game/lib/vec3';

/**
 * Rockets, as plain data plus pure functions: a launcher's shots. A rocket flies straight at its
 * weapon's speed and bursts where it hits something (a block, the floor, someone) or at its
 * weapon's range. The blast hurts everyone within its radius that nothing shields from it, the
 * one who fired it included, less the further they are from it, and throws the pieces of what
 * was cut. The laser cuts a rocket in flight: then nothing bursts.
 */

/**
 * What a blast does: how far it reaches, what it takes off those in it, and how hard it throws
 * them and the pieces. A rocket's and a grenade's are the same blast (`blastWounds`).
 */
export interface BlastTuning {
  /** Metres from the burst the blast reaches. */
  blastRadius: number;
  /**
   * Health the blast takes at its centre, of the player's 100. An enemy takes it in hits: one
   * for every `ROCKET.hitWorth`.
   */
  blastDamage: number;
  /** The share of it left at the blast's edge: it falls off evenly from the centre to there. */
  edgeDamage: number;
  /** How fast the blast throws the pieces at its centre, metres a second. */
  blastPush: number;
  /**
   * How fast the blast throws the player at its centre, metres a second: away from it over the
   * floor, falling off to the edge as its damage does. 0: it throws nobody.
   */
  knockback: number;
}

/**
 * What makes a weapon a launcher, and what its rockets do (the defaults of
 * `Tuning.launchers[id]`): how often it fires, how far a rocket goes, and its blast.
 */
export interface LauncherTuning extends BlastTuning {
  /** Seconds after a rocket before the next can go, whoever holds it. */
  cooldown: number;
  /** Metres a rocket flies before it bursts on its own. */
  range: number;
}

/** Every launcher's settings, by its weapon's id. */
export type LauncherTunings = Record<string, LauncherTuning>;

export const ROCKET = {
  /** The player as a rocket's target: enemies are their own ids, from 0. */
  player: -1,
  /** How long a blast is drawn, seconds. */
  blastLifetime: 0.7,
  /**
   * A burst is put back this far from what the rocket hit, along its way: the far side of a wall
   * it hits stays shielded, and the near side is not.
   */
  standOff: 0.15,
  /** A hit on an enemy is worth this much of a blast's damage (a soldier's three: 75). */
  hitWorth: 25,
  /** Cut in two, the half with the motor burns on for this long, pushing at this (m/s²). */
  burn: 0.5,
  thrust: 25,
} as const;

/** Who fired a rocket: `ROCKET.player`, or an enemy's id. */
export type Shooter = number;

export interface Rocket {
  id: number;
  /** Where its middle is. */
  position: Vec3;
  /** Metres a second, nose first; constant. */
  velocity: Vec3;
  /** Metres flown so far. */
  flown: number;
  /** The weapon that fired it: what it does when it bursts. */
  weapon: string;
  /** Who fired it: its own rocket never hits them (its blast still can). */
  by: Shooter;
  /** Half its length: nothing of it is further than this from its middle. */
  reach: number;
}

/** A blast going off, kept a moment to be drawn. */
export interface Blast {
  id: number;
  at: Vec3;
  radius: number;
  /** The weapon whose rocket it was: how it looks. */
  weapon: string;
  age: number;
}

/** The rockets in flight, and the blasts going off: a rocket's, or a grenade's (`addBlast`). */
export interface Rockets {
  flying: readonly Rocket[];
  blasts: readonly Blast[];
  nextId: number;
}

export const NO_ROCKETS: Rockets = { flying: [], blasts: [], nextId: 1 };

export interface FireRocketParams {
  shot: Shot;
  /** Its weapon's speed. */
  speed: number;
  weapon: string;
  by: Shooter;
  /** Half its length. */
  reach: number;
}

/** A rocket sent from `shot.origin` toward `shot.target`: none when the two are one point. */
export function fireRocket(
  state: Rockets,
  { shot, speed, weapon, by, reach }: FireRocketParams,
): Rockets {
  const direction = unit(sub(shot.target, shot.origin));

  if (!direction) {
    return state;
  }

  const rocket: Rocket = {
    id: state.nextId,
    position: shot.origin,
    velocity: { x: direction.x * speed, y: direction.y * speed, z: direction.z * speed },
    flown: 0,
    weapon,
    by,
    reach,
  };

  return { ...state, flying: [...state.flying, rocket], nextId: state.nextId + 1 };
}

/**
 * A rocket or a grenade that burst this step: where, whose (the weapon that fired it says what
 * its blast does), and who it hit square, if anyone.
 */
export interface Burst {
  at: Vec3;
  weapon: string;
  by: Shooter;
  /** The target it hit (`ROCKET.player`, or an enemy's id), or `null`: a block, the floor, its range. */
  struck: number | null;
}

export interface StepRocketsParams {
  level: Colliders;
  dt: number;
  /** Who can be hit: the player as `ROCKET.player`, the enemies by id. */
  targets: readonly Target[];
  /** Every launcher's settings, by its weapon's id: how far its rockets go, how far a blast reaches. */
  launchers: Readonly<LauncherTunings>;
}

/** The rockets after a step, and those that burst in it. */
export interface RocketsStep {
  state: Rockets;
  bursts: Burst[];
}

/**
 * One fixed step of flight: blasts age, and each rocket flies on, its nose swept against the
 * blocks, the floor and the targets (never the one who fired it), and bursts at the first it
 * meets, or where its range runs out. A burst against something is put back off it
 * (`ROCKET.standOff`).
 */
export function stepRockets(
  state: Rockets,
  { level, dt, targets, launchers }: StepRocketsParams,
): RocketsStep {
  let { nextId } = state;
  const blasts: Blast[] = state.blasts
    .map((blast) => ({ ...blast, age: blast.age + dt }))
    .filter((blast) => blast.age < ROCKET.blastLifetime);
  const flying: Rocket[] = [];
  const bursts: Burst[] = [];

  for (const rocket of state.flying) {
    const speed = length(rocket.velocity);
    const launcher = launchers[rocket.weapon];
    const range = launcher?.range ?? 0;
    const left = Math.max(0, range - rocket.flown);
    // It goes no further than its range this step.
    const time = speed > 0 ? Math.min(dt, left / speed) : 0;
    const direction = unit(rocket.velocity);
    // Its nose meets things first: swept from there, it never goes half its length into a wall.
    const nose = add(rocket.position, direction ?? { x: 0, y: 0, z: 0 }, rocket.reach);
    const hit = sweepProjectile(
      { position: nose, velocity: rocket.velocity },
      { level, targets: targets.filter(({ id }) => id !== rocket.by), dt: time },
    );

    if (hit || time < dt || !direction) {
      const at = hit
        ? add(hit.position, direction ?? { x: 0, y: 0, z: 0 }, -ROCKET.standOff)
        : add(rocket.position, rocket.velocity, time);
      bursts.push({ at, weapon: rocket.weapon, by: rocket.by, struck: hit?.target ?? null });
      blasts.push({
        id: nextId++,
        at,
        radius: launcher?.blastRadius ?? 0,
        weapon: rocket.weapon,
        age: 0,
      });
      continue;
    }

    flying.push({
      ...rocket,
      position: add(rocket.position, rocket.velocity, dt),
      flown: rocket.flown + speed * dt,
    });
  }

  return { state: { ...state, flying, blasts, nextId }, bursts };
}

/** The point of `box` nearest `point`. */
function nearestIn({ min, max }: Box, point: Vec3): Vec3 {
  return {
    x: Math.min(max.x, Math.max(min.x, point.x)),
    y: Math.min(max.y, Math.max(min.y, point.y)),
    z: Math.min(max.z, Math.max(min.z, point.z)),
  };
}

/** The middle of `box`. */
function middleOf({ min, max }: Box): Vec3 {
  return { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
}

/** Someone a blast can reach, what it takes off them, and how it throws them. */
export interface Wound {
  /** The target's id: `ROCKET.player`, or an enemy's. */
  id: number;
  /** Health, of the player's 100. */
  damage: number;
  /**
   * Metres a second it adds to their velocity: away from the blast over the floor (none from one
   * right under or over them), and up off it by `MOVEMENT.knockLift`, both as much of it as
   * reaches them. The player is thrown (`knock`), an enemy over the floor only (`throwEnemies`).
   */
  knock: Vec3;
}

export interface AddBlastParams {
  at: Vec3;
  radius: number;
  /** The weapon whose blast it is: how it looks. */
  weapon: string;
}

/** A blast going off at `at` now, to be drawn: a grenade's, which `stepRockets` does not make. */
export function addBlast(state: Rockets, { at, radius, weapon }: AddBlastParams): Rockets {
  return {
    ...state,
    blasts: [...state.blasts, { id: state.nextId, at, radius, weapon, age: 0 }],
    nextId: state.nextId + 1,
  };
}

export interface BlastWoundsParams {
  at: Vec3;
  blast: BlastTuning;
  /** Everyone there is to hurt, as targets. */
  targets: readonly Target[];
  /** What shields them from it. */
  blocks: readonly Box[];
}

/**
 * What a blast at `at` does to each target within its radius: takes `blastDamage` at the centre,
 * less evenly to `edgeDamage` of it at the edge, measured to the nearest of their box, and throws
 * them as hard as it hurts them (`knockback` at the centre). A block between the blast and their
 * middle shields them from both.
 */
export function blastWounds({ at, blast, targets, blocks }: BlastWoundsParams): Wound[] {
  const { blastRadius, blastDamage, edgeDamage, knockback } = blast;

  return targets.flatMap((target) => {
    const distance = length(sub(nearestIn(target, at), at));
    const middle = middleOf(target);

    if (distance > blastRadius || !clearLine(at, middle, blocks)) {
      return [];
    }

    const share = 1 - (1 - edgeDamage) * (blastRadius > 0 ? distance / blastRadius : 0);
    const away = unit({ x: middle.x - at.x, y: 0, z: middle.z - at.z });
    const throws = knockback * share;
    const knock = {
      x: away ? away.x * throws : 0,
      y: knockback > 0 ? MOVEMENT.knockLift * share : 0,
      z: away ? away.z * throws : 0,
    };

    return [{ id: target.id, damage: blastDamage * share, knock }];
  });
}

export interface BlastSafeParams {
  /** Where the rocket is meant to burst. */
  at: Vec3;
  launcher: BlastTuning;
  /** Who must not be in it: the shooter's own side, the shooter included. */
  friends: readonly Box[];
}

/** Whether a rocket bursting at `at` would leave every one of `friends` outside its blast. */
export function blastSafe({ at, launcher, friends }: BlastSafeParams): boolean {
  return friends.every((box) => length(sub(nearestIn(box, at), at)) > launcher.blastRadius);
}

/**
 * The pieces a cut rocket leaves, the half with the motor still burning: the piece furthest back
 * along its flight (`direction`, the way its nose went) is pushed on along its own axis for
 * `ROCKET.burn` seconds. Nothing bursts: the rest fall as they are.
 */
export function motorBurns(specs: readonly FragmentSpec[], direction: Vec3): FragmentSpec[] {
  const lasting = specs.map((spec, index) => ({ spec, index })).filter(({ spec }) => !spec.burning);

  if (lasting.length < 2) {
    return [...specs];
  }

  const motor = lasting.reduce((back, each) =>
    dot(each.spec.position, direction) < dot(back.spec.position, direction) ? each : back,
  ).index;

  return specs.map((spec, index) =>
    index === motor
      ? {
          ...spec,
          // Its nose was along +z in its own frame, and its pieces keep that frame.
          thrust: { along: { x: 0, y: 0, z: 1 }, acceleration: ROCKET.thrust, for: ROCKET.burn },
        }
      : spec,
  );
}
