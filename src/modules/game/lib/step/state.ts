import { type Backblasts, NO_BACKBLASTS } from '@/modules/game/lib/backblast';
import { characterTuningOf } from '@/modules/game/lib/character';
import type { CharacterDefinition } from '@/modules/game/lib/content';
import { createDrones, type Drone, type DroneOwner, resizeDrones } from '@/modules/game/lib/drones';
import {
  createEnemies,
  type Enemy,
  type EnemyType,
  type EnemyWorld,
  type Noise,
  retuneEnemies,
} from '@/modules/game/lib/enemies';
import type { EnemySoundTrack } from '@/modules/game/lib/enemySounds';
import { type Explosions, NO_EXPLOSIONS } from '@/modules/game/lib/explosions';
import { type Fragments, NO_FRAGMENTS } from '@/modules/game/lib/fragments';
import { type Grenades, NO_GRENADES } from '@/modules/game/lib/grenades';
import { type Interceptions, NO_INTERCEPTIONS } from '@/modules/game/lib/intercept';
import type { WeaponKey, WeaponSwitch } from '@/modules/game/lib/inventory';
import { LASER_OFF, type LaserWeapon, type ShownBeam } from '@/modules/game/lib/laser';
import type { Vec3 } from '@/modules/game/lib/level';
import { createPlayerState, type PlayerState, risingOnAirJump } from '@/modules/game/lib/physics';
import { leftPlanted, NO_PLANTED, type PlantedCharges } from '@/modules/game/lib/planted';
import { NO_ROCKETS, type Rockets } from '@/modules/game/lib/rockets';
import { NO_SALVO, type Salvo, type Targeting } from '@/modules/game/lib/salvo';
import { EMPTY_FLIGHT, EMPTY_SHOTS, type Flight, type Shots } from '@/modules/game/lib/shooting';
import { CLATTER } from '@/modules/game/lib/sound';
import { type GameSetup, gunsOf, squadPlanOf } from '@/modules/game/lib/step/setup';
import type { Tuning } from '@/modules/game/lib/tuning';
import { freshVitals, isAlive, retuneVitals, type Vitals } from '@/modules/game/lib/vitals';
import { droneWeaponOf } from '@/modules/game/lib/weaponRegistry';
import { READY_WEAPONS, type WeaponStates } from '@/modules/game/lib/weaponState';

/**
 * A whole game as plain data (`GameState`): what the step changes, how one starts
 * (`createGameState`), and what changes one going on from outside a step (new tuning, other
 * drones, the enemies back at their patrols).
 */

/** What the last step began from, kept to draw between it and the step's end. */
export interface GameBefore {
  /** The player's feet. */
  player: Vec3;
  enemies: Enemy[];
  drones: Drone[];
  fragments: Fragments;
  rockets: Rockets;
  grenades: Grenades;
  planted: PlantedCharges;
  targeting: Targeting | null;
}

/**
 * Her shots, by the weapon that fired them: each gun she carries (a weapon that fires shots), with
 * those of its shots in flight, the impacts they left, and the tracers of those that hit at once
 * (drawn only). Each gun's fly as its own say, how fast and how far, whichever she holds, and take
 * its own damage off whom they hit.
 */
export type HerShots = Readonly<Record<string, Shots>>;

/** The charge of the weapon in her hand, as a step left it (`GameState.charging`). */
export interface Charging {
  /** The weapon charging, by its id. */
  weapon: string;
  /** How full, 0 to 1: 1 in the step it fires, and only then. */
  share: number;
  /**
   * Its warning laser, from her muzzle along her aim to the first block, enemy or floor there, as
   * far as its shot reaches: the very line its shot would take now (`scanLine`). `null` for a
   * weapon with no laser, and in the step it fires. Locked onto an enemy, it ends on that enemy.
   */
  laser: ShownBeam | null;
  /**
   * The enemy it is locked onto (`lockOn`: in sight, within its aim area round the crosshair), by
   * id: its laser and its shot go to the middle of its body. `null`: none, it goes where she aims.
   */
  locked: number | null;
}

/**
 * The drones' shots in flight, by the type of drone that fired them: each type's fly as its own
 * settings and its weapon's say (how far: its range, at its weapon's speed), as each type of
 * enemy's bolts do.
 */
