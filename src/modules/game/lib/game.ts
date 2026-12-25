import {
  addBackblast,
  ageBackblasts,
  type BackblastCone,
  backblastOf,
  type Backblasts,
  type BackblastTuning,
  backblastWounds,
  NO_BACKBLASTS,
} from '@/modules/game/lib/backblast';
import { type BodiesPort, type Mover, PHYSICS } from '@/modules/game/lib/bodies';
import { characterTuningOf } from '@/modules/game/lib/character';
import { chargeFilled, lockOn, stepCharge } from '@/modules/game/lib/charge';
import {
  type Armoury,
  type CharacterDefinition,
  type Content,
  type EnemyDefinition,
  type LevelDefinition,
  levelEnemies,
  levelOf,
  type Loadout,
  rosterOf,
  type WeaponDefinition,
} from '@/modules/game/lib/content';
import { applyControls, type ControlIntent, headingToward } from '@/modules/game/lib/controls';
import {
  type Cuttable,
  type CuttableSolid,
  type CutWorld,
  type CutWorldBefore,
  type LaserPort,
  solidsOf,
  sweepLaser,
} from '@/modules/game/lib/cuttables';
import { type Damage, damageEnemies, resolveDamage } from '@/modules/game/lib/damage';
import { type DroneKindsParams, droneKindsOf } from '@/modules/game/lib/droneKinds';
import {
  createDrones,
  type Drone,
  droneKindOf,
  type DroneOwner,
  droneShotLifetime,
  resizeDrones,
  squadRepair,
  type SquadPlan,
  stepDrones,
  weaponOfKind,
} from '@/modules/game/lib/drones';
import {
  boltLifetime,
  createEnemies,
  createEnemyWorld,
  ENEMY,
  type Enemy,
  type EnemyMode,
  enemyTargets,
  type EnemyType,
  type EnemyWorld,
  newlyDown,
  type Noise,
  retuneEnemies,
  stepEnemies,
  type Target,
  throwEnemies,
} from '@/modules/game/lib/enemies';
import { type EnemySoundTrack, stepEnemySounds } from '@/modules/game/lib/enemySounds';
import {
  addExplosion,
  ageExplosions,
  type BlastTuning,
  blastShoves,
  blastWounds,
  type Burst,
  type Explosions,
  type Heft,
  NO_EXPLOSIONS,
  type Wound,
} from '@/modules/game/lib/explosions';
import { intervalOf, pullTrigger } from '@/modules/game/lib/fire';
import {
  type CutPiece,
  type Fragments,
  heftOf,
  NO_FRAGMENTS,
  shoveFragments,
  stepFragments,
} from '@/modules/game/lib/fragments';
import { type Grenades, launchGrenade, lobShot, NO_GRENADES } from '@/modules/game/lib/grenades';
import {
  type AimTurn,
  coneOf,
  type Handling,
  type HandlingTuning,
  movingShare,
  spreadShot,
  turnAim,
} from '@/modules/game/lib/handling';
import type { Heat } from '@/modules/game/lib/heat';
import { castRay } from '@/modules/game/lib/hitscan';
import { withoutProjectile } from '@/modules/game/lib/inFlight';
import {
  ageInterceptions,
  bodiesStopped,
  type Interceptions,
  NO_INTERCEPTIONS,
  showInterceptions,
  stepInterceptors,
  threatsOf,
  withoutStopped,
} from '@/modules/game/lib/intercept';
import {
  type Carried,
  carries,
  inHand,
  otherKey,
  pick,
  settleSwitch,
  stepSwitch,
  switchPhaseOf,
  type SwitchPhase,
  type SwitchTunings,
  WEAPON_KEYS,
  type WeaponKey,
  type WeaponSwitch,
} from '@/modules/game/lib/inventory';
import {
  beamEnd,
  beamSwing,
  castBeam,
  LASER_OFF,
  type LaserWeapon,
  type ShownBeam,
} from '@/modules/game/lib/laser';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import { characterOf, defaultCharacter, defaultLoadout } from '@/modules/game/lib/loadout';
import { type MagazineReport, magazineOf, reloadShare } from '@/modules/game/lib/magazine';
import {
  createPlayerState,
  jumped,
  knock,
  playerBox,
  type PlayerState,
  risingOnAirJump,
  stepPlayer,
} from '@/modules/game/lib/physics';
import {
  blastIn,
  type ProjectileDefinitions,
  projectileDefinitions,
  stepProjectiles,
} from '@/modules/game/lib/projectiles';
import type { RecoilTuning } from '@/modules/game/lib/recoil';
import {
  fireRocket,
  motorBurns,
  NO_ROCKETS,
  ROCKET,
  rocketBody,
  type RocketBallistics,
  type Rockets,
} from '@/modules/game/lib/rockets';
import { sightedTarget } from '@/modules/game/lib/rocketSight';
import {
  chargeShare,
  NO_SALVO,
  type Salvo,
  stepSalvo,
  type Targeting,
} from '@/modules/game/lib/salvo';
import type { ScopeTuning } from '@/modules/game/lib/scope';
import {
  aimPoint,
  EMPTY_FLIGHT,
  EMPTY_SHOTS,
  type Flight,
  launch,
  muzzleFor,
  scanLine,
  SHOOTING,
  type Shot,
  type Shots,
  stepFlight,
  stepShooting,
  type Trigger,
  weaponPoseFor,
} from '@/modules/game/lib/shooting';
import {
  CLATTER,
  clankLoudness,
  type Heard,
  hear,
  hearFrom,
  type HearParams,
  hum,
  type Listener,
  type LoopName,
  type LoopTone,
  paceClatter,
  quieter,
  type SoundCue,
  sizzle,
} from '@/modules/game/lib/sound';
import type { Tuning } from '@/modules/game/lib/tuning';
import { add, dot, rotate, sub, UNTURNED, ZERO } from '@/modules/game/lib/vec3';
import {
  freshVitals,
  repair,
  isAlive,
  retuneVitals,
  stepVitals,
  type Vitals,
} from '@/modules/game/lib/vitals';
import type { Hold, WeaponTuning } from '@/modules/game/lib/weapon';
import {
  type CarriedWeapon,
  carriedOf,
  droneWeaponOf,
  firesShots,
  laserOf,
  launcherOf,
  tunedParts,
  type TunedWeapon,
  tunedWeapon,
  type TunedWeapons,
  tunedWeapons,
  weaponCategory,
  weaponOf,
} from '@/modules/game/lib/weaponRegistry';
import {
  ask,
  canFire,
  fire,
  holdCharge,
  loaded,
  outOfRounds,
  READY_WEAPONS,
  recoil,
  refill,
  reload,
  setWeapon,
  unequip,
  unequipAll,
  update,
  type WeaponContext,
  weaponStateOf,
  type WeaponStates,
} from '@/modules/game/lib/weaponState';

/**
 * The game's step as one pure function: the state of a whole game, what a step reads, and what it
 * causes outside itself (events, which the engine plays).
 */

/** What a game is played on, and with: the step reads it and never changes it. */
export interface GameSetup {
  level: LevelDefinition;
  content: Content;
  /**
   * Who plays: the character her loadout names (`characterOf`). Her numbers are her settings in
   * the tuning (`characterTuningOf`), never one group for everyone.
   */
  character: CharacterDefinition;
  /**
   * The weapons she carries, on her keys in order (`Carried`, `lib/inventory.ts`): her loadout,
   * each as she carries it.
   */
  carried: Carried<CarriedWeapon>;
  /**
   * The drones that fly with her, each by its type's id, in lane order (`squadOf`): her loadout's,
   * given lanes in their types' `order`. A respawn brings these back.
   */
  drones: readonly string[];
  /** The enemies' world: the level, its walkable grid, the roster the tuning makes, the seed. */
  world: EnemyWorld;
  tuning: Tuning;
  /** How much the enemies do (`EnemyMode`). */
  mode: EnemyMode;
  /** Enemies' bolts land on the player and take nothing off. */
  untouchable: boolean;
}

export interface GameSetupParams {
  content: Content;
  /** The level's id, one of `content.levels`. */
  level: string;
  tuning: Tuning;
  /** What the enemies' types and their sounds' timing are rolled from. */
  seed: number;
  mode?: EnemyMode;
  untouchable?: boolean;
  /**
   * Who plays, what she carries and what flies with her: the first character's own loadout
   * (`defaultCharacter`, `defaultLoadout`) unless another is given. Its character must be one of
   * the content's (`characterOf`), and its drones types of drone there are (`squadOf`). What a
   * pick may be is `loadoutProblems`', which the screen and the server check: the game plays any
   * loadout of her keys, and as many drones as it names.
   */
  loadout?: Loadout;
}

/** Each type of drone of `content` as a sentence says them: `there are "sentinel"`. */
function droneTypesThereAre({ drones }: Pick<Content, 'drones'>): string {
  return `there are ${drones.map(({ id }) => `"${id}"`).join(', ') || 'none'}`;
}

/**
 * The squad that `drones` (types of drone by id, in any order, as a loadout has them) makes: each
 * drone's type in lane order, by its type's `order`, drones of one type together in the order
 * given (a stable sort). A type `content` has none of is a mistake, and says so.
 */
export function squadOf(content: Pick<Content, 'drones'>, drones: readonly string[]): string[] {
  const placed = drones.map((id) => {
    const type = content.drones.find((each) => each.id === id);
    if (!type) {
      throw new Error(`No type of drone "${id}" (${droneTypesThereAre(content)}).`);
    }

    return { id, order: type.order };
  });

  return placed.sort((a, b) => a.order - b.order).map(({ id }) => id);
}

