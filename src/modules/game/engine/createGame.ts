import * as THREE from 'three';
import { createBackblastView } from '@/modules/game/engine/backblasts';
import { contactOf, createBeamMeet } from '@/modules/game/engine/beamMeet';
import {
  createCharacterView,
  setCharacterCondition,
  setCharacterOpacity,
  turnCharacter,
  type WeaponLook,
} from '@/modules/game/engine/character';
import { createChargeLaserView } from '@/modules/game/engine/chargeLaser';
import { createDroneView } from '@/modules/game/engine/drones';
import { createEnemyView } from '@/modules/game/engine/enemies';
import { createExplosionView } from '@/modules/game/engine/explosions';
import { createFollowCamera } from '@/modules/game/engine/followCamera';
import {
  createFragmentView,
  type Sliceable,
  sliceSolid,
  type SolidPiece,
  type SolidSource,
} from '@/modules/game/engine/fragments';
import type { FrameView, GameFrame, MakeOverlay } from '@/modules/game/engine/frame';
import { createGrenadeView } from '@/modules/game/engine/grenades';
import { createHeatView } from '@/modules/game/engine/heatView';
import { createKeyboardInput } from '@/modules/game/engine/input';
import { beamStyleOf, createLaserBeam, CUTTER } from '@/modules/game/engine/laserBeam';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
} from '@/modules/game/engine/physicsWorld';
import { createRocketView } from '@/modules/game/engine/rockets';
import { createShotView, type ShotView } from '@/modules/game/engine/shots';
import { createSoundPlayer } from '@/modules/game/engine/sound';
import { createStage } from '@/modules/game/engine/stage';
import { createTargetingView } from '@/modules/game/engine/targeting';
import { createTracerView } from '@/modules/game/engine/tracers';
import {
  type AssetProgress,
  type AssetStore,
  createAssetStore,
} from '@/modules/game/infra/assetStore';
import {
  type CharacterModel,
  characterModel,
  enemyModelsOf,
  type EnemyModels,
} from '@/modules/game/infra/characterModels';
import { CONTENT } from '@/modules/game/infra/content';
import {
  modelFileSize,
  type PropModels,
  propModelsOf,
  type WeaponModels,
  weaponModelsOf,
} from '@/modules/game/infra/propModels';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import type { CameraSettings, CameraView } from '@/modules/game/lib/camera';
import { characterOpacity } from '@/modules/game/lib/cameraCollision';
import { characterTuningOf } from '@/modules/game/lib/character';
import {
  beatScale,
  clampScale,
  type Clock,
  START_CLOCK,
  STEP,
  stepOnce as askForStep,
  tick,
} from '@/modules/game/lib/clock';
import { type Content, defaultTuning, type Loadout } from '@/modules/game/lib/content';
import { type LaserPort, PIECE_KIND } from '@/modules/game/lib/cuttables';
import { droneKindsOf } from '@/modules/game/lib/droneKinds';
import type { DroneKinds } from '@/modules/game/lib/drones';
import { type EnemyMode, type EnemyType, spawningTypes } from '@/modules/game/lib/enemies';
import {
  createGameState,
  ENEMY_CUTTABLE,
  type GameEvent,
  type GamePorts,
  gameSetup,
  type GameState,
  gunsOf,
  aimSpeedOf,
  aimAreaOf,
  aimTurnOf,
  chargeOf,
  herHeats,
  herMagazines,
  launcherWait,
  reloadingInHand,
  respawnEnemies,
  resquadGame,
  resquadSetup,
  retuneGame,
  retuneSetup,
  ROCKET_CUTTABLE,
  spreadOf,
  stepGame,
  switchesOf,
} from '@/modules/game/lib/game';
import { type AimTurn, aimTurnAt, spreadPixels } from '@/modules/game/lib/handling';
import {
  INITIAL_WEAPON_HUD,
  sameWeaponHud,
  type WeaponHud,
  weaponHud,
} from '@/modules/game/lib/hud';
import {
  type Drawn,
  drawnSwitch,
  inHand,
  switchShare,
  type WeaponKey,
} from '@/modules/game/lib/inventory';
import { facesCut } from '@/modules/game/lib/laser';
import { type RecoilTuning, viewKickOf } from '@/modules/game/lib/recoil';
import { NO_TALLY, type PlayedGame, tallyAfter } from '@/modules/game/lib/run';
import { jolt, type Shake, settle, shakeTurn, STILL } from '@/modules/game/lib/shake';
import { EMPTY_SHOTS } from '@/modules/game/lib/shooting';
import {
  addRay,
  costlier,
  type FrameSample,
  frameTimes,
  type GameStats,
  meterLaser,
  NO_RAYS,
  type RayCost,
  recordFrame,
  STATS,
} from '@/modules/game/lib/stats';
import type { Tuning } from '@/modules/game/lib/tuning';
import { isAlive, VITALS } from '@/modules/game/lib/vitals';
import {
  type CarriedWeapon,
  carriedBy,
  droneWeaponOf,
  laserOf,
  weaponOf,
} from '@/modules/game/lib/weaponRegistry';

/** Seconds the character takes to collapse when going down. */
const PLAYER_COLLAPSE = 0.6;

/**
 * How many lights the blasts throw at once, made with the game and dark when unused (adding a
 * light recompiles every material). None on a low tier, where each would be worked out for every
 * pixel of every lit surface: a glow on the ground stands in for it there.
 */