export type DroneShots = Readonly<Record<string, Flight>>;

/** A whole game, as plain data: what the step changes. */
export interface GameState {
  player: PlayerState;
  /** Where the character points: at what the crosshair is on (`applyControls`). */
  heading: number;
  vitals: Vitals;
  /**
   * Which of her weapons she has picked, by its key (`GameSetup.carried`: her loadout's first on
   * 1). It is the one she holds once a switch to it is over (`switching`).
   */
  armed: WeaponKey;
  /**
   * The key she had picked before `armed`, `null` until her first switch: what Q takes up
   * (`otherKey`, `lib/inventory.ts`).
   */
  previousArmed: WeaponKey | null;
  /**
   * The switch to the weapon picked while it is not up yet (`lib/inventory.ts`): the weapon in her
   * hands, going away or coming up, and how far up it is. `null`: the one picked is up.
   */
  switching: WeaponSwitch | null;
  /**
   * Her weapons as they are now, each its own record by weapon id (`lib/weaponState.ts`): its
   * cooldown, counted down in her hand or not, the shots asked of it, and its magazine (the rounds
   * left, and the reload of the one in her hand). A weapon not in it is ready and full. What each
   * weapon is stays its configuration's (`tunedWeaponOf`), which no step changes.
   */
  weapons: WeaponStates;
  /** Her guns' shots, each gun's apart (`HerShots`). */
  shots: HerShots;
  /** The salvo the launcher in her hand charges or sends (`lib/salvo.ts`). */
  salvo: Salvo;
  /** The salvo's circle and arc as the last step left them, for drawing: `null` with none. */
  targeting: Targeting | null;
  /** What her weapon was fired at in the last step (a shot or the beam), or `null`. */
  aim: Vec3 | null;
  /** What her laser's beam is doing: the beam, what it cuts into, the cuts waiting their turn. */
  laser: LaserWeapon;
  /** The beam as the last step left it, for drawing: `null` while the laser is off. */
  beam: ShownBeam | null;
  /**
   * The charge of the weapon in her hand as the last step left it (`lib/charge.ts`), for drawing
   * and for the enemies: how full, and its warning laser while it charges. Full and dark in the step
   * it fires; `null` while nothing charges.
   */
  charging: Charging | null;
  enemies: Enemy[];
  /** Each type's bolts in flight, by type: every type in the content, spawning or not. */
  bolts: Record<EnemyType, Flight>;
  /** Everyone's rockets in flight. */
  rockets: Rockets;
  /** Everyone's grenades, as the physics engine's world left them. */
  grenades: Grenades;
  /**
   * The charges planted (`lib/planted.ts`), each on the level or on an enemy: placing, attached or
   * armed. Each is made with an id and ends once.
   */
  planted: PlantedCharges;
  /** The blasts going off, a rocket's or a grenade's, kept a moment to be drawn. */
  explosions: Explosions;
  /** The backblasts of the rockets fired, kept a moment to be drawn. */
  backblasts: Backblasts;
  /** Where each enemy is in its sounds (`lib/enemySounds.ts`). */
  enemySounds: EnemySoundTrack[];
  drones: Drone[];
  /**
   * Each type of drone's shots in flight, by type: every type in the content that carries a weapon,
   * flying or not. A type with none (the Medic) never fires, and has no flight.
   */
  droneShots: DroneShots;
  /**
   * What her drones stopped of what was fired at her in the last moments (`lib/intercept.ts`), kept
   * to be drawn: no rule reads it.
   */
  interceptions: Interceptions;
  /** The pieces of what the laser has cut up. */
  fragments: Fragments;
  /** How many of the pieces' knocks may be heard from now on (`paceClatter`). */
  clatter: number;
  /** What the last step made that enemies can hear: the next one tells them. */
  noises: Noise[];
  /** How many enemies have gone down since the game started. */
  enemiesDown: number;
  /** As the last step began (and, after a respawn, as it ended): drawing goes from there. */
  before: GameBefore;
}

