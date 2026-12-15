import type { Target } from '@/modules/game/lib/enemies';
import type { BlastTuning, Burst, Shooter } from '@/modules/game/lib/explosions';
import type { FragmentSpec } from '@/modules/game/lib/fragments';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import { type Shot, sweepProjectile } from '@/modules/game/lib/shooting';
import { add, dot, length, sub, unit } from '@/modules/game/lib/vec3';

/**
 * Rockets, as plain data plus pure functions: a launcher's shots. A rocket flies straight at its
 * weapon's speed and bursts where it hits something (a block, the floor, someone) or at its
 * weapon's range: its blast is the explosions' (`lib/explosions.ts`). The laser cuts a rocket in
 * flight: then nothing bursts.
 */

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
  /**
   * A burst is put back this far from what the rocket hit, along its way: the far side of a wall
   * it hits stays shielded, and the near side is not.
   */
  standOff: 0.15,
  /** Cut in two, the half with the motor burns on for this long, pushing at this (m/s²). */
  burn: 0.5,
  thrust: 25,
} as const;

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

/** The rockets in flight, everyone's. */
export interface Rockets {
  flying: readonly Rocket[];
  nextId: number;
}

export const NO_ROCKETS: Rockets = { flying: [], nextId: 1 };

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

export interface StepRocketsParams {
  level: Colliders;
  dt: number;
  /** Who can be hit: the player as `ROCKET.player`, the enemies by id. */
  targets: readonly Target[];
  /** Every launcher's settings, by its weapon's id: how far its rockets go. */
  launchers: Readonly<LauncherTunings>;
}

/** The rockets after a step, and those that burst in it. */
export interface RocketsStep {
  state: Rockets;
  bursts: Burst[];
}

/**
 * One fixed step of flight: each rocket flies on, its nose swept against the blocks, the floor
 * and the targets (never the one who fired it), and bursts at the first it meets, or where its
 * range runs out. A burst against something is put back off it (`ROCKET.standOff`).
 */
export function stepRockets(
  state: Rockets,
  { level, dt, targets, launchers }: StepRocketsParams,
): RocketsStep {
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
      continue;
    }

    flying.push({
      ...rocket,
      position: add(rocket.position, rocket.velocity, dt),
      flown: rocket.flown + speed * dt,
    });
  }

  return { state: { ...state, flying }, bursts };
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