/** The types `level` spawns, and the weapons they carry: what its roster is built from. */
function armouryOf(content: Content, level: LevelDefinition): Armoury {
  return { enemies: levelEnemies(content.enemies, level), weapons: content.weapons };
}

/** The setup for a game of `content` on the level `level`, tuned as `tuning` says. */
export function gameSetup({
  content,
  level: id,
  tuning,
  seed,
  mode = 'fighting',
  untouchable = false,
  loadout = defaultLoadout(defaultCharacter(content)),
}: GameSetupParams): GameSetup {
  const level = levelOf(content, id);
  const character = characterOf(content, loadout.character);

  return {
    level,
    content,
    character,
    carried: carriedOf(character, content.weapons, loadout),
    drones: squadOf(content, loadout.drones),
    world: createEnemyWorld(level, rosterOf(armouryOf(content, level), tuning), seed),
    tuning,
    mode,
    untouchable,
  };
}

/** The setup with new tuning, and the roster it makes. */
export function retuneSetup(setup: GameSetup, tuning: Tuning): GameSetup {
  return {
    ...setup,
    tuning,
    world: { ...setup.world, roster: rosterOf(armouryOf(setup.content, setup.level), tuning) },
  };
}

/**
 * The setup with `drones` flying with her (types of drone by id, as `Loadout.drones`), in lane
 * order (`squadOf`): what a respawn brings back from now on. With `resquadGame`, what changes the
 * squad of a game going on (the workbench's arena); a player's changes with a new game.
 */
export function resquadSetup(setup: GameSetup, drones: readonly string[]): GameSetup {
  return { ...setup, drones: squadOf(setup.content, drones) };
}

/**
 * The game going on with the drones `setup` flies (`resquadSetup`): those that stay keep where
 * they are and how they are doing, those that share a route spread out again, and a new one flies
 * out from over her head (`resizeDrones`).
 */
export function resquadGame(state: GameState, setup: Pick<GameSetup, 'drones'>): GameState {
  return { ...state, drones: resizeDrones(state.drones, setup.drones, droneOwnerOf(state)) };
}

/** What the last step began from, kept to draw between it and the step's end. */
export interface GameBefore {
  /** The player's feet. */
  player: Vec3;
  enemies: Enemy[];
  drones: Drone[];
  fragments: Fragments;
  rockets: Rockets;
  grenades: Grenades;
  targeting: Targeting | null;
}

/**
 * Her shots, by the weapon that fired them: each gun she carries (a weapon that fires shots), with
 * those of its shots in flight, the impacts they left, and the tracers of those that hit at once
 * (drawn only). Each gun's fly as its own say, how fast and how far, whichever she holds, and take
 * its own damage off whom they hit.
 */
export type HerShots = Readonly<Record<string, Shots>>;

/**
 * One of her guns' shots, or a drone's, hit an enemy: which, and what it takes off (the damage of
 * the weapon that fired it).
 */
interface GunHit {
  target: number;
  damage: number;
}

/** The ids of the guns among the weapons she carries (`firesShots`), in the order of her keys. */
export function gunsOf({ carried }: Pick<GameSetup, 'carried'>): string[] {
  return carried.flatMap(({ weapon }) => (firesShots(weaponCategory(weapon)) ? [weapon.id] : []));
}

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

export interface SquadPlanParams extends DroneKindsParams {
  /** The drones that fly with her, by type, in lane order (`GameSetup.drones`). */
  drones: readonly string[];
}

/** Who flies with her: the setup's drones, in lane order, and every type as the rules take it, as tuned. */
export function squadPlanOf({ content, tuning, drones }: SquadPlanParams): SquadPlan {
  return { types: drones, kinds: droneKindsOf({ content, tuning }) };
}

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
      targeting: null,
    },
  };
}

/**
 * How full the weapon in her hand is charged, 0 to 1 (`GameState.charging`): what the HUD's ring
 * shows, read off the very charge the step fires on and draws the laser of. 0 while nothing charges.
 */
export function chargeOf({ charging }: Pick<GameState, 'charging'>): number {
  return charging?.share ?? 0;
}

/**
 * Degrees round the crosshair the weapon on `armed` locks onto an enemy in (its charge's
 * `aimArea`, as tuned: `lockOn`): what the HUD's circle round the crosshair shows. 0 for a weapon
 * with none.
 */
