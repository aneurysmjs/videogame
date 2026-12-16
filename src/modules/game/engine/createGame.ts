import * as THREE from 'three';
import {
  createCharacterView,
  setCharacterCondition,
  setCharacterOpacity,
  type WeaponLook,
} from '@/modules/game/engine/character';
import { createDroneView } from '@/modules/game/engine/drones';
import { createEnemyView } from '@/modules/game/engine/enemies';
import { createExplosionView } from '@/modules/game/engine/explosions';
import {
  createFragmentView,
  type Sliceable,
  sliceSolid,
  type SolidPiece,
  type SolidSource,
} from '@/modules/game/engine/fragments';
import type { FrameView, GameFrame, MakeOverlay } from '@/modules/game/engine/frame';
import { createGrenadeView } from '@/modules/game/engine/grenades';
import { createKeyboardInput } from '@/modules/game/engine/input';
import { contactOf, createLaserBeam } from '@/modules/game/engine/laserBeam';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
} from '@/modules/game/engine/physicsWorld';
import { createRocketView } from '@/modules/game/engine/rockets';
import { createShotView, type ShotView } from '@/modules/game/engine/shots';
import { createSoundPlayer } from '@/modules/game/engine/sound';
import { createTargetingView } from '@/modules/game/engine/targeting';
import { createWorld } from '@/modules/game/engine/world';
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
import { type CameraSettings, type CameraView, catchUp } from '@/modules/game/lib/camera';
import {
  approachDistance,
  characterOpacity,
  clearDistance,
  clearShoulder,
} from '@/modules/game/lib/cameraCollision';
import {
  beatScale,
  clampScale,
  type Clock,
  START_CLOCK,
  STEP,
  stepOnce as askForStep,
  tick,
} from '@/modules/game/lib/clock';
import {
  type CarriedWeapon,
  carriedBy,
  type Content,
  defaultTuning,
} from '@/modules/game/lib/content';
import { type LaserPort, PIECE_KIND } from '@/modules/game/lib/cuttables';
import { type EnemyMode, type EnemyType, spawningTypes } from '@/modules/game/lib/enemies';
import {
  type AimRay,
  createGameState,
  ENEMY_CUTTABLE,
  type GameEvent,
  type GamePorts,
  gameSetup,
  type GameState,
  herMagazines,
  inHand,
  reloadingInHand,
  respawnEnemies,
  retuneGame,
  retuneSetup,
  ROCKET_CUTTABLE,
  stepGame,
} from '@/modules/game/lib/game';
import {
  INITIAL_WEAPON_HUD,
  sameWeaponHud,
  type WeaponHud,
  weaponHud,
} from '@/modules/game/lib/hud';
import { facesCut } from '@/modules/game/lib/laser';
import { orbitOffset } from '@/modules/game/lib/orbit';
import { type RecoilTuning, viewKickOf } from '@/modules/game/lib/recoil';
import { NO_TALLY, type PlayedGame, tallyAfter } from '@/modules/game/lib/run';
import { jolt, type Shake, settle, shakeTurn, STILL } from '@/modules/game/lib/shake';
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

const TURN_FOLLOW = 0.9999;

/** Seconds the character takes to collapse when going down. */
const PLAYER_COLLAPSE = 0.6;

/**
 * How many lights the blasts throw at once, made with the game and dark when unused (adding a
 * light recompiles every material). None on a low tier, where each would be worked out for every
 * pixel of every lit surface: a glow on the ground stands in for it there.
 */
const BLAST_LIGHTS = 2;