const BLAST_LIGHTS = 2;

/** How many lights the rockets' flames throw at once, made with the game as the blasts' are. */
const FLAME_LIGHTS = 1;

export interface Game {
  /** Change how the character, drones and enemies behave. Takes effect from the next step. */
  setTuning(tuning: Tuning): void;
  /**
   * Fly these drones with her from now on (types of drone by id, as `Loadout.drones`): those that
   * stay keep where they are, new ones fly out from over her head, and a respawn brings these
   * back. The workbench's arena turns its drones on and off with it; a player's change with a new
   * game.
   */
  setDrones(drones: readonly string[]): void;
  /**
   * Freeze the game (a menu is open) or carry on. While paused nothing moves and no time passes:
   * timers, cooldowns and bolts in flight all wait.
   */
  setPaused(paused: boolean): void;
  /**
   * How fast the game runs: 1 is full speed, 0.25 a quarter (`TIME_SCALE`, `lib/clock.ts`). The
   * steps come less often and the animations slow with them; the camera answers as quickly as
   * ever.
   */
  setTimeScale(scale: number): void;
  /** While paused, run exactly one step at the next frame (running, it does nothing). */
  stepOnce(): void;
  /** How much the enemies do (`EnemyMode`): fight, only patrol, or stand frozen. */
  setEnemyMode(mode: EnemyMode): void;
  /** The player untouchable: enemies' bolts still land on them, and take nothing off. */
  setUntouchable(untouchable: boolean): void;
  /** Bring every enemy back now, at the start of its patrol, as the game started them. */
  respawnEnemies(): void;
  /**
   * How the camera is set up (`CameraSettings`, the content's at the start), from the next
   * frame. It sits at their distance, facing and tilted as it was.
   */
  setCamera(camera: CameraSettings): void;
  /**
   * Put the camera at a tilt and a distance, facing as it does: the workbench shows what a
   * setting does. It stays there until the mouse tilts it.
   */
  lookFrom(view: CameraView): void;
  /**
   * Draw something over the game from the next frame (`make`: the admin's physics debug view),
   * synced after its views, or take it away (`null`). The one before is released. None by
   * default, and then it costs the frame nothing.
   */
  setOverlay(make: MakeOverlay | null): void;
  /**
   * Take the mouse: focus the game and lock the pointer to it, as a click on the game does. Call
   * it from a click or a key (not Escape): browsers lock the pointer only then.
   */
  play(): void;
  /**
   * What the game has come to so far: enemies down, the times she went down, and the seconds of
   * game time the rules ran (steps × `STEP`: none while paused, fewer while slowed). What a run
   * sends as the game ends; still there once the game is disposed.
   */
  played(): PlayedGame;
  dispose(): void;
}

/** How the game reports to the page (the HUD). Called from the game loop: keep them cheap. */
export interface GameEvents {
  /** An enemy went down; `total` is how many have gone down since the game started. */
  onEnemiesDown?(total: number): void;
  /**
   * The player's health changed in a step (whole points, 0 = down; her character's `health` is
   * full): a drop is a hit.
   */
  onPlayerHealth?(health: number): void;
  /**
   * Her health moved because her character's health was tuned while she is up (`retuneVitals`,
   * whole points): no hit, whichever way it went.
   */
  onHealthRetuned?(health: number): void;
  /**
   * What frames cost, every `STATS.every` seconds (the admin's readout). Without it, nothing is
   * measured.
   */
  onStats?(stats: GameStats): void;
  /**
   * How far along the models' files are: bytes fetched against their sizes, as that changes.
   * Done when `loaded` reaches `total`.
   */
  onLoading?(progress: AssetProgress): void;
  /**
   * The pointer was locked to the game (she aims with the mouse, the crosshair shows) or let go
   * (Escape, another window). Not called by `dispose()`.
   */
  onPointerLock?(locked: boolean): void;
  /**
   * Which of her weapons is in her hand (1 or 2) and how far her launcher has reloaded, when
   * either changes. A new game starts as `INITIAL_WEAPON_HUD`, and says nothing of it.
   */
  onWeapon?(weapon: WeaponHud): void;
  /**
   * How far from the middle of the view the next shot of the weapon in her hand may land, in
   * pixels (its spread, `spreadOf`: what the crosshair opens to), when that changes by half a
   * pixel. 0 for a weapon that does not spread; a new game starts at 0, and says nothing of it.
   */
  onSpread?(pixels: number): void;
  /**
   * How full the charge of the weapon in her hand is, 0 to 1 (`chargeOf`: what the charge
   * indicator shows), when that changes by a hundredth: 1 in the step it fires, 0 once it has
   * fired, been let go of or dropped. A new game starts at 0, and says nothing of it.
   */
  onCharge?(share: number): void;
  /**
   * How far from the middle of the view the aim area of the weapon in her hand reaches, in pixels
   * of the view as tall as it is drawn (`aimAreaOf`: where a charge locks onto an enemy, the circle
   * round the crosshair), when that changes by half a pixel. 0 for a weapon with none. Said on a
   * new game's first frame.
   */
  onAimArea?(pixels: number): void;
}