export function aimAreaOf(setup: GameSetup, { armed }: Pick<GameState, 'armed'>): number {
  return tunedWeaponOf(setup, inHand(setup.carried, armed).weapon.id).charge?.aimArea ?? 0;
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
 * step: nobody started walking, so nothing is heard of it.
 */
export function respawnEnemies(state: GameState, world: EnemyWorld): GameState {
  const enemies = createEnemies(world);

  return { ...state, enemies, enemySounds: [], before: { ...state.before, enemies } };
}

/**
 * The ray from the camera through the crosshair: what the player aims at lies along it, past
 * `near` (where the camera is from her, so nothing between them is aimed at).
 */
export interface AimRay {
  origin: Vec3;
  /** A unit vector. */
  direction: Vec3;
  near: number;
}

/** What the player asks of one step. */
export interface GameInput {
  /** The keys: move, turn and jump (`readIntent`). */
  intent: ControlIntent;
  /** The camera's yaw, as the mouse has left it. */
  cameraYaw: number;
  /** The left button: the weapon in her hand, her laser's beam too. */
  trigger: Trigger;
  aim: AimRay;
  /** The weapon key pressed since the last step (1 to 4), if any: what she switches to. */
  pick?: WeaponKey | null;
  /**
   * Q was pressed since the last step: she switches to her other weapon (`otherKey`). A key in
   * `pick` comes first: the keyboard sends only the later of the two.
   */
  swap?: boolean;
  /** The reload key was pressed since the last step: the weapon in her hand reloads. */
  reload?: boolean;
  /** The run key (Shift) is held: she runs at her run speed. Without it she walks. */
  run?: boolean;
}

/** The enemies, the rockets and the pieces as the step began: where each was. */
export interface GameCutBefore extends CutWorldBefore {
  enemies: readonly Enemy[];
  rockets: Rockets;
}

/**
 * What the laser cuts in the game: the enemies, the rockets in flight and the pieces, now and as
 * the step began.
 */
export interface GameCutWorld extends CutWorld {
  enemies: Enemy[];
  rockets: Rockets;
  before: GameCutBefore;
}

/**
 * The enemies as a kind of thing the laser cuts: those up, each where the step has it and where
 * it was as the step began (one that has just come back did not walk there), turning as it is
 * drawn. Any cut downs it at once, whatever it took off: a `cut` (`lib/damage.ts`) takes all its
 * health.
 */
export const ENEMY_CUTTABLE: Cuttable<GameCutWorld> = {
  kind: 'enemy',
  things({ enemies, before }, dt) {
    return enemies
      .filter((enemy) => enemy.downFor === null)
      .map((enemy) => {
        const was = before.enemies.find((candidate) => candidate.id === enemy.id);
        const from = was && was.downFor === null ? was.position : enemy.position;
        const velocity: Vec3 = {
          x: (enemy.position.x - from.x) / dt,
          y: (enemy.position.y - from.y) / dt,
          z: (enemy.position.z - from.z) / dt,
        };

        return {
          id: enemy.id,
          now: { position: enemy.position, orientation: UNTURNED },
          was: { position: from, orientation: UNTURNED },
          motion: { velocity, spin: ZERO, cuts: [] },
          reach: ENEMY.height,
        };
      });
  },
  cut: (world, id) => ({
    ...world,
    enemies: damageEnemies(world.enemies, [{ to: id, amount: Infinity, kind: 'cut', from: null }])
      .enemies,
  }),
};

/**
 * The rockets in flight as a kind of thing the laser cuts: each where it is, nose first along its
 * flight, and where it was as the step began (one fired in this step: where it is). Cut, it is
 * gone and nothing bursts: its pieces fall as duds, the one with its motor pushed on a moment
 * (`motorBurns`).
 */
export const ROCKET_CUTTABLE: Cuttable<GameCutWorld> = {
  kind: 'rocket',
  things({ rockets, before }) {
    return rockets.flying.map((rocket) => {
      const was = before.rockets.flying.find(({ id }) => id === rocket.id);

      return {
        id: rocket.id,
        // Its nose where its fins (or a tumble) left it, as the world has it.
        now: { position: rocket.position, orientation: rocket.orientation },
        was: {
          position: was?.position ?? rocket.position,
          orientation: was?.orientation ?? rocket.orientation,
        },
        motion: { velocity: rocket.velocity, spin: rocket.spin, cuts: [] },
        reach: rocket.reach,
      };
    });
  },
  cut: (world, id) => ({ ...world, rockets: withoutProjectile(world.rockets, id) }),
  pieces({ rockets }, id, specs) {
    const rocket = rockets.flying.find((each) => each.id === id);
    // The way its nose points: its motor is at the other end.
    const direction = rocket && rotate(rocket.orientation, { x: 0, y: 0, z: 1 });

    return direction ? motorBurns(specs, direction) : [...specs];
  },
};

/** Everything the laser cuts in the game, besides the pieces (always cut). */
const GAME_CUTTABLES: readonly Cuttable<GameCutWorld>[] = [ENEMY_CUTTABLE, ROCKET_CUTTABLE];

/** What the step asks of the engine while it runs. */
export interface GamePorts<S, P extends CutPiece> {
  laser: LaserPort<S, P>;
  /**
   * The physics engine's world (`lib/bodies.ts`): stepped once a step. None until it has loaded
   * (it is WebAssembly, fetched apart), and none in a test that needs none.
   */
  bodies?: BodiesPort;
}

/** A step: the game after it, what it caused, and the camera's yaw (the keys turn it too). */
export interface GameStep {
  state: GameState;
  events: GameEvent[];
  cameraYaw: number;
}

/** The player's id as a target for enemy bolts. */
const PLAYER_TARGET = 0;

/**
 * Weapon `id`'s configuration now: its definition with the tuning over it (`tunedWeapon`). The
 * same for whoever holds it, and never changed by the step; what one of hers has been through is
 * `GameState.weapons`.
 */
export function tunedWeaponOf({ tuning, content }: GameSetup, id: string): TunedWeapon {
  return tunedWeapon(weaponOf(content.weapons, id), tuning);
}

/** The weapon a type of enemy carries. */
function weaponOfType({ content }: GameSetup, type: EnemyType): WeaponDefinition {
  return weaponOf(content.weapons, content.enemies.find(({ id }) => id === type)?.weapon ?? '');
}

/** What the weapon a type of enemy carries does now. */
function boltOf(setup: GameSetup, type: EnemyType): WeaponTuning {
  return tunedWeaponOf(setup, weaponOfType(setup, type).id).tuning;
}

/**
 * What one of a type of enemy's shots takes off her: its weapon's damage, as much of it as its
 * type takes (`EnemyTuning.damageShare`, as tuned now), so a weapon she carries too can hurt her
 * less in its hands than it hurts them in hers.
 */
function boltDamage(setup: GameSetup, { id, tuning }: EnemyDefinition): number {
  const { damageShare } = setup.tuning.enemies[id] ?? tuning;

  return boltOf(setup, id).damage * damageShare;
}

/**
 * Every weapon as tuned now, by its id (`tunedWeapons`, the registry's): what the step reads of all
 * of them at once, made once a step and never kept.
 */
export function tunedWeaponsOf({ tuning, content }: GameSetup): TunedWeapons {
  return tunedWeapons(content.weapons, tuning);
}

/**
 * What every weapon that fires projectiles fires, as tuned in `armoury`, by its id
 * (`lib/projectiles.ts`): each launcher's rockets and each grenade launcher's grenades, whoever
 * fires them.
 */
function projectilesIn(
  weapons: readonly WeaponDefinition[],
  armoury: TunedWeapons,
): ProjectileDefinitions {
  return projectileDefinitions(
    weapons.flatMap((definition) => {
      const tuned = armoury.get(definition.id);

      return tuned ? [{ definition, tuned }] : [];
    }),
  );
}

/** What every weapon that fires projectiles fires, as tuned now, by its id (`projectilesIn`). */
export function projectilesOf(setup: GameSetup): ProjectileDefinitions {
  return projectilesIn(setup.content.weapons, tunedWeaponsOf(setup));
}

/**
 * The grenades as the blast of `burst` sees them: where each is, and what it weighs. A salvo's
 * grenades still on their arcs are not pushed by one another's (`Grenade.steady`).
 */
function grenadeHefts(
  { grenades }: ProjectileDefinitions,
  { flying }: Grenades,
  burst: Burst,
): Heft[] {
  return flying.flatMap(({ id, weapon, by, position, steady }) => {
    const grenade = grenades[weapon]?.grenade;
    const its = steady && weapon === burst.weapon && by === burst.by;

    return grenade && !its ? [{ id, at: position, mass: grenade.mass }] : [];
  });
}

/**
 * The rockets in flight a blast can push, each by its body's id in the world (`rocketBody`): how
 * heavy each is, its launcher's.
 */
function rocketHefts({ rockets: launchers }: ProjectileDefinitions, { flying }: Rockets): Heft[] {
  return flying.flatMap(({ id, weapon, position }) => {
    const launcher = launchers[weapon]?.launcher;

    return launcher ? [{ id: rocketBody(id), at: position, mass: launcher.mass }] : [];
  });
}

/** What a weapon's blast does, a launcher's rocket's or a grenade's; `null` for a gun. */
export function blastOf(setup: GameSetup, id: string): BlastTuning | null {
  return blastIn(projectilesOf(setup), id);
}

/**
 * Every weapon's switch as tuned now, by its id: those that have one (`stepSwitch` and what is drawn
 * of it read them).
 */
export function switchesOf(setup: GameSetup): SwitchTunings {
  return tunedParts(tunedWeaponsOf(setup), 'switch');
}

interface ConeNowParams {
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
function coneNow(setup: GameSetup, { tuning, handling, player }: ConeNowParams): number {
  return coneOf({
    tuning,
    handling,
    moving: movingShare(player.velocity, characterTuningOf(setup).speed),
    airborne: !player.grounded,
  });
}

/**
 * How far the weapon in her hand has turned her aim from the crosshair (`lib/handling.ts`): what
 * the view is turned by, so that the middle of what is drawn is where its next shot goes. `null`
 * while it is settled, and for a weapon that does not handle.
 */
export function aimTurnOf(setup: GameSetup, { armed, weapons }: GameState): AimTurn | null {
  const { id } = inHand(setup.carried, armed).weapon;
  const handling = tunedWeaponOf(setup, id).handling && weaponStateOf(weapons, id).handling;

  return handling ? { up: handling.up, right: handling.right } : null;
}

/**
 * Degrees the next shot of the weapon in her hand may go off where it is aimed, as she is now
 * (`coneNow`): what the crosshair opens to. 0 for a weapon with no spread.
 */
export function spreadOf(setup: GameSetup, { armed, weapons, player }: GameState): number {
  const { id } = inHand(setup.carried, armed).weapon;
  const tuning = tunedWeaponOf(setup, id).handling;

  return tuning
    ? coneNow(setup, { tuning, handling: weaponStateOf(weapons, id).handling, player })
    : 0;
}

/**
 * How fast the mouse aims with the weapon on `armed` in her hand: a share of the camera's mouse
 * speed (its `aim`; 1, the camera's own, without one). The engine's: the rules take the aim ray as
 * it comes.
 */
export function aimSpeedOf(setup: GameSetup, armed: WeaponKey): number {
  return tunedWeaponOf(setup, inHand(setup.carried, armed).weapon.id).aim?.speed ?? 1;
}

/**
 * The scope she can look through now, as tuned (`lib/scope.ts`): the one of the weapon on `armed`,
 * once it is up in her hands and while she is up. `null` for a weapon without one, in a switch
 * (the one going away, then the one coming up, is at her side) and while she is down. A reload
 * keeps it: she reloads at her eye. The engine's, as the scope is only seen: the rules never ask.
 */
export function scopeOf(
  setup: GameSetup,
  { armed, switching, vitals }: Pick<GameState, 'armed' | 'switching' | 'vitals'>,
): ScopeTuning | null {
  if (switching !== null || !isAlive(vitals)) {
    return null;
  }

  return tunedWeaponOf(setup, inHand(setup.carried, armed).weapon.id).scope;
}

/**
 * What the crosshair is on along `aim`, as the step finds it to turn her to it: an enemy where it
 * stands, else a block or the floor, else as far as aiming reaches (`aimPoint`). For the engine,
 * which keeps it under the crosshair as a scope comes up or goes down (`lib/scope.ts`).
 */
export function crosshairPoint(
  { level }: Pick<GameSetup, 'level'>,
  { enemies }: Pick<GameState, 'enemies'>,
  aim: AimRay,
): Vec3 {
  return aimPoint({
    origin: aim.origin,
    direction: aim.direction,
    level,
    minDistance: aim.near,
    targets: enemyTargets(enemies),
  });
}

/**
 * Whether a weapon is in her hand with her up, whether it fires over time (a salvo of it on its way
 * out, or its beam on), and its part in a switch under way.
 */
interface Holding {
  held: boolean;
  sending: boolean;
  switching: SwitchPhase | null;
}

/** What `tuned`'s lifecycle is read with (`lib/weaponState.ts`), held as said. */
function contextOf(tuned: TunedWeapon, { held, sending, switching }: Holding): WeaponContext {
  return { magazine: tuned.magazine, interval: intervalOf(tuned.fire), held, sending, switching };
}

/** Her weapons' magazines, by the key each is on: those of her weapons that have one. */
export type HerMagazines = Partial<Record<WeaponKey, MagazineReport>>;

/** Her magazines as they are now, by the key of each of her weapons that has one (the HUD's). */
export function herMagazines(setup: GameSetup, { weapons }: GameState): HerMagazines {
  return Object.fromEntries(
    WEAPON_KEYS.flatMap((key) => {
      const { id } = inHand(setup.carried, key).weapon;
      const tuning = carries(setup.carried, key) ? tunedWeaponOf(setup, id).magazine : null;
      const kept = weaponStateOf(weapons, id).magazine;

      return tuning ? [[key, { magazine: magazineOf(kept, tuning), tuning }]] : [];
    }),
  );
}

/**
 * How far the weapon in her hand has reloaded, 0 to 1, or `null` while it is not reloading (or
 * has no magazine): what the reload is drawn from.
 */
export function reloadingInHand(setup: GameSetup, { armed, weapons }: GameState): number | null {
  const { id } = inHand(setup.carried, armed).weapon;
  const tuning = tunedWeaponOf(setup, id).magazine;

  return tuning && reloadShare(magazineOf(weaponStateOf(weapons, id).magazine, tuning), tuning);
}

/** Her weapons' heat, by the key each is on: those of her weapons that have one. */
export type HerHeats = Partial<Record<WeaponKey, Heat | null>>;

/** Her weapons' heat as it is now, by the key of each of hers that has one (the HUD's). */
export function herHeats(setup: GameSetup, { weapons }: GameState): HerHeats {
  return Object.fromEntries(
    WEAPON_KEYS.flatMap((key) => {
      const { id } = inHand(setup.carried, key).weapon;
      const tuned = carries(setup.carried, key) && tunedWeaponOf(setup, id).heat;

      return tuned ? [[key, weaponStateOf(weapons, id).heat]] : [];
    }),
  );
}

/**
 * Seconds before her launcher (`launcherOf`: the first weapon she carries that fires rockets) can
 * fire again, 0 without one: the HUD's reload.
 */
export function launcherWait({ carried }: GameSetup, { weapons }: GameState): number {
  const launcher = launcherOf(carried);

  return launcher ? weaponStateOf(weapons, launcher.weapon.id).cooldown : 0;
}

/** Everyone a rocket can hit, and a blast hurt: the player (while up) and the enemies up. */
function rocketTargets(player: PlayerState, alive: boolean, enemies: readonly Enemy[]): Target[] {
  return [
    ...(alive ? [{ id: ROCKET.player, ...playerBox(player.position) }] : []),
    ...enemyTargets(enemies),
  ];
}

/**
 * What the physics engine's world holds of the people in it, where the step has them: her (while
 * up) and the enemies up, each as the box it is hit as.
 */
function moversOf(player: PlayerState, alive: boolean, enemies: readonly Enemy[]): Mover[] {
  return rocketTargets(player, alive, enemies).map(({ id, min, max }) => ({
    id,
    box: { min, max },
    layer: id === ROCKET.player ? 'player' : 'enemies',
  }));
}

/**
 * The drones' owner: the player, as she stands and fares. Rising on a jump made in the air, she
 * is lifted: two of them are under her feet.
 */
function ownerOf(player: PlayerState, vitals: Vitals): DroneOwner {
  return {
    position: player.position,
    facing: player.facing,
    alive: isAlive(vitals),
    velocity: player.velocity,
    lifted: risingOnAirJump(player),
  };
}

/** How far apart two points are, as three.js measures it (the aim was measured so). */
function distanceBetween(a: Vec3, b: Vec3): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;

  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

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
function aimShot({ aim, level, feet, hold, targets }: AimShotParams): Shot {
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
function rocketShot({ shot, level, feet, hold, targets, reach }: RocketShotParams): Shot {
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

/** A rocket's backblast as it was fired, for part 7 to do what it does. */
interface FiredBackblast {
  cone: BackblastCone;
  tuning: BackblastTuning;
  weapon: string;
  by: number;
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
function sightedShot({ shot, rocket, feet, hold }: SightedShotParams): Shot {
  // From the muzzle pointed at the point, then again from where the raised tube puts it: it
  // leaves along the tube, pointed at what that says.
  const raised = muzzleFor(feet, sightedTarget(rocket, shot), hold);
  const target = sightedTarget(rocket, { origin: raised, target: shot.target });

  return { origin: muzzleFor(feet, target, hold), target };
}

export interface AimLaserParams<S, P extends CutPiece> extends Omit<AimShotParams, 'targets'> {
  port: LaserPort<S, P>;
  solids: readonly CuttableSolid<S>[];
}

/**
 * The laser's aim: like a shot's, but at the very surface the crosshair is on (the meshes, not
 * their boxes), so the beam lands where the player points and the cut starts there.
 */
function aimLaser<S, P extends CutPiece>({
  aim,
  level,
  feet,
  hold,
  port,
  solids,
}: AimLaserParams<S, P>): Shot {
  const beyond = aimPoint({
    origin: aim.origin,
    direction: aim.direction,
    level,
    minDistance: aim.near,
  });
  const surface = port.meet({
    origin: aim.origin,
    direction: aim.direction,
    near: aim.near,
    far: distanceBetween(aim.origin, beyond),
    solids,
  });
  const target = surface?.point ?? beyond;

  return { origin: muzzleFor(feet, target, hold), target };
}

export interface StepGameParams<S, P extends CutPiece> {
  input: GameInput;
  /** Seconds: the fixed step (`STEP`). */
  dt: number;
  setup: GameSetup;
  ports: GamePorts<S, P>;
}

/**
 * One fixed step of the whole game, in this order (each part reads what the ones before it did):
 *
 * 1. the controls: the weapon picked (1 to 4, or Q for her other one, `otherKey`; `pick`, the one
 *    put away let go of, `unequip`) and
 *    the switch to it (`stepSwitch`,
 *    `lib/inventory.ts`: the one in her hands going away, then the one picked coming up), the
 *    camera's yaw, her heading (to what the crosshair is on) and her move;
 * 2. the enemies (`stepEnemies`), hearing the last step's noises; their bolts and rockets are
 *    launched;
 * 3. the player (`stepPlayer`), against the blocks and the enemies where they now stand;
 * 4. her weapon (`stepShooting`), her launcher, her grenade launcher (a grenade is made only
 *    once the physics engine is in: `ports.bodies`) or her laser, as its fire mode reads the
 *    trigger (`pullTrigger`, `lib/fire.ts`) and its lifecycle allows (`lib/weaponState.ts`): time
 *    passes for every one of hers (`update`: cooldowns, a reload under way, and heat: the beam on
 *    through the last step heats her laser, and at full it overheats), the shots the
 *    trigger asks of the one in her hand are kept (`ask`), it fires if it may (`canFire`, then
 *    `fire`: a round spent), and a reload begins (`reload`). A launcher with a salvo charges it
 *    while the trigger is held, and sends it once let go of (`lib/salvo.ts`), a grenade a step at
 *    most; a weapon with a charge of its own charges from a press while the trigger is held and
 *    fires by itself once full, its warning laser cast meanwhile along the line its shot would take,
 *    both locked onto an enemy in sight within its aim area (`lib/charge.ts`, `lockOn`,
 *    `GameState.charging`); her laser's beam is on while the trigger is held,
 *    from a step it may come on in;
 * 5. the drones: their shots in flight, then `stepDrones`, round her as part 3 left her (on a
 *    jump made in the air, two go under her feet in the step she makes it), then what their
 *    interceptors stop of what the enemies fired (`stepInterceptors`, `lib/intercept.ts`): a bolt,
 *    a rocket or a grenade stopped is gone here, before part 7 flies the rockets and part 10 the
 *    bolts, so it hits and bursts on nothing;
 * 6. what the player's and the drones' shots hit: their damage, taken off the enemies at once by
 *    the one damage resolver (`resolveDamage`, `lib/damage.ts`), as every damage of the step is;
 * 7. what the launchers fired (`stepProjectiles`, `lib/projectiles.ts`): the rockets and the
 *    grenades made since the last go into the physics engine's world, the rockets are pushed by
 *    their motors and the air and pointed by their fins (`sendRockets`), the world is stepped
 *    once, and each is settled as it left it (`settleRockets`, `settleGrenades`); without the
 *    world nothing moves. Each rocket that hits something or runs out of range bursts, each
 *    grenade as it is set to go off, and every burst is an explosion (`lib/explosions.ts`): it
 *    hurts whoever it sees in it, her and the enemies at once, with what it struck square, and
 *    throws them, and pushes the pieces and the grenades;
 * 8. the pieces of what was cut (`stepFragments`);
 * 9. the laser: its beam, on as part 4 found it, cast, swept, traced, and each cut made at once
 *    (of an enemy, which takes all its health, a rocket in flight or a piece), so the rest of the
 *    step's beam meets the pieces;
 * 10. the enemies' bolts, each type's damage taken off her, what her drones repair (`squadRepair`,
 *    `repair`: after every hurt of the step, from the drones as part 5 moved them), her health
 *    (`stepVitals`), and her respawn;
 * 11. the enemies' own sounds (`stepEnemySounds`), now that who moved, fought and fell is settled.
 *
 * Returns the game after it, what it caused outside itself (sounds, muzzle flashes, the score,
 * health, a respawn) in the order it happened, and the camera's yaw. The laser's work on meshes
 * goes through `ports.laser`, the physics engine's world through `ports.bodies`; everything else
 * is plain data.
 */
export function stepGame<S, P extends CutPiece>(
  state: GameState,
  { input, dt, setup, ports }: StepGameParams<S, P>,
): GameStep {
  const { level, content, world, tuning, mode, untouchable } = setup;
  const { laser: port } = ports;
  let { player, heading, vitals, shots, laser, enemies, bolts, drones, droneShots, fragments } =
    state;
  let { enemiesDown, armed, previousArmed, switching, weapons, rockets, grenades } = state;
  let { explosions, salvo } = state;
  let { backblasts, interceptions } = state;
  /** The backblasts of the rockets fired this step: what they do is part 7's. */
  const behindTubes: FiredBackblast[] = [];
  /** Every weapon as tuned now, by its id: the same for whoever holds it, made once a step. */
  const armoury = tunedWeaponsOf(setup);
  /** What each launcher fires, as tuned now: the same for whoever fires it. */
  const projectiles = projectilesIn(content.weapons, armoury);
  let before: GameBefore = {
    player: player.position,
    enemies,
    drones,
    fragments,
    rockets,
    grenades,
    targeting: state.targeting,
  };
  /** What this step causes outside itself, in order. */
  const happened: GameEvent[] = [];
  const heard = (cue: SoundCue | null) => {
    if (cue) {
      happened.push({ kind: 'sound', cue });
    }
  };

  // 1. 1 to 4 pick a weapon, and Q her other one, while she is up and has one on that key, and the
  // switch to it goes on: the one in her hands goes away, then the one picked comes up, each at its
  // own speed; it fires only once it is up. ←/→ turn the camera like the mouse does, and she turns to what the
  // crosshair is on (an enemy where it stood, else a block or the floor), or to the circle of a
  // salvo she charges or sends, walking or standing. While down, you can still look around, but not
  // move or turn.
  const alive = isAlive(vitals);
  const { pick: pressed = null, swap = false } = input;
  const key =
    pressed ?? (swap ? otherKey(armed, { carried: setup.carried, previous: previousArmed }) : null);
  // Refused while she is down, for the key already picked, and for a key she carries nothing on.
  const picked =
    key === null ? null : pick({ armed, switching }, { carried: setup.carried, key, alive });
  if (picked && picked.armed !== armed) {
    // The weapon she had picked is put away at once, as the switch begins (`unequip`): it stops
    // reloading (its rounds stay as they were), a click kept for it is not fired when it comes
    // back, and a salvo of it goes no further. What she picks is as its record left it.
    const away = tunedWeaponOf(setup, inHand(setup.carried, armed).weapon.id);
    const putAway = unequip(
      weaponStateOf(weapons, away.id),
      contextOf(away, {
        held: true,
        sending: salvo.phase === 'firing',
        switching: switchPhaseOf({ armed, switching }, armed),
      }),
    );
    weapons = setWeapon(weapons, away.id, putAway);
    salvo = NO_SALVO;
    previousArmed = armed;
    ({ armed, switching } = picked);
    happened.push({ kind: 'armed', key: armed });
  }
  // The switch counts this step's time, so one that takes none is over in the step it was picked.
  ({ armed, switching } = stepSwitch(
    { armed, switching },
    { carried: setup.carried, switches: tunedParts(armoury, 'switch'), dt },
  ));
  /** The weapon picked's part in the switch: `equipping` until it is up. */
  const coming = switchPhaseOf({ armed, switching }, armed);
  const held = inHand(setup.carried, armed);
  const { intent, aim: pointer } = input;
  const crosshairOn = () =>
    aimPoint({
      origin: pointer.origin,
      direction: pointer.direction,
      level,
      minDistance: pointer.near,
      targets: enemyTargets(enemies),
    });
  const pointedAt = alive ? (salvo.phase === 'idle' ? crosshairOn() : salvo.center) : null;
  const controlled = applyControls(
    alive ? intent : { forward: 0, strafe: 0, turn: intent.turn, jump: false },
    {
      aim: { cameraYaw: input.cameraYaw, heading },
      pointing: pointedAt && headingToward(player.position, pointedAt),
      dt,
    },
  );
  heading = controlled.heading;
  // Sounds are heard from where the player stands, left and right as the camera sees them.
  const listener: Listener = { position: player.position, yaw: controlled.cameraYaw };
  const ears: HearParams = { listener, sounds: content.sounds.named };

  // 2. Enemies move first and never into the player, so the player can treat them as solid.
  const thought = stepEnemies(enemies, {
    world,
    player: {
      position: player.position,
      alive,
      velocity: player.velocity,
      // The beam as the last step left it (the laser is cast further down this one), or the
      // warning laser of a weapon she charges: those fighting her get out of the way of either.
      beam: laser.beam
        ? { from: laser.beam.origin, to: beamEnd(laser.beam) }
        : state.charging?.laser
          ? { from: state.charging.laser.origin, to: state.charging.laser.end }
          : null,
    },
    dt,
    noises: state.noises,
    mode,
  });
  const noises: Noise[] = [];
  enemies = thought.enemies;
  for (const bolt of thought.shots) {
    const weapon = weaponOfType(setup, bolt.type);
    const rocket = projectiles.rockets[weapon.id];

    if (rocket) {
      // A launcher's shot is a rocket, its tube pointed over what it aims at by what the rocket
      // falls on the way: it allows for the drop, as she does. Its backblast goes off behind it.
      const sighted = { ...bolt, target: sightedTarget(rocket, bolt) };
      rockets = fireRocket(rockets, { shot: sighted, rocket, by: bolt.by });
      const back = world.roster.find(({ id }) => id === bolt.type)?.hold.length ?? 0;
      const cone = backblastOf({ shot: sighted, back });
      if (cone) {
        behindTubes.push({ cone, tuning: rocket.launcher, weapon: rocket.weapon, by: bolt.by });
      }
      heard(hear('rocketLaunch', bolt.origin, ears));
    } else {
      bolts = {
        ...bolts,
        [bolt.type]: launch(bolts[bolt.type], bolt, boltOf(setup, bolt.type).speed).state,
      };
      heard(hear('enemyShot', bolt.origin, ears));
    }
    happened.push({ kind: 'enemyFired', id: bolt.by });
  }

  // 3. The player, against the blocks and the enemies where they now stand.
  const targets = enemyTargets(enemies);
  const standing = player;
  player = stepPlayer(player, {
    input: controlled.move,
    level: { halfExtent: level.halfExtent, blocks: [...level.blocks, ...targets] },
    dt,
    // Shift held, she runs; let go, she walks (her acceleration takes her from one to the other).
    speed: input.run ? characterTuningOf(setup).speed : characterTuningOf(setup).walkSpeed,
  });
  if (jumped(standing, player)) {
    heard(hear('jump', null, ears));
  }

  // 4. Her weapon: the one in her hand fires as its mode reads the trigger (`pullTrigger`), as fast
  // as its fire rate allows, and as its magazine allows (one without fires as it will). Each of
  // her weapons keeps its own record (`weapons`) and goes through one lifecycle
  // (`lib/weaponState.ts`): time passes for every one first, in her hand or not (`update`); the
  // shots the trigger asks of the one in her hand are kept (`ask`); it fires only if its lifecycle
  // says it may (`canFire`), and is told when it did (`fire`); then it reloads, on the key or by
  // itself once empty (`reload`). What a shot is is each weapon's own. Each gun's shots in flight
  // fly as its own say, whichever she holds.
  const updated = update(weapons, {
    magazines: tunedParts(armoury, 'magazine'),
    heats: tunedParts(armoury, 'heat'),
    handlings: tunedParts(armoury, 'handling'),
    // Her laser's beam as the last step left it: on through that step, it heated the laser.
    beam: laser.beam !== null ? (laserOf(setup.carried)?.weapon.id ?? null) : null,
    dt,
  });
  weapons = updated.weapons;
  // A magazine full again in this step fires in it.
  if (updated.reloaded) {
    heard(hear('reloaded', null, ears));
  }
  // Her laser too hot to go on: its beam goes off in this step, and it stays off until it is cold.
  if (updated.overheated) {
    heard(hear('laserOverheat', null, ears));
  }
  const released = { held: false, pressed: false };
  /** The weapon in her hand as tuned now. */
  const tuned = tunedWeaponOf(setup, held.weapon.id);
  const firing = tuned.fire;
  const trigger = alive ? input.trigger : released;
  /** What it fires, if it is a launcher: its rockets, or its grenades. */
  const rocketry = projectiles.rockets[held.weapon.id] ?? null;
  const lobbing = projectiles.grenades[held.weapon.id] ?? null;
  /** What it fires (the registry's `weaponCategory`): its beam, rockets, grenades or shots. */
  const category = weaponCategory(tuned);
  const beaming = category === 'beam';
  const gun = firesShots(category);
  /**
   * How its lifecycle reads it: in her hand while she is up, and firing over time or not (a salvo
   * of it on its way out, its beam on).
   */
  const using = contextOf(tuned, {
    held: alive,
    sending: beaming ? laser.beam !== null : salvo.phase === 'firing',
    switching: coming,
  });
  // What the trigger asks of it, read through its mode, and its record with the shots asked kept
  // until it may fire them (a press while it cools down, the rest of a burst).
  const was = weaponStateOf(weapons, held.weapon.id);
  const pulled = pullTrigger({ fire: firing, trigger, pending: was.pending });
  const asked = ask(was, pulled.pending, using);
  // A weapon fired on a charge of its own (`lib/charge.ts`) charges from a press while the trigger
  // is held, and fires by itself once full, at what the crosshair is on then; let go of first, it
  // fires nothing. Nothing charges while it may not fire.
  const charged =
    tuned.charge &&
    stepCharge(asked.charge, { tuning: tuned.charge, trigger, able: canFire(asked, using), dt });
  const kept = charged ? holdCharge(asked, charged.charged, using) : asked;
  weapons = setWeapon(weapons, held.weapon.id, kept);
  /** It charges on through this step: its laser is shown along where its shot would go. */
  const charging = charged !== null && charged.charged !== null;
  // Empty or reloading, it does not fire, nor come up at what the crosshair is on.
  const ready = loaded(kept, using);
  // It may fire now: its cooldown is over, or it fires over time (a salvo, a beam).
  const mayFire = canFire(kept, using);
  // A launcher with a salvo is fired by it, not by the trigger: the crosshair gives it its way, and
  // how long the trigger is held its range. A beam is aimed in part 9, at the meshes themselves.
  const salvoing = alive && lobbing ? tuned.salvo : null;
  const wantsToFire = ready && !salvoing && !beaming && (charged ? charged.fires : pulled.wants);
  // How her gun handles (`lib/handling.ts`): its recoil has turned her aim from the crosshair, so
  // its shot goes where the turned ray points (the first, settled, to the crosshair).
  const handling = gun ? tuned.handling : null;
  const sight =
    handling && kept.handling
      ? { ...input.aim, direction: turnAim(input.aim.direction, kept.handling) }
      : input.aim;
  // Charging, it is aimed as it would fire: its laser is cast along that shot.
  const crosshair =
    wantsToFire || charging
      ? aimShot({ aim: sight, level, feet: player.position, hold: held.hold, targets })
      : null;
  // A charge locks onto an enemy in sight within its aim area (`lockOn`), the one it was locked
  // onto last step first: its laser, and its shot as it fires, go to the middle of its body. Her
  // aim stays where she put it.
  const lock =
    tuned.charge && crosshair
      ? lockOn({
          sight,
          muzzle: crosshair.origin,
          area: tuned.charge.aimArea,
          range: (tuned.hitscan ?? { range: SHOOTING.reach }).range,
          blocks: level.blocks,
          targets,
          kept: state.charging?.weapon === held.weapon.id ? state.charging.locked : null,
        })
      : null;
  const aimed: Shot | null = lock
    ? { origin: muzzleFor(player.position, lock.point, held.hold), target: lock.point }
    : crosshair;
  // Her guns: the shots in flight of each fly, and the one in her hand fires if the trigger asks
  // and it may: with a hitscan, its shot hits at once the first thing on its way from her muzzle to
  // what the crosshair is on and beyond, up to its range, among the enemies as they stand now;
  // without, it flies.
  /** Her guns' shots, the one in her hand's among them if it is a gun (`gunsOf` made the rest). */
  const flying: HerShots =
    gun && !Object.hasOwn(shots, held.weapon.id)
      ? { ...shots, [held.weapon.id]: EMPTY_SHOTS }
      : shots;
  /** What her shot's place in its spread and its sideways kick are rolled from: a game replays. */
  const rolled = [world.seed, (flying[held.weapon.id] ?? EMPTY_SHOTS).nextId];
  // It goes somewhere within its spread round that line, as wide as her firing, her going and
  // being in the air make it.
  const sent =
    gun && mayFire && wantsToFire && aimed
      ? handling
        ? spreadShot(aimed, {
            cone: coneNow(setup, { tuning: handling, handling: kept.handling, player }),
            roll: rolled,
          })
        : aimed
      : null;
  /** Whom each of her guns' shots hit in this step, and what each takes off: its gun's damage. */
  const gunHits: GunHit[] = [];
  /** Where the shot of the gun in her hand went, if it fired. */
  let gunFired: Vec3 | null = null;
  const gunFlights: Record<string, Shots> = {};
  for (const [id, flight] of Object.entries(flying)) {
    const holding = id === held.weapon.id;
    const own = tunedWeaponOf(setup, id);
    const stepped = stepShooting(flight, {
      shot: holding ? sent : null,
      level,
      dt,
      weapon: own.tuning,
      hitscan: own.hitscan,
      targets,
    });
    gunFlights[id] = stepped.state;
    gunFired = holding ? stepped.fired : gunFired;
    gunHits.push(...stepped.hits.map((target) => ({ target, damage: own.tuning.damage })));
  }
  shots = gunFlights;
  if (gunFired) {
    // It kicks: her aim climbs and wanders, and its spread grows, for the next shot.
    const gone = fire(kept, using);
    weapons = setWeapon(
      weapons,
      held.weapon.id,
      handling ? recoil(gone, { tuning: handling, roll: [...rolled, 0] }) : gone,
    );
  }
  // A charge as it is drawn and as the enemies see it: its warning laser along the very line its
  // shot would take now, from her muzzle (`scanLine`); full and dark in the step it fires.
  let shownCharge: Charging | null = null;
  if (tuned.charge && charged && charged.fires && gunFired) {
    shownCharge = { weapon: held.weapon.id, share: 1, laser: null, locked: lock?.target ?? null };
  } else if (tuned.charge && charged && charged.charged !== null) {
    const line =
      tuned.charge.laser && aimed
        ? scanLine(aimed, {
            hitscan: tuned.hitscan ?? { range: SHOOTING.reach },
            level,
            targets,
          })
        : null;
    shownCharge = {
      weapon: held.weapon.id,
      share: chargeFilled(charged.charged, tuned.charge),
      laser: line && aimed && { origin: aimed.origin, end: line.to, striking: line.hit !== null },
      locked: lock?.target ?? null,
    };
  }
  // A rocket goes into the physics engine's world, so none is made before that has loaded.
  // Her launcher allows for the drop: its tube pointed over the crosshair's point.
  const sighted =
    rocketry && aimed
      ? sightedShot({ shot: aimed, rocket: rocketry, feet: player.position, hold: held.hold })
      : null;
  const launched = rocketry !== null && sighted !== null && mayFire && !!ports.bodies;
  if (launched) {
    const shotOff = rocketShot({
      shot: sighted,
      level,
      feet: player.position,
      hold: held.hold,
      targets,
      reach: rocketry.reach,
    });
    rockets = fireRocket(rockets, { shot: shotOff, rocket: rocketry, by: ROCKET.player });
    // Out of the back of her tube, pointed as it is.
    const cone = backblastOf({ shot: sighted, back: held.hold.length });
    if (cone) {
      behindTubes.push({
        cone,
        tuning: rocketry.launcher,
        weapon: rocketry.weapon,
        by: ROCKET.player,
      });
    }
    weapons = setWeapon(weapons, held.weapon.id, fire(kept, using));
  }
  // A grenade is sent up the arc that lands it on the crosshair, or where its salvo says, the
  // weapon pointed along it. It goes into the physics engine's world, so none is made, and no
  // salvo charged, before that has loaded.
  const salvoed =
    salvoing &&
    stepSalvo(salvo, {
      tuning: salvoing,
      trigger,
      able: ready && !!ports.bodies,
      rested: mayFire,
      rounds: tuned.magazine ? magazineOf(kept.magazine, tuned.magazine).rounds : salvoing.count,
      feet: player.position,
      sight: input.aim,
      ground: level,
      roll: [world.seed, grenades.nextId],
      dt,
    });
  salvo = salvoed ? salvoed.salvo : NO_SALVO;
  const lobAt = salvoed ? salvoed.target : (aimed?.target ?? null);
  const lob =
    lobbing && lobAt
      ? lobShot({
          feet: player.position,
          target: lobAt,
          hold: held.hold,
          speed: lobbing.speed,
          gravity: PHYSICS.gravity * lobbing.grenade.gravityScale,
        })
      : null;
  // What it carries off of her own going, over the floor.
  const leaving =
    lobbing &&
    lob &&
    add(
      lob.velocity,
      { x: player.velocity.x, y: 0, z: player.velocity.z },
      lobbing.grenade.inherit,
    );
  const lobbed =
    lobbing !== null &&
    lob !== null &&
    leaving !== null &&
    !!ports.bodies &&
    mayFire &&
    (!salvoed || salvoed.fires);
  if (lobbed) {
    grenades = launchGrenade(grenades, {
      from: lob.origin,
      velocity: leaving,
      grenade: lobbing,
      by: ROCKET.player,
      steady: salvoed !== null,
    });
    weapons = setWeapon(weapons, held.weapon.id, fire(kept, using));
  }
  // The circle a salvo falls on, and while it charges the very arc a grenade would leave on.
  const targeting: Targeting | null =
    salvoing && salvo.phase !== 'idle'
      ? {
          weapon: held.weapon.id,
          center: salvo.center,
          radius: salvoing.radius,
          charge: salvo.phase === 'charging' ? chargeShare(salvo.elapsed, salvoing) : 1,
          lob:
            salvo.phase === 'charging' && lobbing && lob && leaving
              ? {
                  from: lob.origin,
                  velocity: leaving,
                  gravity: PHYSICS.gravity * lobbing.grenade.gravityScale,
                  seconds: lobbing.grenade.fuse,
                }
              : null,
        }
      : null;
  // Her laser: its beam is on while the trigger is held and it may fire: from a step it may come on
  // in (its fire rate between two beams), for as long as the trigger is held. Coming on is a shot.
  const beamOn = beaming && pulled.wants && mayFire;
  if (beamOn && laser.beam === null) {
    weapons = setWeapon(weapons, held.weapon.id, fire(kept, using));
  }
  // The weapon is on whatever the trigger is held on, between shots too: up the arc, for grenades.
  let aim = lob?.aim ?? sighted?.target ?? sent?.target ?? aimed?.target ?? null;
  const fired = gunFired !== null || launched || lobbed;
  if (fired) {
    heard(
      hear(
        launched
          ? 'rocketLaunch'
          : lobbed
            ? 'grenadeLaunch'
            : charged
              ? 'chargedShot'
              : 'playerShot',
        null,
        ears,
      ),
    );
    noises.push({ kind: 'gunfire', at: player.position });
    happened.push({ kind: 'playerFired', recoil: tuned.recoil });
  }
  // A trigger pressed on an empty magazine clicks, reloading or not.
  if (trigger.pressed && outOfRounds(kept, using)) {
    heard(hear('dryFire', null, ears));
  }
  // A reload begins on the reload key while it is not full, and by itself once it is empty (the
  // last round gone, or taken up empty). A salvo on its way out is not cut short by it; one
  // charging is called off by it (it can no longer fire).
  const spent = weaponStateOf(weapons, held.weapon.id);
  const after = contextOf(tuned, {
    held: alive,
    sending: beaming ? beamOn : salvo.phase === 'firing',
    switching: coming,
  });
  const reloading = input.reload || outOfRounds(spent, after) ? reload(spent, after) : spent;
  if (reloading !== spent) {
    weapons = setWeapon(weapons, held.weapon.id, reloading);
    heard(hear('reload', null, ears));
  }
  if (launched) {
    happened.push({ kind: 'reloading', seconds: intervalOf(firing) });
  }

  // 5. The drones keep up with the player and shoot whatever comes close. Their shots already
  // in flight move first, like the player's.
  // Each type's fly as far as its range says, at its weapon's speed, and take its weapon's damage.
  const droneHits: GunHit[] = [];
  const droneKinds = droneKindsOf({ content, tuning });
  droneShots = Object.fromEntries(
    Object.entries(droneShots).map(([type, flight]) => {
      const { tuning: drone, weapon } = droneKindOf(droneKinds, type);
      // A type with no weapon never fires: it has no shots to fly.
      if (!weapon) {
        return [type, flight];
      }
      const flown = stepFlight(flight, {
        level,
        dt,
        targets,
        lifetime: droneShotLifetime(drone, weapon.tuning),
      });
      droneHits.push(...flown.hits.map((target) => ({ target, damage: weapon.tuning.damage })));

      return [type, flown.state];
    }),
  );
  const squad = stepDrones(drones, {
    owner: ownerOf(player, vitals),
    targets,
    level,
    dt,
    kinds: droneKinds,
    squad: tuning.squad,
  });
  drones = squad.drones;
  for (const droneShot of squad.shots) {
    const { speed } = weaponOfKind(droneKindOf(droneKinds, droneShot.type)).tuning;
    droneShots = {
      ...droneShots,
      [droneShot.type]: launch(droneShots[droneShot.type], droneShot, speed).state,
    };
    heard(hear('droneShot', droneShot.origin, ears));
  }
  // What their interceptors stop of what the enemies fired, from where this step moved them: a
  // bolt, a rocket or a grenade stopped is gone, out of the physics engine's world too, before the
  // rockets fly (part 7) and the bolts land (part 10). Nothing of it hits or bursts.
  const guarded = stepInterceptors(drones, {
    owner: ownerOf(player, vitals),
    threats: threatsOf({ bolts, rockets, grenades }),
    blocks: level.blocks,
    kinds: droneKinds,
    dt,
  });
  drones = guarded.drones;
  interceptions = showInterceptions(ageInterceptions(interceptions, dt), guarded.stopped);
  if (guarded.stopped.length > 0) {
    ({ bolts, rockets, grenades } = withoutStopped({ bolts, rockets, grenades }, guarded.stopped));
    for (const body of bodiesStopped(guarded.stopped)) {
      ports.bodies?.remove(body);
    }
    for (const { at } of guarded.stopped) {
      heard(hear('droneIntercept', at, ears));
    }
  }

  /** How the blasts threw her this step, all together: she is thrown once, after part 7. */
  let thrown = ZERO;
  /**
   * Takes `damages` off everyone at once (`lib/damage.ts`) and throws whom `wounds` throw: her
   * by `thrown`, the enemies at once. Those it fells cry out and are counted.
   */
  const hurt = (damages: Damage[], wounds: readonly Wound[] = []) => {
    const struck = resolveDamage({ enemies, vitals }, { damages, untouchable });
    vitals = struck.vitals;
    for (const enemy of struck.downed) {
      heard(hear('enemyDown', enemy.position, ears));
      noises.push({ kind: 'cry', at: enemy.position });
    }
    thrown = wounds
      .filter(({ id }) => id === ROCKET.player)
      .reduce((sum, wound) => add(sum, wound.knock), thrown);
    // Those it felled are thrown with the rest: they slide from the next step on.
    enemies = throwEnemies(
      struck.enemies,
      wounds.filter(({ id }) => id !== ROCKET.player),
    );
    if (struck.downed.length > 0) {
      enemiesDown += struck.downed.length;
      happened.push({ kind: 'enemiesDown', total: enemiesDown });
    }
  };

  // 6. What the player's and the drones' shots hit: each takes its damage off the enemy it hit, all
  // at once. Those hit come looking where she is.
  const shotOn = (id: number, amount: number): Damage => ({
    to: id,
    amount,
    kind: 'shot',
    from: player.position,
  });
  hurt([
    ...gunHits.map(({ target, damage }) => shotOn(target, damage)),
    ...droneHits.map(({ target, damage }) => shotOn(target, damage)),
  ]);

  // 7. What the launchers fired flies in the physics engine's world (`lib/projectiles.ts`),
  // stepped here, once a step: the rockets pushed by their motors and the air, bursting on what
  // their noses meet once their fuzes have armed, or at their range; the grenades bursting as they
  // are set to. The knocks of those that bounce, the duds' too, are heard.
  const flown = stepProjectiles(
    { rockets, grenades },
    {
      dt,
      movers: moversOf(player, alive, enemies),
      definitions: projectiles,
      port: ports.bodies,
    },
  );
  ({ rockets, grenades } = flown);
  for (const knocked of flown.knocks) {
    heard(quieter(hear('grenadeBounce', knocked.at, ears), clankLoudness(knocked)));
  }
  // A rocket that hit someone before its fuze armed hurts them with the blow alone: no blast.
  hurt(
    flown.hits.map(({ struck: to, by, at }) => ({
      to,
      amount: ROCKET.dudDamage,
      kind: 'strike',
      from: by === ROCKET.player ? player.position : at,
    })),
  );
  const { bursts } = flown;
  // Every burst is an explosion: it hurts everyone it sees in it, the one who set it off too, her
  // as the enemies, and throws them; it pushes the pieces and the grenades, the lighter the
  // further.
  explosions = ageExplosions(explosions, dt);
  for (const burst of bursts) {
    const blast = blastIn(projectiles, burst.weapon);
    heard(hear('explosion', burst.at, ears));
    if (!blast) {
      continue;
    }
    // Who it went off among: the boxes it hurts and throws, kept with it for the debug view.
    const among = rocketTargets(player, alive, enemies);
    explosions = addExplosion(explosions, {
      at: burst.at,
      radius: blast.blastRadius,
      weapon: burst.weapon,
      among,
    });
    happened.push({
      kind: 'exploded',
      at: burst.at,
      radius: blast.blastRadius,
      weapon: burst.weapon,
    });

    // Its damage and the square hit's (its weapon's `damage`, on whoever it struck) are taken off
    // everyone at once (`lib/damage.ts`). Enemies come looking where she is when it was hers, and
    // where it went off when it was an enemy's.
    const wounds = blastWounds({ at: burst.at, blast, targets: among, blocks: level.blocks });
    const from = burst.by === ROCKET.player ? player.position : burst.at;
    const damages: Damage[] = wounds.map(({ id, damage }) => ({
      to: id,
      amount: damage,
      kind: 'blast',
      from,
    }));
    if (burst.struck !== null) {
      const strike = tunedWeaponOf(setup, burst.weapon).tuning.damage;
      damages.push({ to: burst.struck, amount: strike, kind: 'strike', from });
    }
    hurt(damages, wounds);
    fragments = shoveFragments(
      fragments,
      blastShoves({
        at: burst.at,
        blast,
        things: fragments.bodies.map(heftOf),
        blocks: level.blocks,
      }),
    );
    // The grenades and the rockets still in the world are pushed there: they move from its next
    // step on.
    if (ports.bodies) {
      for (const shove of blastShoves({
        at: burst.at,
        blast,
        things: [
          ...grenadeHefts(projectiles, grenades, burst),
          ...rocketHefts(projectiles, rockets),
        ],
        blocks: level.blocks,
      })) {
        ports.bodies.push(shove.id, shove.impulse);
      }
    }
  }

  // Every backblast of the step hurts and throws whoever is behind the tube but the one who fired
  // it, as a blast does, and is kept a moment to be drawn.
  backblasts = ageBackblasts(backblasts, dt);
  for (const { cone, tuning: backblast, weapon, by } of behindTubes) {
    const wounds = backblastWounds({
      cone,
      tuning: backblast,
      by,
      targets: rocketTargets(player, alive, enemies),
      blocks: level.blocks,
    });
    const from = by === ROCKET.player ? player.position : cone.from;
    hurt(
      wounds.map(({ id, damage }) => ({ to: id, amount: damage, kind: 'blast', from })),
      wounds,
    );
    backblasts = addBackblast(backblasts, {
      cone,
      weapon,
      by,
      reach: backblast.backblastLength,
      angle: backblast.backblastAngle,
    });
  }

  // Untouchable, she is not thrown either. Her velocity is all it changes: the next step moves her.
  if (!untouchable && thrown !== ZERO) {
    player = knock(player, thrown);
  }

  // 8. The pieces of what has been cut up fall, tumble and settle, and are heard knocking into
  // things: the hardest knocks, a few a second, each as loud as it was hard.
  const stepped = stepFragments(fragments, level, dt);
  fragments = stepped.fragments;
  const clattered = paceClatter(state.clatter, { knocks: stepped.knocks, dt });
  for (const knock of clattered.heard) {
    heard(quieter(hear('clank', knock.at, ears), clankLoudness(knock)));
  }

  // 9. The laser: its beam, on as part 4 found it, where it goes, and what it cuts through this
  // step.
  const scene: GameCutWorld = { enemies, fragments, rockets, before };
  const solids =
    beamOn || laser.stroke || laser.queued.length > 0
      ? solidsOf(scene, { kinds: GAME_CUTTABLES, port, dt })
      : [];
  const lasered = beamOn
    ? aimLaser({ aim: input.aim, level, feet: player.position, hold: held.hold, port, solids })
    : null;
  const beam = lasered && castBeam(lasered, level);
  if (lasered && beam) {
    aim = lasered.target;
  }
  // The beam is followed across what it meets, through the places in between where it swung or
  // what it meets moved, and each cut is made at once, up to a step's most (the rest wait, the
  // ones waiting first); one that is off (or points nowhere) lets go of whatever it was cutting
  // into.
  const swept = sweepLaser(scene, {
    port,
    kinds: GAME_CUTTABLES,
    solids,
    beam,
    from: laser.beam,
    stroke: laser.stroke,
    queued: laser.queued,
    level,
    back: held.hold.length,
    dt,
  });
  fragments = swept.world.fragments;
  // A rocket the laser cut is gone from the world too: its pieces fall as pieces.
  if (ports.bodies) {
    const left = new Set(swept.world.rockets.flying.map(({ id }) => id));
    for (const { id } of rockets.flying) {
      if (!left.has(id)) {
        ports.bodies.remove(rocketBody(id));
      }
    }
  }
  rockets = swept.world.rockets;
  for (const made of swept.cuts) {
    heard(hear('laserCut', made.at, ears));
  }

  // The laser is heard coming on and going off, and hums in between: higher and louder the
  // faster its beam swings.
  if (beam && !laser.beam) {
    heard(hear('laserOn', null, ears));
  } else if (!beam && laser.beam) {
    heard(hear('laserOff', null, ears));
  }
  happened.push({
    kind: 'loop',
    name: 'laserHum',
    tone: beam && hum(beamSwing(laser.beam, beam, dt)),
  });

  laser = { beam, stroke: swept.stroke, queued: swept.queued };
  const shownBeam: ShownBeam | null = beam && {
    origin: beam.origin,
    end: beamEnd(beam, swept.landed ?? beam.length),
    striking: swept.landed !== null || beam.blocked,
  };
  // And it sizzles where it lands, louder cutting into something.
  happened.push({
    kind: 'loop',
    name: 'laserSizzle',
    tone: sizzle({ striking: shownBeam?.striking ?? false, cutting: swept.landed !== null }),
  });

  // An enemy cut is down at once (`ENEMY_CUTTABLE`): it cries out like one shot down.
  const cutDown = newlyDown(enemies, swept.world.enemies);
  for (const enemy of cutDown) {
    heard(hear('enemyDown', enemy.position, ears));
    noises.push({ kind: 'cry', at: enemy.position });
  }
  enemies = swept.world.enemies;
  if (cutDown.length > 0) {
    enemiesDown += cutDown.length;
    happened.push({ kind: 'enemiesDown', total: enemiesDown });
    // A beat of slow motion: the clock's, not the rules' (R7).
    happened.push({ kind: 'cutDown' });
  }

  // 10. Enemy bolts fly, and hurt the player when they land: each type's take its share of its
  // weapon's damage off her (`boltDamage`), all together (`lib/damage.ts`). Then what her drones
  // repair, and her own healing.
  for (const definition of content.enemies) {
    const { id: type } = definition;
    const flown = stepFlight(bolts[type], {
      level,
      dt,
      targets: alive ? [{ id: PLAYER_TARGET, ...playerBox(player.position) }] : [],
      lifetime: boltLifetime(boltOf(setup, type)),
    });
    bolts = { ...bolts, [type]: flown.state };
    const damage = boltDamage(setup, definition);
    // Untouchable, a bolt still lands on the player, and hurts nothing.
    vitals = resolveDamage(
      { enemies, vitals },
      {
        damages: flown.hits.map(() => ({
          to: ROCKET.player,
          amount: damage,
          kind: 'shot',
          from: null,
        })),
        untouchable,
      },
    ).vitals;
  }
  // Her drones that repair her give back what they do (`squadRepair`): after this step's hurts, so
  // a hit is healed from the step it lands, and from the drones as part 5 moved them. Her own
  // regeneration waits on, a repair being no quiet spell (`repair` leaves `sinceHit` alone); the
  // two add up, clamped at her health, so their order changes nothing, and a repair before
  // `stepVitals` is never given to the fresh vitals of a respawn.
  const maxHealth = characterTuningOf(setup).health;
  vitals = repair(vitals, {
    points: squadRepair(drones, {
      kinds: droneKinds,
      patient: {
        position: player.position,
        health: vitals.health,
        maxHealth,
        alive: isAlive(vitals),
      },
      dt,
    }),
    maxHealth,
  });
  const ticked = stepVitals(vitals, { dt, maxHealth });
  vitals = ticked.vitals;
  if (alive && !isAlive(vitals)) {
    heard(hear('playerDown', null, ears));
    // Going down lets go of every weapon: a reload is called off, and a click kept is never
    // fired, down or back up. She comes back with every magazine full, the weapon she picked up
    // in her hands: a switch under way is over.
    weapons = unequipAll(weapons);
    ({ armed, switching } = settleSwitch({ armed, switching }));
    // A charge she was in is gone with her: its laser goes off, and it never fires.
    shownCharge = null;
  }

  if (ticked.respawned) {
    player = createPlayerState(level.spawn);
    heading = player.facing;
    // The drones come back with the player, rather than streak across the map to catch up.
    drones = createDrones(player.position, player.facing, squadPlanOf(setup));
    // Her magazines full again; her weapons' cooldowns run on as they were.
    weapons = refill(weapons);
    // Drawn where they are now, not swept there from where the step began.
    before = { ...before, player: player.position, drones };
    happened.push({ kind: 'respawned' });
  }

  // 11. The enemies' own sounds, now that this step has settled who moved, fought and fell.
  const sounded = stepEnemySounds(state.enemySounds, {
    before: before.enemies,
    after: enemies,
    tuning: tuning.enemies,
    sounds: tuning.enemySounds,
    seed: world.seed,
    dt,
  });
  for (const cue of sounded.cues) {
    const fileHeard = hearFrom(cue.volume, cue.at, listener);
    if (fileHeard) {
      happened.push({ kind: 'file', file: cue.file, heard: fileHeard });
    }
  }

  // Health is reported in whole points, when they change.
  const health = Math.ceil(vitals.health);
  if (health !== Math.ceil(state.vitals.health)) {
    happened.push({ kind: 'health', health });
  }

  return {
    state: {
      player,
      heading,
      vitals,
      armed,
      previousArmed,
      switching,
      weapons,
      shots,
      salvo,
      targeting,
      aim,
      laser,
      beam: shownBeam,
      charging: shownCharge,
      enemies,
      bolts,
      rockets,
      grenades,
      explosions,
      backblasts,
      enemySounds: sounded.tracks,
      drones,
      droneShots,
      interceptions,
      fragments,
      clatter: clattered.room,
      noises,
      enemiesDown,
      before,
    },
    events: happened,
    cameraYaw: controlled.cameraYaw,
  };
}

/** A named sound the step made, as the player hears it (`hear`). */
export interface SoundEvent {
  kind: 'sound';
  cue: SoundCue;
}

/** One of an enemy's own sounds: a recording, by its file name, as the player hears it. */
export interface FileSoundEvent {
  kind: 'file';
  file: string;
  heard: Heard;
}

/** A loop as it sounds this step, or `null` to stop it. Said every step, so nothing must stop it. */
export interface LoopEvent {
  kind: 'loop';
  name: LoopName;
  tone: LoopTone | null;
}

/**
 * A shot left the player's weapon: its muzzle flashes, and it kicks as `recoil` says (`null`: it
 * does not), the view with it. Drawing only (`lib/recoil.ts`).
 */
export interface PlayerFiredEvent {
  kind: 'playerFired';
  recoil: RecoilTuning | null;
}

/** Enemy `id` fired a bolt: its muzzle flashes. */
export interface EnemyFiredEvent {
  kind: 'enemyFired';
  id: number;
}

/** Enemies went down: `total` is how many have since the game started (the score). */
export interface EnemiesDownEvent {
  kind: 'enemiesDown';
  total: number;
}

/** The player's health changed, in whole points (0 = down). */
export interface HealthEvent {
  kind: 'health';
  health: number;
}

/** The player came back at the spawn: the camera cuts to her rather than gliding there. */
export interface RespawnedEvent {
  kind: 'respawned';
}

/** She picked another weapon: the one on `key`. A switch to it begins (`GameState.switching`). */
export interface ArmedEvent {
  kind: 'armed';
  key: WeaponKey;
}

/** Her launcher fired: it can fire again in `seconds`. */
export interface ReloadingEvent {
  kind: 'reloading';
  seconds: number;
}

/** Her laser cut an enemy down: the game slows for a beat (`beatScale`, R7). */
export interface CutDownEvent {
  kind: 'cutDown';
}

/**
 * A blast went off at `at`, reaching `radius`, from `weapon`'s rocket or grenade: the camera
 * shakes (`lib/shake.ts`), on real time, as the camera goes.
 */
export interface ExplodedEvent {
  kind: 'exploded';
  at: Vec3;
  radius: number;
  weapon: string;
}

/** What a step caused outside itself, in the order it happened. */
export type GameEvent =
  | SoundEvent
  | FileSoundEvent
  | LoopEvent
  | PlayerFiredEvent
  | EnemyFiredEvent
  | EnemiesDownEvent
  | HealthEvent
  | RespawnedEvent
  | ArmedEvent
  | ReloadingEvent
  | CutDownEvent
  | ExplodedEvent;