/** A game as it starts: everyone at their spawn, with all their health, nothing in flight. */
export function createGameState(setup: GameSetup): GameState {
  const { level, content, world } = setup;
  const player = createPlayerState(level.spawn);
  const enemies = createEnemies(world);
  const drones = createDrones(player.position, player.facing, squadPlanOf(setup));

  return {
    player,
    heading: player.facing,
    vitals: freshVitals(characterTuningOf(setup).health),
    armed: 1,
    previousArmed: null,
    switching: null,
    weapons: READY_WEAPONS,
    shots: Object.fromEntries(gunsOf(setup).map((id) => [id, EMPTY_SHOTS])),
    salvo: NO_SALVO,
    targeting: null,
    aim: null,
    laser: LASER_OFF,
    beam: null,
    charging: null,
    enemies,
    bolts: Object.fromEntries(content.enemies.map(({ id }) => [id, EMPTY_FLIGHT])),
    rockets: NO_ROCKETS,
    grenades: NO_GRENADES,
    planted: NO_PLANTED,
    explosions: NO_EXPLOSIONS,
    backblasts: NO_BACKBLASTS,
    enemySounds: [],
    drones,
    droneShots: Object.fromEntries(
      content.drones
        .filter((definition) => droneWeaponOf(definition, content.weapons) !== null)
        .map(({ id }) => [id, EMPTY_FLIGHT]),
    ),
    interceptions: NO_INTERCEPTIONS,
    fragments: NO_FRAGMENTS,
    clatter: CLATTER.together,
    noises: [],
    enemiesDown: 0,
    before: {
      player: { ...player.position },
      enemies,
      drones,
      fragments: NO_FRAGMENTS,
      rockets: NO_ROCKETS,
      grenades: NO_GRENADES,
      planted: NO_PLANTED,
      targeting: null,
    },
  };
}

/**
 * The drones' owner: the player, as she stands and fares. Rising on a jump made in the air, she
 * is lifted: two of them are under her feet.
 */
export function ownerOf(player: PlayerState, vitals: Vitals): DroneOwner {
  return {
    position: player.position,
    facing: player.facing,
    alive: isAlive(vitals),
    velocity: player.velocity,
    lifted: risingOnAirJump(player),
  };
}

/** Who the drones fly round: the player, and whether she is up. */
export function droneOwnerOf({ player, vitals }: GameState): DroneOwner {
  return ownerOf(player, vitals);
}

export interface RetuneGameParams {
  from: Tuning;
  to: Tuning;
  /** Who is played (`GameSetup.character`): her health follows her own settings, nobody else's. */
  character: CharacterDefinition;
}

/**
 * The game going on under new tuning: she and the enemies up keep how hurt they are against
 * their new health (hers, `retuneVitals`: her character's; theirs, `retuneEnemies`: their type's).
 * How many drones fly is her loadout's, not the tuning's (`resquadGame`); their types' settings
 * follow the tuning from the next step.
 */
export function retuneGame(state: GameState, { from, to, character }: RetuneGameParams): GameState {
  return {
    ...state,
    vitals: retuneVitals(state.vitals, {
      from: characterTuningOf({ tuning: from, character }).health,
      to: characterTuningOf({ tuning: to, character }).health,
    }),
    enemies: retuneEnemies(state.enemies, from.enemies, to.enemies),
    before: {
      ...state.before,
      enemies: retuneEnemies(state.before.enemies, from.enemies, to.enemies),
    },
  };
}

/**
 * Every enemy back now at the start of its patrol, as the game started them. A respawn is not a
 * step: nobody started walking, so nothing is heard of it. The charges stuck to them are gone, with
 * no burst: nobody they were put on is there any more.
 */
export function respawnEnemies(state: GameState, world: EnemyWorld): GameState {
  const enemies = createEnemies(world);

  const planted = leftPlanted(state.planted, []);

  return {
    ...state,
    enemies,
    planted,
    enemySounds: [],
    before: { ...state.before, enemies, planted },
  };
}

/**
 * The game going on with the drones `setup` flies (`resquadSetup`): those that stay keep where
 * they are and how they are doing, those that share a route spread out again, and a new one flies
 * out from over her head (`resizeDrones`).
 */
export function resquadGame(state: GameState, setup: Pick<GameSetup, 'drones'>): GameState {
  return { ...state, drones: resizeDrones(state.drones, setup.drones, droneOwnerOf(state)) };
}