/** Bytes of models (.glb) the page has fetched, from the browser's own record of what it loaded. */
function modelBytesLoaded(): number {
  return performance
    .getEntriesByType('resource')
    .filter((entry) => new URL(entry.name, location.href).pathname.endsWith('.glb'))
    .reduce((sum, entry) => sum + (entry as PerformanceResourceTiming).decodedBodySize, 0);
}

export interface CreateGameParams {
  /**
   * The level to play, by its id: one of `content.levels` (`content/levels/<id>.json`). Its
   * blocks are what everything collides with, and its types of enemy the only ones that spawn.
   */
  level: string;
  events?: GameEvents;
  tuning?: Tuning;
  /**
   * What the game is made of: the types of enemy, the player, the drones, the named sounds.
   * Defaults to what ships (`CONTENT`); a test page can pass its own.
   */
  content?: Content;
  /**
   * Who plays, the weapons she carries, on her keys in its order, and the drones that fly with her
   * (`gameSetup`): the first character's own (`defaultCharacter`, `defaultLoadout`) unless given.
   * The game plays any loadout of her keys, and as many drones as it names; her caps are the
   * picker's to keep (`loadoutProblems`). Only the models of the weapons it carries are fetched,
   * as the game starts, besides those of the enemies that can spawn.
   */
  loadout?: Loadout;
  /**
   * The player's and the enemies' models: `null` draws the capsule and the robots. Defaults to
   * those `content` names (each definition's `model` folder: the player's is the character's the
   * loadout names).
   */
  playerModel?: CharacterModel | null;
  enemyModels?: Partial<EnemyModels>;
  /** Each prop's model, by its id: a block whose prop has none is drawn as its box. */
  propModels?: PropModels;
  /** Each weapon's model, by its id: a weapon with none is drawn from its look. */
  weaponModels?: WeaponModels;
  seed?: number;
  /**
   * Where the models' files come from: the page's store, shared with the editor's preview, so
   * nothing is fetched twice. Without one, the game makes its own (and disposes it).
   */
  assets?: AssetStore;
  /** How much the enemies do at the start (`Game.setEnemyMode`): they fight unless told. */
  enemyMode?: EnemyMode;
  /** Whether the player starts untouchable (`Game.setUntouchable`). */
  untouchable?: boolean;
  /**
   * Draw as a phone can (phase 6 of the slicer's plan): no shadows at all, which every mesh that
   * casts one is drawn again for. Unless told, a device whose main pointer is a finger
   * (`(pointer: coarse)`).
   */
  lowTier?: boolean;
}

/** Each type of drone as the rules take it, and the tuning it was made from. */
interface TunedKinds {
  tuning: Tuning;
  kinds: DroneKinds;
}

interface MeasureParams {
  timestamp: number;
  started: number;
  steps: number;
}

/**
 * Start the game inside `container`: the canvas is appended to it, and keyboard and mouse input
 * are read from it. `level` is the id of what is played, one of `content.levels`; `content`
 * what it is played with (the types of enemy, the characters, the drones, the sounds, the props), `events` how the game reports to the page, and
 * `tuning` how the character, drones and enemies behave at the start (the content's own by
 * default), `playerModel` what the player is drawn as (the capsule with `null`) and
 * `enemyModels` each type of enemy (a robot without one), `propModels` each prop (its blocks'
 * boxes without one), `weaponModels` each weapon (drawn from its look without one). `seed` is what the enemies' types are rolled from: random unless given, so each
 * game has another line-up. Browser-only (WebGL). Throws if WebGL is
 * unavailable. Everything it creates is released by `dispose()`, which the React side must call
 * on unmount.
 *
 * The rules are `stepGame` (`lib/game.ts`): this reads the input, calls it once a fixed step,
 * plays what it caused (`GameEvent`s) and draws the state it leaves.
 */
