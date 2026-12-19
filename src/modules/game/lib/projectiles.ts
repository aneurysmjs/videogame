import type { BodiesPort, Mover } from '@/modules/game/lib/bodies';
import type { WeaponDefinition } from '@/modules/game/lib/content';
import type { Target } from '@/modules/game/lib/enemies';
import type { BlastTuning, Burst } from '@/modules/game/lib/explosions';
import {
  flyGrenades,
  type GrenadeDefinition,
  type GrenadeDefinitions,
  type GrenadeKnock,
  type Grenades,
} from '@/modules/game/lib/grenades';
import type { Colliders } from '@/modules/game/lib/level';
import {
  type RocketDefinition,
  type RocketDefinitions,
  type Rockets,
  stepRockets,
} from '@/modules/game/lib/rockets';
import type { TunedWeapon } from '@/modules/game/lib/weaponRegistry';

/**
 * The projectile engine: what the launchers fire, from the shot to the burst, whoever fires it.
 *
 * - **What a projectile is** (its definition) is its weapon's, as tuned, the same for whoever
 *   fires it and however many fly: `rocketDefinition`, `grenadeDefinition`, all of them by weapon
 *   in `ProjectileDefinitions`. **What one has been through** (an instance: where it is, how fast,
 *   how far it has flown, its fuse) is the game's state, a `ProjectileInFlight` each
 *   (`lib/inFlight.ts`), and nothing else.
 * - **How it moves is one of two motions**, each its own kind's: a rocket flies straight, its nose
 *   swept against the level and the people (`stepRockets`, `lib/rockets.ts`, exact on boxes as
 *   the bolts are); a grenade is a body in the physics engine's world, falling, bouncing and
 *   rolling (`flyGrenades`, `lib/grenades.ts`, through `BodiesPort`). A straight shot with no
 *   gravity and no bounce gains nothing from the world, and the step never asks the world about
 *   the level: each question has one owner.
 * - **How one is made and how one ends are one**, the same for both (`lib/inFlight.ts`): made
 *   with an id (`launchProjectile`); each step it flies on, bursts or is gone, exactly once
 *   (`endFlight`), and the world lets go of whatever of it ended.
 * - **What a burst does is the explosions'** (`lib/explosions.ts`): the step makes each `Burst` an
 *   explosion, whatever burst.
 *
 * Nothing here draws: three.js shows what the state holds (`engine/rockets.ts`,
 * `engine/grenades.ts`, `engine/explosions.ts`). Her gun's shots, the enemies' bolts and the
 * drones' shots are not this engine's: they are `Flight`s of tracers (`lib/shooting.ts`).
 */

/** What every weapon that fires projectiles fires, as tuned, by its weapon's id. */
export interface ProjectileDefinitions {
  /** Each launcher's rockets. */
  rockets: RocketDefinitions;
  /** Each grenade launcher's grenades. */
  grenades: GrenadeDefinitions;
}

/** What a launcher fires, as tuned: its rocket, or `null` (`tuned` is no launcher). */
export function rocketDefinition(
  definition: WeaponDefinition,
  tuned: TunedWeapon,
): RocketDefinition | null {
  return tuned.launcher
    ? {
        weapon: tuned.id,
        speed: tuned.tuning.speed,
        reach: definition.shot.length / 2,
        launcher: tuned.launcher,
      }
    : null;
}

/** What a grenade launcher fires, as tuned: its grenade, or `null` (`tuned` fires none). */
export function grenadeDefinition(tuned: TunedWeapon): GrenadeDefinition | null {
  return tuned.grenade
    ? { weapon: tuned.id, speed: tuned.tuning.speed, grenade: tuned.grenade }
    : null;
}

/** A weapon's definition and the same weapon as tuned now (`tunedWeapon`). */
export interface ArmedWeapon {
  definition: WeaponDefinition;
  tuned: TunedWeapon;
}

/** What each of `weapons` fires, as tuned, by its id: those that fire neither are not in it. */
export function projectileDefinitions(weapons: readonly ArmedWeapon[]): ProjectileDefinitions {
  const rockets: Record<string, RocketDefinition> = {};
  const grenades: Record<string, GrenadeDefinition> = {};
  for (const { definition, tuned } of weapons) {
    const rocket = rocketDefinition(definition, tuned);
    const grenade = grenadeDefinition(tuned);
    if (rocket) {
      rockets[tuned.id] = rocket;
    }
    if (grenade) {
      grenades[tuned.id] = grenade;
    }
  }

  return { rockets, grenades };
}

/** What the blast of `weapon`'s projectile does, a rocket's or a grenade's; `null`: it has none. */
export function blastIn(definitions: ProjectileDefinitions, weapon: string): BlastTuning | null {
  return definitions.rockets[weapon]?.launcher ?? definitions.grenades[weapon]?.grenade ?? null;
}

/** Everything the launchers fired, in flight: each kind in its own list. */
export interface Projectiles {
  rockets: Rockets;
  grenades: Grenades;
}

export interface StepProjectilesParams {
  level: Colliders;
  dt: number;
  /** Who a rocket can hit: the player as `ROCKET.player`, the enemies up by id. */
  targets: readonly Target[];
  /** The people in the physics engine's world, where the step has them: what a grenade can hit. */
  movers: readonly Mover[];
  definitions: ProjectileDefinitions;
  /**
   * The physics engine's world, stepped here, once a step. None until it has loaded: then the
   * grenades wait where they are (none is made before it is in), and the rockets fly on.
   */
  port?: BodiesPort;
}

/**
 * The projectiles after a step, everything that burst in it (the rockets' first, then the
 * grenades'), and the knocks of the grenades that bounced, to be heard.
 */
export interface ProjectilesStep extends Projectiles {
  bursts: Burst[];
  knocks: GrenadeKnock[];
}

/**
 * One fixed step of everything the launchers fired: the rockets fly straight (`stepRockets`),
 * then the grenades fly in the physics engine's world, which is stepped there, with or without
 * any (`flyGrenades`). Each ends as `endFlight` says, once, and its bursts are the step's to make
 * explosions of.
 */
export function stepProjectiles(
  { rockets, grenades }: Projectiles,
  { level, dt, targets, movers, definitions, port }: StepProjectilesParams,
): ProjectilesStep {
  const flown = stepRockets(rockets, { level, dt, targets, definitions: definitions.rockets });
  const lobbed = port
    ? flyGrenades(grenades, { port, dt, definitions: definitions.grenades, movers })
    : null;

  return {
    rockets: flown.state,
    grenades: lobbed ? lobbed.state : grenades,
    bursts: lobbed ? [...flown.bursts, ...lobbed.bursts] : flown.bursts,
    knocks: lobbed ? lobbed.knocks : [],
  };
}