export interface Game {
  /** Change how the character, drones and enemies behave. Takes effect from the next step. */
  setTuning(tuning: Tuning): void;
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
  /** The player's health changed (whole points, 0 = down; `VITALS.maxHealth` is full). */
  onPlayerHealth?(health: number): void;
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
   * The player's and the enemies' models: `null` draws the capsule and the robots. Defaults to
   * those `content` names (each definition's `model` folder).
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

interface MeasureParams {
  timestamp: number;
  started: number;
  steps: number;
}

/**
 * Start the game inside `container`: the canvas is appended to it, and keyboard and mouse input
 * are read from it. `level` is the id of what is played, one of `content.levels`; `content`
 * what it is played with (the types of enemy, the player, the drones, the sounds, the props), `events` how the game reports to the page, and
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
    events = {},
    tuning: initialTuning = defaultTuning(content),
    playerModel = characterModel(content.player.model),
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
    level: levelId,
    tuning: initialTuning,
    seed,
    mode: enemyMode,
    untouchable,
  });
  /** The whole game, as the last step left it. */
  let state: GameState = createGameState(setup);
  const { level, hers } = setup;
  // The page's store, shared with the editor's preview; without one, a store of its own.
  const store = assets ?? createAssetStore({ sizeOf: modelFileSize });
  const stopLoading = store.subscribe(() => events.onLoading?.(store.progress()));
  let paused = false;
  /** How fast the game runs (`lib/clock.ts`). */
  let timeScale = 1;
  /** Real seconds into a beat of slow motion (R7): none going until a kill sets it to 0. */
  let beat = Infinity;
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = !lowTier;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.style.display = 'block';
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9ccbea');
  scene.fog = new THREE.Fog('#9ccbea', 30, 70);
  // Its props are fetched through the store, and counted by the loading bar.
  const world = createWorld(level, { props: content.props, models: propModels, store });
  scene.add(world.root);

  const characterView = createCharacterView(
    playerModel,
    {
      hold: hers.hold,
      design: hers.design,
      weaponModel: weaponModels[hers.weapon.id] ?? null,
      clips: content.player.clips,
    },
    store,
  );
  const character = characterView.root;
  scene.add(character);

  /** How the camera is set up: the content's, until the handle gives another (`setCamera`). */
  let lens: CameraSettings = content.camera.settings;
  const camera = new THREE.PerspectiveCamera(lens.fieldOfView, 1, 0.1, 200);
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

  const input = createKeyboardInput(container);
  const mouse = createMouseLook(container, {
    camera: lens,
    onLockChange: (locked) => events.onPointerLock?.(locked),
  });
  // The library: any recording the editor gives an enemy can be played by its file name.
  const sound = createSoundPlayer(container, { sounds: content.sounds, library: SOUND_FILES });
  const shots = createShotView(scene, hers.weapon.shot);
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

  const droneView = createDroneView(scene);
  const droneShotView = createShotView(scene, content.drones.shot);

  // The player's laser, and the pieces of what it has cut up.
  const laserView = createLaserBeam(scene);
  const fragmentView = createFragmentView(scene);
  // Rockets in flight, drawn as the launcher that fired each says.
  const rocketView = createRocketView(scene, { weapons: content.weapons });
  // Grenades, where the physics engine's world has them.
  const grenadeView = createGrenadeView(scene, { weapons: content.weapons });
  // The salvo she charges or sends: its circle on the ground, and the arc to it.
  const targetingView = createTargetingView(scene, { weapons: content.weapons, ground: level });
  // The explosions going off, a rocket's or a grenade's, in the colours of its weapon.
  const explosionView = createExplosionView(scene, {
    weapons: content.weapons,
    blocks: level.blocks,
    lights: lowTier ? 0 : BLAST_LIGHTS,
  });
  /**
   * The weapons whose blasts shake the camera: the grenade launchers'. A rocket's blast is as it
   * was until the owner says otherwise.
   */
  const shaking = new Set(content.weapons.filter(({ grenade }) => grenade).map(({ id }) => id));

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

  /** The laser's work on the meshes on screen. */
  const laser: LaserPort<Sliceable, SolidPiece> = {
    // Each kind of thing the laser cuts, by the view that draws it.
    solid: (target, at) => cuttableViews[target.kind]?.solid(target.id, at) ?? null,
    meet: (ray) => laserView.meet(ray),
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

  /** The smoothed point the camera follows: the top of her head. */
  const focus = new THREE.Vector3();
  /** The point it orbits and looks at: `focus`, moved over her right shoulder. */
  const pivot = new THREE.Vector3();
  /** The camera's actual distance from `pivot`: the orbit's, or closer when a block is in the way. */
  let cameraDistance = mouse.orbit().distance;
  /** How far over her shoulder `pivot` actually is: the setting's, or less beside a block. */
  let shoulderDistance = lens.shoulder;
  const ahead = new THREE.Vector3();

  /**
   * The ray from the camera through the middle of the view, where the crosshair is, beyond the
   * point it turns about (so never at her).
   */
  function aimRay(): AimRay {
    const direction = camera.getWorldDirection(ahead);
    const { x, y, z } = camera.position;

    return {
      origin: { x, y, z },
      direction: { x: direction.x, y: direction.y, z: direction.z },
      near: cameraDistance,
    };
  }

  function placeCharacter({ state: { before, player }, alpha, elapsed: frameTime }: GameFrame) {
    const previous = before.player;
    character.position.set(
      previous.x + (player.position.x - previous.x) * alpha,
      previous.y + (player.position.y - previous.y) * alpha,
      previous.z + (player.position.z - previous.z) * alpha,
    );

    // Turn smoothly, the short way round.
    const turn = Math.atan2(
      Math.sin(player.facing - character.rotation.y),
      Math.cos(player.facing - character.rotation.y),
    );
    character.rotation.y += turn * (1 - Math.pow(1 - TURN_FOLLOW, frameTime));
  }

  function placeCamera(frameTime: number, snap = false) {
    const { x, y, z } = character.position;
    // Only *following* is smoothed; turning with the mouse is immediate, or aiming feels like mud.
    const along = snap ? 1 : catchUp(lens.trail, frameTime);
    const up = snap ? 1 : catchUp(lens.trailUp, frameTime);
    focus.set(
      focus.x + (x - focus.x) * along,
      focus.y + (y + lens.lookHeight - focus.y) * up,
      focus.z + (z - focus.z) * along,
    );

    const orbit = mouse.orbit();
    // Over her right shoulder (her right as the camera faces), short of a block beside her, so
    // the crosshair in the middle of the view is clear of her.
    const right = { x: Math.cos(orbit.yaw), y: 0, z: -Math.sin(orbit.yaw) };
    const side = clearShoulder({
      focus,
      direction: right,
      wanted: lens.shoulder,
      boxes: level.blocks,
    });
    shoulderDistance = snap ? side : approachDistance(shoulderDistance, side, frameTime);
    pivot.set(focus.x + right.x * shoulderDistance, focus.y, focus.z + right.z * shoulderDistance);

    // A unit vector from the pivot toward the camera.
    const direction = orbitOffset({ ...orbit, distance: 1 });
    const clear = clearDistance({
      focus: pivot,
      direction,
      wanted: orbit.distance,
      boxes: level.blocks,
    });
    cameraDistance = snap ? clear : approachDistance(cameraDistance, clear, frameTime);

    camera.position.set(
      pivot.x + direction.x * cameraDistance,
      pivot.y + direction.y * cameraDistance,
      pivot.z + direction.z * cameraDistance,
    );
    camera.lookAt(pivot);
    setCharacterOpacity(character, characterOpacity(cameraDistance));
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = container;

    if (width === 0 || height === 0) {
      return;
    }

    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);
  resize();

  /**
   * The player: her character placed between the last two steps and drawn, then the camera
   * placed behind her (the views after this one read it), then how she fares (a hit's flash,
   * going down).
   */
  const playerView: FrameView = {
    sync(frame) {
      const { state: now, tuning, elapsed, real, respawned: cut } = frame;
      const { player, vitals } = now;
      placeCharacter(frame);
      characterView.sync({
        player,
        alive: isAlive(vitals),
        frameTime: elapsed,
        tuning: tuning.character,
        aim: now.aim,
        // Two drones under her feet: she stands on them while they push her up.
        lifted: now.drones.some((drone) => drone.lifting),
        reloading: reloadingInHand(setup, now),
      });
      placeCamera(real, cut);
      // Down, the model's death clip shows it; without one, the body squashes and fades.
      const collapse =
        vitals.downFor === null || characterView.hasDeath()
          ? 0
          : Math.min(1, vitals.downFor / PLAYER_COLLAPSE);
      setCharacterCondition(character, vitals.hurt / VITALS.hurtFlash, collapse);
      if (collapse > 0) {
        setCharacterOpacity(character, Math.min(characterOpacity(cameraDistance), 1 - collapse));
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
      sync: ({ state: now, alpha, elapsed }) =>
        droneView.sync({
          previous: now.before.drones,
          current: now.drones,
          alpha,
          frameTime: elapsed,
          camera,
          fade: lens,
          powered: isAlive(now.vitals),
        }),
      dispose: () => droneView.dispose(),
    },
    {
      sync: ({ state: now, owed }) => shots.sync(now.shooting, owed),
      dispose: () => shots.dispose(),
    },
    ...types.map((type): FrameView => ({
      sync: ({ state: now, owed }) => boltViews[type].sync(now.bolts[type], owed),
      dispose: () => boltViews[type].dispose(),
    })),
    {
      sync: ({ state: now, owed }) => droneShotView.sync(now.droneShots, owed),
      dispose: () => droneShotView.dispose(),
    },
    {
      sync: ({ state: now, owed, elapsed }) =>
        rocketView.sync({ rockets: now.rockets, ahead: owed, elapsed }),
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
  placeCamera(0, true);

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
      reload: state.reload,
      cooldown,
      magazines: herMagazines(setup, state),
    });

    if (!sameWeaponHud(now, weaponShown)) {
      weaponShown = now;
      events.onWeapon?.(now);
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
        case 'armed':
          characterView.wield(lookOf(inHand(setup, event.key)));
          break;
        case 'reloading':
          cooldown = event.seconds;
          break;
        case 'cutDown':
          // Another kill starts the beat again; beats never stack.
          beat = 0;
          break;
        case 'exploded':
          if (shaking.has(event.weapon)) {
            shake = jolt(shake, {
              at: event.at,
              radius: event.radius,
              from: state.player.position,
            });
          }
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
    const { character } = setup.tuning;
    const ticked = tick(clock, {
      frameTime: timer.getDelta(),
      scale: timeScale * beatScale(beat, character),
      paused,
    });
    clock = ticked.clock;
    const { elapsed, real, alpha } = ticked;
    beat += real;

    for (let step = 0; step < ticked.steps; step++) {
      const orbit = mouse.orbit();
      stepRays = NO_RAYS;
      const stepped = stepGame(state, {
        input: {
          intent: input.read(),
          cameraYaw: orbit.yaw,
          trigger: mouse.readTrigger(),
          laser: { toggled: input.readLaserKey(), held: mouse.laserHeld() },
          aim: aimRay(),
          pick: input.readWeaponKey(),
          reload: input.readReloadKey(),
        },
        dt: STEP,
        setup,
        ports,
      });
      // The arrow keys turn the camera as the mouse does.
      mouse.setOrbit({ ...orbit, yaw: stepped.cameraYaw });
      state = stepped.state;
      worstRays = costlier(worstRays, stepRays);
      play(stepped.events);
      tally = tallyAfter(tally, stepped.events);
      steps += 1;
      stepsRun += 1;
    }
    reportWeapon();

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
    // The frame is drawn from the camera turned by the shake and her last shot's kick; the camera
    // itself stays still, so neither moves her aim.
    shake = settle(shake, real);
    sinceKick += real;
    const turn = shakeTurn(shake, lens.shake);
    seen.copy(camera, false);
    seen.rotateX(turn.pitch + (viewKick ? viewKickOf(viewKick, sinceKick) : 0));
    seen.rotateY(turn.yaw);
    seen.rotateZ(turn.roll);
    seen.updateMatrixWorld();
    renderer.render(scene, seen);
    measure({ timestamp, started, steps });
  });

  return {
    setTuning(next) {
      state = retuneGame(state, { from: setup.tuning, to: next });
      setup = retuneSetup(setup, next);
      // A type given a share loads now, before the first of it spawns.
      enemyView.want(spawningTypes(setup.world.roster));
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
      lens = next;
      mouse.setCamera(next);
      camera.fov = next.fieldOfView;
      camera.updateProjectionMatrix();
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
      resizeObserver.disconnect();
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
      world.dispose();
      ports.bodies = undefined;
      physics?.dispose();
      physics = null;

      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          for (const material of [object.material].flat()) {
            material.dispose();
          }
        }
      });

      renderer.dispose();
      // Release the GL context now: StrictMode mounts twice in dev, and browsers cap live contexts.
      renderer.forceContextLoss();
      renderer.domElement.remove();
      if (!assets) {
        store.dispose();
      }
    },
  };
}