export function createGame(
  container: HTMLElement,
  {
    level: levelId,
    content = CONTENT,
    loadout,
    events = {},
    tuning: initialTuning = defaultTuning(content),
    playerModel,
    enemyModels = enemyModelsOf(content.enemies),
    propModels = propModelsOf(content.props),
    weaponModels = weaponModelsOf(content.weapons),
    seed = Math.floor(Math.random() * 2 ** 32),
    assets,
    enemyMode = 'fighting',
    untouchable = false,
    lowTier = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
  }: CreateGameParams,
): Game {
  /** What the game is played on and with: changed only by the handle (tuning, mode…). */
  let setup = gameSetup({
    content,
    loadout,
    level: levelId,
    tuning: initialTuning,
    seed,
    mode: enemyMode,
    untouchable,
  });
  /** The whole game, as the last step left it. */
  let state: GameState = createGameState(setup);
  const { level, carried, character: playerCharacter } = setup;
  /** The weapon in her hands as a game starts: the first she carries. */
  const [first] = carried;
  // The page's store, shared with the editor's preview; without one, a store of its own.
  const store = assets ?? createAssetStore({ sizeOf: modelFileSize });
  const stopLoading = store.subscribe(() => events.onLoading?.(store.progress()));
  let paused = false;
  /** How fast the game runs (`lib/clock.ts`). */
  let timeScale = 1;
  /** Real seconds into a beat of slow motion (R7): none going until a kill sets it to 0. */
  let beat = Infinity;
  // The renderer, its canvas in the container, and the scene with the level in it.
  const stage = createStage(container, {
    level,
    props: content.props,
    models: propModels,
    store,
    lowTier,
  });
  const { renderer, scene } = stage;

  const characterView = createCharacterView(
    // Unless given, the model of the character the loadout names.
    playerModel === undefined ? characterModel(playerCharacter.model) : playerModel,
    {
      hold: first.hold,
      design: first.design,
      weaponModel: weaponModels[first.weapon.id] ?? null,
      // Every weapon she carries is fetched now, so none is drawn without its model as she first
      // takes it up; those she does not carry never are.
      carriedModels: carried.map(({ weapon }) => weaponModels[weapon.id] ?? null),
      clips: playerCharacter.clips,
    },
    store,
  );
  const character = characterView.root;
  scene.add(character);
  /**
   * The weapon in her hands as drawn, and how far up (`drawnSwitch`: the rules' switch, run on as
   * far as the frame is ahead of them), and the key of the one her view holds now.
   */
  let drawn: Drawn = { key: state.armed, up: 1 };
  let wielded: WeaponKey = 1;

  /**
   * What the frame is drawn from: the camera, turned by the shake of a blast (`lib/shake.ts`).
   * The aim, the views and the camera's own rules read `camera`, never this: a shake is only seen.
   */
  const seen = new THREE.PerspectiveCamera();
  /** How shaken the view is, on real time. */
  let shake: Shake = STILL;
  /** How her last shot kicks the view (`null`: it does not), and real seconds since it. */
  let viewKick: RecoilTuning | null = null;
  let sinceKick = 0;
  /**
   * How far the weapon in her hand has turned her aim (`aimTurnOf`), as the last step began and
   * as it left it: the view is turned by it, between the two, so the middle of what is drawn is
   * where its next shot goes. Only seen: the aim ray is the camera's.
   */
  let turnFrom: AimTurn | null = null;
  let turnTo: AimTurn | null = null;

  const input = createKeyboardInput(container);
  const mouse = createMouseLook(container, {
    camera: content.camera.settings,
    onLockChange: (locked) => events.onPointerLock?.(locked),
  });
  /** The camera behind her: the content's lens, until the handle gives another (`setCamera`). */
  const follow = createFollowCamera({
    lens: content.camera.settings,
    mouse,
    blocks: level.blocks,
  });
  const { camera } = follow;
  // The library: any recording the editor gives an enemy can be played by its file name.
  const sound = createSoundPlayer(container, { sounds: content.sounds, library: SOUND_FILES });
  /** Her guns, each drawing its shots as its own look: those in flight, and its tracers. */
  const guns = gunsOf(setup);
  const shotViews: Record<string, ShotView> = Object.fromEntries(
    guns.map((id) => [id, createShotView(scene, weaponOf(content.weapons, id).shot)]),
  );
  // A hitscan gun's shots, drawn running from her muzzle to what they hit.
  const tracerViews = Object.fromEntries(
    guns.map((id) => [id, createTracerView(scene, weaponOf(content.weapons, id).shot)]),
  );
  const enemyView = createEnemyView(scene, {
    definitions: content.enemies,
    weapons: content.weapons,
    models: enemyModels,
    weaponModels,
    store,
  });
  // Only the types that can spawn are fetched.
  enemyView.want(spawningTypes(setup.world.roster));
  /** Each type's bolts, drawn as its weapon's shots. */
  const types = content.enemies.map(({ id }) => id);
  const boltViews: Record<EnemyType, ShotView> = Object.fromEntries(
    content.enemies.map((definition) => [
      definition.id,
      createShotView(scene, carriedBy(definition, content.weapons).weapon.shot),
    ]),
  );

  const droneView = createDroneView(scene, { definitions: content.drones });
  /** The types of drone as the drones' view asks them, made again only when the tuning changes. */
  let tunedKinds: TunedKinds | null = null;
  const droneKindsAt = (tuning: Tuning): DroneKinds => {
    if (tunedKinds?.tuning !== tuning) {
      tunedKinds = { tuning, kinds: droneKindsOf({ content, tuning }) };
    }

    return tunedKinds.kinds;
  };
  /**
   * Each type of drone's shots, drawn as its weapon's shots: only the types that carry one (one
   * with none never fires).
   */
  const armedDrones = content.drones.flatMap((definition) => {
    const weapon = droneWeaponOf(definition, content.weapons);
    return weapon ? [{ type: definition.id, shot: weapon.shot }] : [];
  });
  const droneTypes = armedDrones.map(({ type }) => type);
  const droneShotViews: Record<string, ShotView> = Object.fromEntries(
    armedDrones.map(({ type, shot }) => [type, createShotView(scene, shot)]),
  );

  // The player's laser, its beam as its weapon's shot says, and the pieces of what it has cut up.
  const herLaser = laserOf(carried);
  const laserView = createLaserBeam(scene, herLaser ? beamStyleOf(herLaser.weapon.shot) : CUTTER);
  const fragmentView = createFragmentView(scene);
  // Rockets in flight, drawn as the launcher that fired each says.
  const rocketView = createRocketView(scene, {
    weapons: content.weapons,
    lights: lowTier ? 0 : FLAME_LIGHTS,
  });
  // Grenades, where the physics engine's world has them.
  const grenadeView = createGrenadeView(scene, { weapons: content.weapons });
  // Her weapon's heat at its muzzle: a glow as it heats, smoke once it overheats.
  const heatView = createHeatView(scene);
  // The warning laser of a weapon she charges, from her muzzle along her aim.
  const chargeLaserView = createChargeLaserView(scene, { weapons: content.weapons });
  // The salvo she charges or sends: its circle on the ground, and the arc to it.
  const targetingView = createTargetingView(scene, { weapons: content.weapons, ground: level });
  // The explosions going off, a rocket's or a grenade's, in the colours of its weapon.
  const explosionView = createExplosionView(scene, {
    weapons: content.weapons,
    blocks: level.blocks,
    lights: lowTier ? 0 : BLAST_LIGHTS,
  });
  // The backblasts behind the tubes that fire rockets: a flash, then fire, smoke and dust.
  const backblastView = createBackblastView(scene, { blocks: level.blocks });

  /** The laser's rays in the step running, and in the costliest step since the last report. */
  let stepRays: RayCost = NO_RAYS;
  let worstRays: RayCost = NO_RAYS;
  /** Seconds the last cut took, `null` before the first. */
  let lastCut: number | null = null;

  /** What draws each kind of thing the laser cuts: its solid, put where the step has it. */
  const cuttableViews: Record<string, SolidSource> = {
    [ENEMY_CUTTABLE.kind]: enemyView,
    [ROCKET_CUTTABLE.kind]: rocketView,
    [PIECE_KIND]: fragmentView,
  };

  /** Where the rules' rays meet the meshes on screen: apart from drawing the beam. */
  const meeting = createBeamMeet();
  /** The laser's work on the meshes on screen. */
  const laser: LaserPort<Sliceable, SolidPiece> = {
    // Each kind of thing the laser cuts, by the view that draws it.
    solid: (target, at) => cuttableViews[target.kind]?.solid(target.id, at) ?? null,
    meet: (ray) => meeting.meet(ray),
    contact: (hit, direction) => contactOf(hit, direction),
    // As far as the beam went: the faces of the plane it did not go across hold together. A cut
    // made bursts along its edge.
    slice: (solid, cut) => {
      const sliced = sliceSolid(
        solid,
        { ...cut, through: (faces) => facesCut(cut, faces) },
        { marks: fragmentView.marks() },
      );
      if (sliced) {
        laserView.burst(sliced);
      }

      return sliced;
    },
    addPiece: (id, piece, at) => fragmentView.add(id, piece, at),
  };

  /** What the step asks of the engine: the laser's port, timed only when the page wants stats. */
  const ports: GamePorts<Sliceable, SolidPiece> = {
    laser: events.onStats
      ? meterLaser(laser, {
          now: () => performance.now() / 1000,
          ray: (seconds) => {
            stepRays = addRay(stepRays, seconds);
          },
          cut: (seconds) => {
            lastCut = seconds;
          },
        })
      : laser,
  };

  /**
   * The physics engine's world for this level: Rapier is WebAssembly, fetched apart, so the game
   * starts without it and the step is given it once it is in. A game disposed meanwhile never
   * builds one; one that fails to load is reported, and the game plays on without it.
   */
  let physics: PhysicsWorld | null = null;
  let disposed = false;
  /** Drawn over the game from outside (`setOverlay`): none but the admin's debug view. */
  let overlay: FrameView | null = null;
  loadPhysics().then(
    (rapier) => {
      if (!disposed) {
        physics = createPhysicsWorld(rapier, { level });
        ports.bodies = physics;
      }
    },
    (error: unknown) => {
      console.warn('The physics engine did not load: the game plays on without it.', error);
    },
  );

  function placeCharacter({ state: { before, player }, alpha, elapsed: frameTime }: GameFrame) {
    const previous = before.player;
    character.position.set(
      previous.x + (player.position.x - previous.x) * alpha,
      previous.y + (player.position.y - previous.y) * alpha,
      previous.z + (player.position.z - previous.z) * alpha,
    );

    turnCharacter(character, player.facing, frameTime);
  }

  stage.fit(camera);

  /**
   * The player: her character placed between the last two steps and drawn, then the camera
   * placed behind her (the views after this one read it), then how she fares (a hit's flash,
   * going down).
   */
  const playerView: FrameView = {
    sync(frame) {
      const { state: now, tuning, elapsed, real, owed, respawned: cut } = frame;
      const { player, vitals } = now;
      // A switch: the weapon in her hands goes down, and at the bottom the one picked takes its
      // place and comes up. Drawn from the rules' switch, which never reads this.
      drawn = drawnSwitch(now, { carried, switches: switchesOf(setup), ahead: owed });
      if (drawn.key !== wielded) {
        wielded = drawn.key;
        characterView.wield(lookOf(inHand(carried, wielded)));
      }
      placeCharacter(frame);
      characterView.sync({
        player,
        alive: isAlive(vitals),
        frameTime: elapsed,
        tuning: characterTuningOf({ tuning, character: playerCharacter }),
        aim: now.aim,
        // Two drones under her feet: she stands on them while they push her up.
        lifted: now.drones.some((drone) => drone.lifting),
        reloading: reloadingInHand(setup, now),
        up: drawn.up,
      });
      follow.place({ character, frameTime: real, snap: cut });
      // Down, the model's death clip shows it; without one, the body squashes and fades.
      const collapse =
        vitals.downFor === null || characterView.hasDeath()
          ? 0
          : Math.min(1, vitals.downFor / PLAYER_COLLAPSE);
      setCharacterCondition(character, vitals.hurt / VITALS.hurtFlash, collapse);
      if (collapse > 0) {
        setCharacterOpacity(character, Math.min(characterOpacity(follow.distance()), 1 - collapse));
      }
    },
    dispose: () => characterView.dispose(),
  };

  /** Everything drawn from the state, in the order it is drawn: the player's first. */
  const views: FrameView[] = [
    playerView,
    {
      sync: ({ state: now, alpha, elapsed, tuning }) =>
        enemyView.sync({
          previous: now.before.enemies,
          current: now.enemies,
          alpha,
          step: STEP,
          frameTime: elapsed,
          camera,
          tuning: tuning.enemies,
          player: isAlive(now.vitals) ? character.position : null,
        }),
      dispose: () => enemyView.dispose(),
    },
    {
      sync: ({ state: now, alpha, elapsed, tuning }) => {
        const her = characterTuningOf({ tuning, character: playerCharacter });
        droneView.sync({
          previous: now.before.drones,
          current: now.drones,
          alpha,
          frameTime: elapsed,
          camera,
          fade: follow.lens(),
          powered: isAlive(now.vitals),
          kinds: droneKindsAt(tuning),
          patient: {
            position: now.player.position,
            health: now.vitals.health,
            maxHealth: her.health,
            alive: isAlive(now.vitals),
          },
          // Her model as the player's view placed it this frame (it is drawn first): a repair
          // beam ends on her, not where the last step left her.
          owner: { feet: character.position, height: her.height },
        });
      },
      dispose: () => droneView.dispose(),
    },
    ...guns.map((id): FrameView => ({
      sync: ({ state: now, owed }) => shotViews[id].sync(now.shots[id] ?? EMPTY_SHOTS, owed),
      dispose: () => shotViews[id].dispose(),
    })),
    ...guns.map((id): FrameView => ({
      sync: ({ state: now, owed }) =>
        tracerViews[id].sync((now.shots[id] ?? EMPTY_SHOTS).tracers, owed),
      dispose: () => tracerViews[id].dispose(),
    })),
    ...types.map((type): FrameView => ({
      sync: ({ state: now, owed }) => boltViews[type].sync(now.bolts[type], owed),
      dispose: () => boltViews[type].dispose(),
    })),
    ...droneTypes.map((type): FrameView => ({
      sync: ({ state: now, owed }) => droneShotViews[type].sync(now.droneShots[type], owed),
      dispose: () => droneShotViews[type].dispose(),
    })),
    {
      sync: ({ state: now, owed, elapsed, camera: eye }) =>
        rocketView.sync({ rockets: now.rockets, ahead: owed, elapsed, camera: eye }),
      dispose: () => rocketView.dispose(),
    },
    {
      sync: ({ state: now, alpha, elapsed, camera: eye }) =>
        grenadeView.sync({
          grenades: now.grenades,
          before: now.before.grenades,
          alpha,
          elapsed,
          camera: eye,
        }),
      dispose: () => grenadeView.dispose(),
    },
    {
      sync: ({ state: now, alpha, elapsed, camera: eye }) =>
        targetingView.sync({
          targeting: now.targeting,
          before: now.before.targeting,
          alpha,
          elapsed,
          camera: eye,
        }),
      dispose: () => targetingView.dispose(),
    },
    {
      sync: ({ state: now, owed, camera: eye }) =>
        explosionView.sync({ explosions: now.explosions, ahead: owed, camera: eye }),
      dispose: () => explosionView.dispose(),
    },
    {
      sync: ({ state: now, owed, camera: eye }) =>
        backblastView.sync({ backblasts: now.backblasts, ahead: owed, camera: eye }),
      dispose: () => backblastView.dispose(),
    },
    {
      sync: ({ state: now, alpha, elapsed }) => {
        // The cuts cool on the game's time: slowed with it, still while it is paused.
        fragmentView.advance(elapsed);
        fragmentView.sync(now.before.fragments, now.fragments, alpha);
      },
      dispose: () => fragmentView.dispose(),
    },
    {
      // The beam leaves the muzzle where the weapon is drawn: a little behind where the step has
      // it, and still coming up in the first moments. So it is drawn after her.
      sync: ({ state: now, elapsed }) =>
        laserView.sync(now.beam && { ...now.beam, origin: characterView.muzzle() }, elapsed),
      dispose: () => laserView.dispose(),
    },
    {
      // Her weapon's heat, at its muzzle where it is drawn: after her too.
      sync: ({ state: now, elapsed, camera: eye }) =>
        heatView.sync({
          heats: herHeats(setup, now),
          // The weapon in her hands: the one going away, while a switch has it there.
          armed: drawn.key,
          drawn: isAlive(now.vitals),
          muzzle: characterView.muzzle(),
          elapsed,
          camera: eye,
        }),
      dispose: () => heatView.dispose(),
    },
    {
      // The warning laser leaves the muzzle where the weapon is drawn, as her laser's beam does:
      // after her.
      sync: ({ state: now, elapsed }) =>
        chargeLaserView.sync({
          charging: now.charging,
          muzzle: characterView.muzzle(),
          elapsed,
        }),
      dispose: () => chargeLaserView.dispose(),
    },
  ];

  character.rotation.y = state.player.facing;
  placeCharacter({
    state,
    tuning: setup.tuning,
    alpha: 1,
    elapsed: 0,
    real: 0,
    owed: 0,
    respawned: false,
    camera,
  });
  follow.place({ character, frameTime: 0, snap: true });

  const timer = new THREE.Timer();
  // Page Visibility: a hidden tab resumes with a zero delta instead of one huge frame.
  timer.connect(document);
  /** How much game time is owed to the rules, and the single steps asked for while paused. */
  let clock: Clock = START_CLOCK;
  /** Set on the step the player comes back, so the camera cuts to the spawn instead of gliding. */
  let respawned = false;
  /** What the game has come to (`Game.played`): its steps are its game time. */
  let tally = NO_TALLY;
  let stepsRun = 0;
  /** Seconds her launcher waited from its last rocket, and her weapons as last reported. */
  let cooldown = 0;
  let weaponShown: WeaponHud = INITIAL_WEAPON_HUD;
  /** Pixels the crosshair was last told to open to (`events.onSpread`). */
  let spreadShown = 0;
  /** How full her charge was last said to be (`events.onCharge`), to the hundredth. */
  let chargeShown = 0;
  /** Pixels the aim area was last said to reach (`events.onAimArea`); none yet, so said at once. */
  let aimAreaShown = -1;
  /** The last second of frames, when the page wants stats (`events.onStats`). */
  let frames: FrameSample[] = [];
  let lastFrameAt: number | null = null;
  let nextReport = 0;

  /** How she holds `carried`, and with which model: what her view draws it with. */
  const lookOf = ({ hold, design, weapon }: CarriedWeapon): WeaponLook => ({
    hold,
    design,
    weaponModel: weaponModels[weapon.id] ?? null,
  });

  /** Report her weapons when what the HUD shows of them changes. */
  function reportWeapon() {
    const now = weaponHud({
      armed: state.armed,
      reload: launcherWait(setup, state),
      cooldown,
      magazines: herMagazines(setup, state),
      heats: herHeats(setup, state),
      switching: switchShare(state),
    });

    if (!sameWeaponHud(now, weaponShown)) {
      weaponShown = now;
      events.onWeapon?.(now);
    }
  }

  /**
   * How far from the middle of the view a cone of `degrees` round the aim reaches, in pixels of the
   * view as tall as it is drawn, to the nearest half pixel: as wide on the screen at any distance.
   */
  function pixelsOf(degrees: number): number {
    return (
      Math.round(
        2 *
          spreadPixels({ cone: degrees, fieldOfView: camera.fov, height: container.clientHeight }),
      ) / 2
    );
  }

  /**
   * Report how far the crosshair opens (her weapon's spread) and how far its aim area reaches,
   * each in pixels when that changes; and aim the mouse at the speed of the weapon in her hand.
   */
  function reportAim() {
    mouse.setAimSpeed(aimSpeedOf(setup, state.armed));
    const pixels = pixelsOf(spreadOf(setup, state));
    const area = pixelsOf(aimAreaOf(setup, state));

    if (pixels !== spreadShown) {
      spreadShown = pixels;
      events.onSpread?.(pixels);
    }
    if (area !== aimAreaShown) {
      aimAreaShown = area;
      events.onAimArea?.(area);
    }
  }

  /** Report how full her charge is, to the hundredth, when that changes. */
  function reportCharge() {
    const share = Math.round(chargeOf(state) * 100) / 100;

    if (share !== chargeShown) {
      chargeShown = share;
      events.onCharge?.(share);
    }
  }

  /** Play what a step caused outside itself: sounds, muzzle flashes, the score, health. */
  function play(happened: readonly GameEvent[]) {
    for (const event of happened) {
      switch (event.kind) {
        case 'sound':
          sound.play(event.cue);
          break;
        case 'file':
          sound.playFile(event.file, event.heard);
          break;
        case 'loop':
          sound.loop(event.name, event.tone);
          break;
        case 'playerFired':
          characterView.fire(event.recoil);
          if (event.recoil) {
            viewKick = event.recoil;
            sinceKick = 0;
          }
          break;
        case 'enemyFired':
          enemyView.fire(event.id);
          break;
        case 'enemiesDown':
          events.onEnemiesDown?.(event.total);
          break;
        case 'health':
          events.onPlayerHealth?.(event.health);
          break;
        case 'respawned':
          respawned = true;
          break;
        // A pick ('armed') is drawn from the switch it begins (`playerView`), not here.
        case 'reloading':
          cooldown = event.seconds;
          break;
        case 'cutDown':
          // Another kill starts the beat again; beats never stack.
          beat = 0;
          break;
        case 'exploded':
          shake = jolt(shake, { at: event.at, radius: event.radius, from: state.player.position });
          break;
      }
    }
  }

  /** Record a frame drawn at `timestamp` (ms) after `steps` steps, and report every so often. */
  function measure({ timestamp, started, steps }: MeasureParams) {
    if (!events.onStats) {
      return;
    }

    const at = timestamp / 1000;
    if (lastFrameAt !== null) {
      const work = (performance.now() - started) / 1000;
      frames = recordFrame(frames, { at, interval: at - lastFrameAt, work, steps });
    }
    lastFrameAt = at;

    if (at >= nextReport) {
      nextReport = at + STATS.every;
      const { render, memory } = renderer.info;
      events.onStats({
        frames: frameTimes(frames),
        drawCalls: render.calls,
        triangles: render.triangles,
        geometries: memory.geometries,
        textures: memory.textures,
        pieces: state.fragments.bodies.length,
        pieceTriangles: fragmentView.triangles(),
        lastCut,
        rays: worstRays,
        modelBytes: modelBytesLoaded(),
      });
      worstRays = NO_RAYS;
    }
  }

  renderer.setAnimationLoop((timestamp) => {
    const started = performance.now();
    let steps = 0;
    timer.update(timestamp);
    // Paused, no time passes: nothing steps but what was asked for one at a time, and nothing is
    // saved up to step on resuming. Slowed, the steps come less often, and so does the animation:
    // by the speed it is set to, and the beat of slow motion after a kill, on real time.
    const ticked = tick(clock, {
      frameTime: timer.getDelta(),
      scale: timeScale * beatScale(beat, characterTuningOf(setup)),
      paused,
    });
    clock = ticked.clock;
    const { elapsed, real, alpha } = ticked;
    beat += real;

    for (let step = 0; step < ticked.steps; step++) {
      const orbit = mouse.orbit();
      stepRays = NO_RAYS;
      turnFrom = aimTurnOf(setup, state);
      const stepped = stepGame(state, {
        input: {
          intent: input.read(),
          cameraYaw: orbit.yaw,
          trigger: mouse.readTrigger(),
          aim: follow.aimRay(),
          pick: input.readWeaponKey(),
          swap: input.readSwapKey(),
          reload: input.readReloadKey(),
          run: input.running(),
        },
        dt: STEP,
        setup,
        ports,
      });
      // The arrow keys turn the camera as the mouse does.
      mouse.setOrbit({ ...orbit, yaw: stepped.cameraYaw });
      state = stepped.state;
      turnTo = aimTurnOf(setup, state);
      worstRays = costlier(worstRays, stepRays);
      play(stepped.events);
      tally = tallyAfter(tally, stepped.events);
      steps += 1;
      stepsRun += 1;
    }
    reportWeapon();
    reportAim();
    reportCharge();

    // What answers the player (the camera) goes by real time; what the game does (the bodies,
    // the beam, the pieces) by game time, so it slows and stops with the game.
    const frame: GameFrame = {
      state,
      tuning: setup.tuning,
      alpha,
      elapsed,
      real,
      owed: clock.owed,
      respawned,
      camera,
    };
    for (const view of views) {
      view.sync(frame);
    }
    overlay?.sync(frame);
    respawned = false;
    // The frame is drawn from the camera turned by the shake, her last shot's kick and how far her
    // weapon's recoil has turned her aim (up, then right, as `turnAim` turns the shot's ray); the
    // camera itself stays still, so none of them moves the aim ray.
    shake = settle(shake, real);
    sinceKick += real;
    const turn = shakeTurn(shake, follow.lens().shake);
    const aimed = aimTurnAt(turnFrom, turnTo, alpha);
    seen.copy(camera, false);
    seen.rotateX(
      turn.pitch + (viewKick ? viewKickOf(viewKick, sinceKick) : 0) + (aimed.up * Math.PI) / 180,
    );
    seen.rotateY(turn.yaw - (aimed.right * Math.PI) / 180);
    seen.rotateZ(turn.roll);
    seen.updateMatrixWorld();
    renderer.render(scene, seen);
    measure({ timestamp, started, steps });
  });

  return {
    setTuning(next) {
      // In whole points, as the step reports it.
      const shown = Math.ceil(state.vitals.health);
      state = retuneGame(state, { from: setup.tuning, to: next, character: setup.character });
      if (Math.ceil(state.vitals.health) !== shown) {
        events.onHealthRetuned?.(Math.ceil(state.vitals.health));
      }
      setup = retuneSetup(setup, next);
      // A type given a share loads now, before the first of it spawns.
      enemyView.want(spawningTypes(setup.world.roster));
    },

    setDrones(drones) {
      setup = resquadSetup(setup, drones);
      state = resquadGame(state, setup);
    },

    setPaused(next) {
      paused = next;
      // Nothing steps while paused, so nothing would stop the hum: the next step starts it again.
      if (paused) {
        sound.hush();
      }
    },

    setTimeScale(scale) {
      timeScale = clampScale(scale);
    },

    stepOnce() {
      if (paused) {
        clock = askForStep(clock);
      }
    },

    setEnemyMode(mode) {
      setup = { ...setup, mode };
    },

    setUntouchable(next) {
      setup = { ...setup, untouchable: next };
    },

    respawnEnemies() {
      state = respawnEnemies(state, setup.world);
    },

    setCamera(next) {
      follow.setLens(next);
    },

    lookFrom(view) {
      mouse.lookFrom(view);
    },

    setOverlay(make) {
      overlay?.dispose();
      overlay = make ? make({ scene, setup: () => setup, physics: () => physics }) : null;
    },

    play() {
      mouse.lock();
    },

    played() {
      return { ...tally, gameSeconds: stepsRun * STEP };
    },

    dispose() {
      disposed = true;
      renderer.setAnimationLoop(null);
      stopLoading();
      for (const view of views) {
        view.dispose();
      }
      overlay?.dispose();
      overlay = null;
      input.dispose();
      mouse.dispose();
      sound.dispose();
      timer.dispose();
      ports.bodies = undefined;
      physics?.dispose();
      physics = null;
      // The props' models, the scene's meshes, the renderer, its GL context and the canvas.
      stage.dispose();
      if (!assets) {
        store.dispose();
      }
    },
  };
}
