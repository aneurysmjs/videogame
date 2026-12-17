import type { Target } from '@/modules/game/lib/enemies';
import type { BlastTuning, Shooter } from '@/modules/game/lib/explosions';
import type { FragmentSpec } from '@/modules/game/lib/fragments';
import {
  type Ended,
  endFlight,
  type Fate,
  type InFlight,
  launchProjectile,
  type ProjectileInFlight,
} from '@/modules/game/lib/inFlight';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import { type Shot, sweepProjectile } from '@/modules/game/lib/shooting';
import { add, dot, length, sub, unit } from '@/modules/game/lib/vec3';

/**
 * Rockets, as plain data plus pure functions: a launcher's shots, one of the projectile engine's
 * two motions (`lib/projectiles.ts`), the straight one. A rocket flies straight at its weapon's
 * speed, its nose swept against the level and the people as the bolts are (`sweepProjectile`), not
 * moved by the physics engine, and bursts where it hits something (a block, the floor, someone) or
 * at its weapon's range: its blast is the explosions' (`lib/explosions.ts`). How one is made and
 * how one ends are the engine's (`lib/inFlight.ts`). The laser cuts a rocket in flight: then
 * nothing bursts.
 */

/**
 * What makes a weapon a launcher, and what its rockets do (the defaults of
 * `Tuning.launchers[id]`): how far a rocket goes, and its blast. How often it fires is its
 * weapon's `fire`.
 */
export interface LauncherTuning extends BlastTuning {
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

/**
 * A rocket in flight: what every projectile is (its id, its weapon, who fired it, where it is and
 * how fast it goes, nose first and constant), and how far it has flown, and how long it is.
 */
export interface Rocket extends ProjectileInFlight {
  /** Metres flown so far. */
  flown: number;
  /** Half its length: nothing of it is further than this from its middle. */
  reach: number;
}

/** The rockets in flight, everyone's. */
export type Rockets = InFlight<Rocket>;

export const NO_ROCKETS: Rockets = { flying: [], nextId: 1 };

/**
 * What a launcher fires, as tuned (`rocketDefinition`, `lib/projectiles.ts`): the same for whoever
 * fires it and however many fly. A rocket is made from it and keeps only what it has been through.
 */
export interface RocketDefinition {
  /** The weapon that fires it. */
  weapon: string;
  /** Metres a second it flies at: its weapon's speed. */
  speed: number;
  /** Half its length: its weapon's shot's. */
  reach: number;
  /** How far it goes, and its blast. */
  launcher: LauncherTuning;
}

/** What each launcher fires, by its weapon's id. */
export type RocketDefinitions = Readonly<Record<string, RocketDefinition>>;

export interface FireRocketParams {
  shot: Shot;
  /** What it is. */
  rocket: RocketDefinition;
  by: Shooter;
}

/** A rocket sent from `shot.origin` toward `shot.target`: none when the two are one point. */
export function fireRocket(state: Rockets, { shot, rocket, by }: FireRocketParams): Rockets {
  const { weapon, speed, reach } = rocket;

  return launchProjectile(state, (id) => {
    const direction = unit(sub(shot.target, shot.origin));

    return direction
      ? {
          id,
          position: shot.origin,
          velocity: { x: direction.x * speed, y: direction.y * speed, z: direction.z * speed },
          flown: 0,
          weapon,
          by,
          reach,
        }
      : null;
  });
}

export interface StepRocketsParams {
  level: Colliders;
  dt: number;
  /** Who can be hit: the player as `ROCKET.player`, the enemies by id. */
  targets: readonly Target[];
  /** What each launcher fires, by its weapon's id: how far its rockets go. */
  definitions: RocketDefinitions;
}

/** The rockets after a step, those that burst in it, and the ids of every one that ended. */
export type RocketsStep = Ended<Rocket>;

/** Where `rocket` is after a step of flight, or where it bursts: its fate (`lib/inFlight.ts`). */
function flyStraight(
  rocket: Rocket,
  { level, dt, targets, definitions }: StepRocketsParams,
): Fate<Rocket> {
  const definition = definitions[rocket.weapon];
  if (!definition) {
    return { kind: 'gone', id: rocket.id };
  }

  const speed = length(rocket.velocity);
  const left = Math.max(0, definition.launcher.range - rocket.flown);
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

    return {
      kind: 'bursts',
      id: rocket.id,
      burst: { at, weapon: rocket.weapon, by: rocket.by, struck: hit?.target ?? null },
    };
  }

  return {
    kind: 'flies',
    projectile: {
      ...rocket,
      position: add(rocket.position, rocket.velocity, dt),
      flown: rocket.flown + speed * dt,
    },
  };
}

/**
 * One fixed step of flight: each rocket flies on, its nose swept against the blocks, the floor
 * and the targets (never the one who fired it), and bursts at the first it meets, or where its
 * range runs out. A burst against something is put back off it (`ROCKET.standOff`). One whose
 * weapon fires no rockets is gone, and nothing bursts.
 */
export function stepRockets(state: Rockets, params: StepRocketsParams): RocketsStep {
  return endFlight(
    state,
    state.flying.map((rocket) => flyStraight(rocket, params)),
  );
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
