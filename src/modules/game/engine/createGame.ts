import * as THREE from 'three';
import { createDrawnCamera } from '@/modules/game/engine/drawnCamera';
import { createFollowCamera } from '@/modules/game/engine/followCamera';
import type { Sliceable, SolidPiece } from '@/modules/game/engine/fragments';
import type { FrameView, GameFrame, MakeOverlay } from '@/modules/game/engine/frame';
import { createFrameStats } from '@/modules/game/engine/frameStats';
import { createGameViews } from '@/modules/game/engine/gameViews';
import { createHudReports, type HudEvents } from '@/modules/game/engine/hudReports';
import { createKeyboardInput } from '@/modules/game/engine/input';
import { createLaserPort } from '@/modules/game/engine/laserPort';
import { createMouseLook } from '@/modules/game/engine/mouseLook';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
} from '@/modules/game/engine/physicsWorld';
import { createSoundPlayer } from '@/modules/game/engine/sound';
import { createStage } from '@/modules/game/engine/stage';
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
import { type EnemyMode, spawningTypes } from '@/modules/game/lib/enemies';
import {
  aimSpeedOf,
  aimTurnOf,
  createGameState,
  type GameEvent,
  type GamePorts,
  gameSetup,
  type GameState,
  respawnEnemies,
  resquadGame,
  resquadSetup,
  retuneGame,
  retuneSetup,
  stepGame,
} from '@/modules/game/lib/game';
import { NO_TALLY, type PlayedGame, tallyAfter } from '@/modules/game/lib/run';
import type { GameStats } from '@/modules/game/lib/stats';
import type { Tuning } from '@/modules/game/lib/tuning';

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

/**
 * How the game reports to the page (the HUD). Called from the game loop: keep them cheap. What it
 * says of her weapons and her aim (`onWeapon`, `onSpread`, `onCharge`, `onAimArea`) is `HudEvents`
 * (`engine/hudReports.ts`).
 */
export interface GameEvents extends HudEvents {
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
  const { level } = setup;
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
  /**
   * What the frame is drawn from: the camera, turned by a blast's shake, her shot's kick and her
   * weapon's recoil. The aim and the views read `camera`, never this: all three are only seen.
   */
  const drawn = createDrawnCamera();
  // The library: any recording the editor gives an enemy can be played by its file name.
  const sound = createSoundPlayer(container, { sounds: content.sounds, library: SOUND_FILES });
  /** Everything drawn from the state: the player first, who places the camera. */
  const views = createGameViews(scene, {
    setup,
    state,
    // Unless given, the model of the character the loadout names.
    playerModel: playerModel === undefined ? characterModel(setup.character.model) : playerModel,
    enemyModels,
    weaponModels,
    store,
    follow,
    lowTier,
  });
  /** What the HUD is told of her weapons and her aim, when it changes. */
  const hud = createHudReports(events);
  /** What frames cost, when the page wants stats: without them, nothing is measured. */
  const stats = events.onStats
    ? createFrameStats({
        renderer,
        pieces: () => ({
          pieces: state.fragments.bodies.length,
          pieceTriangles: views.fragments.triangles(),
        }),
        report: (measured) => events.onStats?.(measured),
      })
    : null;

  /** The laser's work on the meshes on screen, over the views that draw what it cuts. */
  const laser = createLaserPort(views);
  /** What the step asks of the engine: the laser's port, timed only when the page wants stats. */
  const ports: GamePorts<Sliceable, SolidPiece> = { laser: stats?.metered(laser) ?? laser };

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

  stage.fit(camera);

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
          views.player.fire(event.recoil);
          if (event.recoil) {
            drawn.kick(event.recoil);
          }
          break;
        case 'enemyFired':
          views.enemies.fire(event.id);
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
        // A pick ('armed') is drawn from the switch it begins (the player's view), not here.
        case 'reloading':
          hud.reloading(event.seconds);
          break;
        case 'cutDown':
          // Another kill starts the beat again; beats never stack.
          beat = 0;
          break;
        case 'exploded':
          drawn.jolt({ at: event.at, radius: event.radius, from: state.player.position });
          break;
      }
    }
  }

  /** One step of the rules: the input read, `stepGame` called, and what it caused played. */
  function step() {
    const orbit = mouse.orbit();
    stats?.stepBegins();
    const turned = aimTurnOf(setup, state);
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
    drawn.aimed(turned, aimTurnOf(setup, state));
    stats?.stepEnded();
    play(stepped.events);
    tally = tallyAfter(tally, stepped.events);
    stepsRun += 1;
  }

  renderer.setAnimationLoop((timestamp) => {
    const started = performance.now();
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

    for (let count = 0; count < ticked.steps; count++) {
      step();
    }
    // The mouse aims at the speed of the weapon in her hand.
    mouse.setAimSpeed(aimSpeedOf(setup, state.armed));
    hud.report({ setup, state, fieldOfView: camera.fov, height: stage.height() });

    // What answers the player (the camera) goes by real time; what the game does (the bodies,
    // the beam, the pieces) by game time, so it slows and stops with the game.
    const frame: GameFrame = {
      state,
      setup,
      tuning: setup.tuning,
      alpha,
      elapsed,
      real,
      owed: clock.owed,
      respawned,
      camera,
    };
    views.sync(frame);
    overlay?.sync(frame);
    respawned = false;
    // The camera itself stays still, so nothing that turns what is drawn moves the aim ray.
    renderer.render(scene, drawn.turn({ camera, real, alpha, strength: follow.lens().shake }));
    stats?.drawn({ timestamp, started, steps: ticked.steps });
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
      views.enemies.want(spawningTypes(setup.world.roster));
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
      views.dispose();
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
