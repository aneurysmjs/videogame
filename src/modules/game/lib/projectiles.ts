import type { BodiesPort, Mover } from '@/modules/game/lib/bodies';
import type { WeaponDefinition } from '@/modules/game/lib/content';
import type { BlastTuning, Burst } from '@/modules/game/lib/explosions';
import {
  type GrenadeDefinition,
  type GrenadeDefinitions,
  type GrenadeKnock,
  type Grenades,
  sendGrenades,
  settleGrenades,
} from '@/modules/game/lib/grenades';
import {
  type DudHit,
  type RocketDefinition,
  type RocketDefinitions,
  type Rockets,
  sendRockets,
  settleRockets,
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
 * - **Both are bodies in the physics engine's world** (Rapier, through `BodiesPort`), each of its
 *   own kind: a rocket a rod, pushed by its motor and dragged by the air as the rules say, its
 *   nose held into its flight by its fins (`sendRockets`, `settleRockets`, `lib/rockets.ts`); a
 *   grenade a ball, falling, bouncing and rolling (`sendGrenades`, `settleGrenades`,
 *   `lib/grenades.ts`). The world is stepped once a step for both, and says what each touched; the
 *   rules decide what a touch does. Rays, sight and blasts never ask the world about the level:
 *   each question has one owner.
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
        radius: definition.shot.width / 2,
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
  dt: number;
  /** The people in the physics engine's world, where the step has them: what a projectile can hit. */
  movers: readonly Mover[];
  definitions: ProjectileDefinitions;
  /**
   * The physics engine's world, stepped here, once a step. None until it has loaded: then every
   * projectile waits where it is (her launchers fire none before it is in).
   */
  port?: BodiesPort;
}

/**
 * The projectiles after a step, everything that burst in it (the rockets' first, then the
 * grenades'), whom the rockets that went off as duds hit, and the knocks of the duds and the
 * grenades that bounced, to be heard.
 */
export interface ProjectilesStep extends Projectiles {
  bursts: Burst[];
  hits: DudHit[];
  knocks: GrenadeKnock[];
}

/**
 * One fixed step of everything the launchers fired, in the physics engine's world: the rockets
 * and the grenades made since the last go into it, the rockets are pushed and pointed
 * (`sendRockets`), the movers are put where the step has them, and the world is stepped once, with
 * or without any. Then each is settled as the world left it (`settleRockets`, `settleGrenades`),
 * ends as `endFlight` says, once, and its bursts are the step's to make explosions of. Without a
 * world nothing moves.
 */
export function stepProjectiles(
  { rockets, grenades }: Projectiles,
  { dt, movers, definitions, port }: StepProjectilesParams,
): ProjectilesStep {
  if (!port) {
    return { rockets, grenades, bursts: [], hits: [], knocks: [] };
  }
  sendRockets(rockets, { port, dt, definitions: definitions.rockets });
  sendGrenades(grenades, { port, definitions: definitions.grenades });
  port.place(movers);
  const stepped = port.step();
  const flown = settleRockets(rockets, { stepped, port, dt, definitions: definitions.rockets });
  const lobbed = settleGrenades(grenades, {
    stepped,
    port,
    dt,
    definitions: definitions.grenades,
  });

  return {
    rockets: flown.state,
    grenades: lobbed.state,
    bursts: [...flown.bursts, ...lobbed.bursts],
    hits: flown.hits,
    knocks: [...flown.knocks, ...lobbed.knocks],
  };
}
