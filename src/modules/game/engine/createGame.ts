import * as THREE from 'three';
import { census } from '@/modules/game/engine/census';
import { createControls, type MakeControls } from '@/modules/game/engine/controls';
import { createCrowd } from '@/modules/game/engine/crowd';
import type { MakeDrawer } from '@/modules/game/engine/drawer';
import { createDrawnCamera } from '@/modules/game/engine/drawnCamera';
import { createFollowCamera, type Sight } from '@/modules/game/engine/followCamera';
import type { Sliceable, SolidPiece } from '@/modules/game/engine/fragments';
import type { FrameView, MakeOverlay } from '@/modules/game/engine/frame';
import { createFrameStats } from '@/modules/game/engine/frameStats';
import { createGameViews } from '@/modules/game/engine/gameViews';
import { createHudReports, type HudEvents } from '@/modules/game/engine/hudReports';
import { createLaserPort } from '@/modules/game/engine/laserPort';
import { seesInterface } from '@/modules/game/engine/layers';
import { createLightPool } from '@/modules/game/engine/lightPool';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
} from '@/modules/game/engine/physicsWorld';
import { createScopeView, type ScopeColours } from '@/modules/game/engine/scope';
import { createSoundPlayer } from '@/modules/game/engine/sound';
import { createStage } from '@/modules/game/engine/stage';
import { createViewMeter } from '@/modules/game/engine/viewMeter';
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
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import {
  modelFileSize,
  type PropModels,
  propModelsOf,
  type WeaponModels,
  weaponModelsOf,
} from '@/modules/game/infra/propModels';
import { storedQuality } from '@/modules/game/infra/quality.storage';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import { DRESSING, type SurfaceModels, surfaceModelsOf } from '@/modules/game/infra/surfaces';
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
import { type GamePorts, stepGame } from '@/modules/game/lib/game';
import { inHand } from '@/modules/game/lib/inventory';
import type { Look } from '@/modules/game/lib/look';
import { frameOfGame } from '@/modules/game/lib/matchFrame';
import { tiltWithin } from '@/modules/game/lib/mouse';
import { wrapAngle } from '@/modules/game/lib/orbit';
import type { ProbesDrawn } from '@/modules/game/lib/probes';
import type { Lighting, Quality } from '@/modules/game/lib/quality';
import type { DrawnBy } from '@/modules/game/lib/renderer';
import { NO_TALLY, type PlayedGame, tallyAfter } from '@/modules/game/lib/run';
import {
  lensAt,
  moveProgress,
  type OrbitTurn,
  raisedAt,
  type ScopeTuning,
  scopedAimSpeed,
  scopeShare,
  sightPivot,
  turnToward,
  zoomAt,
  zoomedFieldOfView,
} from '@/modules/game/lib/scope';
import { type GameStats, type MeasuredFrame, shotsInFlight } from '@/modules/game/lib/stats';
import type { GameEvent } from '@/modules/game/lib/step/events';
import { aimSpeedOf, aimTurnOf, crosshairPoint, scopeOf } from '@/modules/game/lib/step/readouts';
import { gameSetup, resquadSetup, retuneSetup } from '@/modules/game/lib/step/setup';
import {
  createGameState,
  type GameState,
  respawnEnemies,
  resquadGame,
  retuneGame,
} from '@/modules/game/lib/step/state';
import { type Dressing, dressOf } from '@/modules/game/lib/surface';
import type { Tuning } from '@/modules/game/lib/tuning';
import type { Held } from '@/modules/game/lib/videoMemory';

export interface Game {
  /** Change how the character, drones and enemies behave. Takes effect from the next step. */
  setTuning(tuning: Tuning): void;
  /**
   * Draw with another look from the next frame on (`lib/look.ts`): only seen, no rule reads it.
   * The first frame after a change of curve, or of whether the surroundings light anything, makes
   * the materials' programs again: the editor's to do, never a game's in play.
   */
  setLook(look: Look): void;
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
  /**
   * What is drawing the game (`lib/renderer.ts`): which renderer of three.js, through which of
   * the browser's APIs. `null` while the renderer has not started (three.js's new one starts
   * after the game is made).
   */
  drawnBy(): DrawnBy | null;
  /**
   * The pipeline's passes a frame goes through now, by name and in order (`engine/pipeline.ts`),
   * or `null` where a frame is one draw: a tier with no passes, or a renderer with no pipeline.
   */
  passes(): string[] | null;
  /**
   * What the game holds on the graphics card now, counted from what it draws with
   * (`engine/census.ts`): its maps, what it draws into and its meshes. For the benchmark's
   * record: it walks the whole scene, so nothing asks it every frame.
   */
  held(): Held;
  /** The device pixels a CSS pixel is drawn with, a side: the device's and the render scale's. */
  pixelRatio(): number;
  /**
   * The light and shadow it is drawn with (`lightingOf`): the sun's shadow map, the lights
   * thrown at once and the grid of light probes, as the tier asks, or those a game always had on
   * three.js's new renderer.
   */
  lighting(): Lighting;
  /**
   * Its grid of light probes (`engine/probes.ts`): how many each way, and how long the bake took
   * once it is made. `null` for a game with none.
   */
  probes(): ProbesDrawn | null;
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
   * What frames cost, every `STATS.every` seconds (the admin's readout). Without it or `onFrame`,
   * nothing is measured.
   */
  onStats?(stats: GameStats): void;
  /**
   * Every frame as the loop measured it, with what it drew (a benchmark's: the workbench's
   * Benchmark tab). Called as the frame's last thing, in the same task as its draw: the canvas
   * still holds it.
   */
  onFrame?(frame: MeasuredFrame): void;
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
   * The game can no longer be drawn: its renderer did not start, or lost its device (three.js's
   * new renderer; today's throws as the game is made, and takes a lost context back by itself).
   * Told once, after `createGame` has returned, with the loop stopped: the page shows it, and
   * disposes of the game.
   */
  onFailure?(error: unknown): void;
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
   * The look the picture is drawn with: its tone curve and exposure, how much the surroundings
   * light and are reflected, the two lights' strengths. What ships (`DEFAULT_LOOK`,
   * `content/look.json`) unless given.
   */
  look?: Look;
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
  /**
   * The surfaces there are and what each level wears (`lib/surface.ts`): only seen, no rule reads
   * it. What ships (`DRESSING`, `content/surfaces/` and `content/dress/`) unless given; the
   * workbench gives the one it is editing.
   */
  dressing?: Dressing;
  /** Each surface's maps, by its id: what wears a surface with none is drawn plain. */
  surfaceModels?: SurfaceModels;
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
   * How much of the picture it is drawn with (`lib/quality.ts`): a tier, or a tier an admin
   * changed something of. Unless told, the tier the player picked on the Preferences page, as
   * this browser keeps it now (`storedQuality`), and with none kept the device's own: `low`
   * where the main pointer is a finger (`(pointer: coarse)`: no shadows, which every mesh that
   * casts one is drawn again for, no light from a blast, and today's renderer whatever `drawer`
   * is), `medium` everywhere else.
   */
  quality?: Quality;
  /**
   * What makes the renderer the game is drawn by (`engine/drawer.ts`): today's `WebGLRenderer`
   * unless given. The page gives three.js's new one when an admin chose it, its code fetched
   * first (`loadDrawer`, `infra/loadEngine.ts`).
   */
  drawer?: MakeDrawer;
  /**
   * What she is played from: the keyboard and the mouse on the game's element unless given
   * (`createControls`, `engine/controls.ts`). A benchmark gives a script's.
   */
  controls?: MakeControls;
  /**
   * Seconds every frame covers, whatever the display took: the real time since the last unless
   * given. A benchmark gives the step's (`STEP`), so a frame is a step and every run draws the
   * same frames. Never set for a game someone plays.
   */
  frameTime?: number;
  /**
   * What is drawn at random is rolled from it (the laser's sparks), in [0, 1): `Math.random`
   * unless given. No rule reads it. A benchmark gives one that repeats.
   */
  random?: () => number;
  /**
   * Whether each view is timed on its own (`engine/viewMeter.ts`), and told with every frame
   * (`MeasuredFrame.viewTimes`): a benchmark's, asked to. Only with `events.onFrame`, and never
   * in a game someone plays: reading the clock round every view is work of its own.
   */
  timeViews?: boolean;
}

/** The scope she looks through, or last looked through while it goes back down. */
interface Sighted {
  /** Its tuning: each weapon's is an object of its own, so a new one means a new weapon or retune. */
  scope: ScopeTuning;
  /** Metres to her right that weapon is held: her eye at the scope is over it. */
  side: number;
  /** Its colours: its rear, under the eyepiece, is drawn in them. */
  colours: ScopeColours;
}

/**
 * The turn that keeps what the crosshair was on under it while the scope moves: all of it, where
 * the scope was raised as it began to move and where it is going, and how much of it is done.
 */
interface ScopeTurn {
  turn: OrbitTurn;
  from: number;
  to: number;
  done: number;
}

/** What the scope is drawn in before she has looked through one: nothing is, then. */
const NO_COLOURS: ScopeColours = { body: '#000000', accent: '#000000' };

/**
 * Start the game inside `container`: the canvas is appended to it, and keyboard and mouse input
 * are read from it. `level` is the id of what is played, one of `content.levels`; `content`
 * what it is played with (the types of enemy, the characters, the drones, the sounds, the props), `events` how the game reports to the page, and
 * `tuning` how the character, drones and enemies behave at the start (the content's own by
 * default), `playerModel` what the player is drawn as (the capsule with `null`) and
 * `enemyModels` each type of enemy (a robot without one), `propModels` each prop (its blocks'
 * boxes without one), `weaponModels` each weapon (drawn from its look without one). `seed` is what the enemies' types are rolled from: random unless given, so each
 * game has another line-up. Browser-only. Drawn by today's renderer (WebGL) unless `drawer` gives
 * another: throws if WebGL is unavailable; three.js's new renderer starts after this returns, and
 * tells `events.onFailure` if it cannot. Everything it creates is released by `dispose()`, which
 * the React side must call on unmount.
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
    look = DEFAULT_LOOK,
    playerModel,
    enemyModels = enemyModelsOf(content.enemies),
    propModels = propModelsOf(content.props),
    dressing = DRESSING,
    surfaceModels = surfaceModelsOf(dressing.surfaces),
    weaponModels = weaponModelsOf(content.weapons),
    seed = Math.floor(Math.random() * 2 ** 32),
    assets,
    enemyMode = 'fighting',
    untouchable = false,
    quality = storedQuality(),
    drawer,
    controls = createControls,
    frameTime: fixedFrameTime,
    random = Math.random,
    timeViews = false,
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
    worn: {
      dress: dressOf(dressing, level.id),
      surfaces: dressing.surfaces,
      models: surfaceModels,
    },
    quality,
    look,
    drawer,
    // Only the admin's readout and a benchmark time the GPU.
    timed: Boolean(events.onStats || events.onFrame),
    // The shade lit by what the level reflects, where the tier has a grid of light probes.
    probes: true,
    onFailure: (error) => events.onFailure?.(error),
  });
  const { renderer, scene } = stage;

  /** Her keys and her mouse: a person's, unless the page gave a script's. */
  const { keyboard: input, mouse } = controls(container, {
    camera: content.camera.settings,
    onLockChange: (locked) => events.onPointerLock?.(locked),
    setup: () => setup,
    state: () => state,
  });
  /** The camera behind her: the content's lens, until the handle gives another (`setCamera`). */
  const follow = createFollowCamera({
    lens: content.camera.settings,
    mouse,
    blocks: level.blocks,
  });
  const { camera } = follow;
  // The interface is drawn with the world, or after it where a pipeline draws the frame.
  seesInterface(camera);
  /**
   * What the frame is drawn from: the camera, turned by a blast's shake, her shot's kick and her
   * weapon's recoil. The aim and the views read `camera`, never this: all three are only seen.
   */
  const drawn = createDrawnCamera();
  /** The scope, drawn over the frame while one is up (`engine/scope.ts`): nothing while down. */
  const scopeView = createScopeView();
  // With a scope up a frame is drawn in passes: what it costs is counted for the whole frame
  // (reset as each frame begins), not for its last pass alone.
  renderer.info.autoReset = false;
  /**
   * How far up her scope is (`lib/scope.ts`: on real time, as the camera answers), the one she
   * looks through (kept while it goes back down), and where the camera is told it is.
   */
  let scopeUp = 0;
  let sighted: Sighted | null = null;
  const sight: Sight = { share: 0, side: 0 };
  /** Whether she looked through it at the last frame, and the turn of the move since. */
  let scopeWanted = false;
  let scopeTurn: ScopeTurn | null = null;
  // The library: any recording the editor gives an enemy can be played by its file name.
  const sound = createSoundPlayer(container, { sounds: content.sounds, library: SOUND_FILES });
  /**
   * The lights the game throws (her beam's, a flame's, a blast's): as many as the tier has, all
   * made now and dark until used. three.js's new renderer keeps those a game always had.
   */
  const { lighting } = stage;
  const lightPool = createLightPool(scene, lighting.lights);
  /**
   * What the game draws in copies (`engine/crowd.ts`): its drones, its shots and their impacts,
   * the shapes made now and shared by every view of the game, its overlay's too.
   */
  const crowd = createCrowd(scene);
  /** What times each view apart, for a benchmark told to: none in any other game. */
  const meter = timeViews && events.onFrame ? createViewMeter() : null;
  /** Where the frame is seen from: the lights are given out by what shows from there. */
  const eye = new THREE.Vector3();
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
    lights: lightPool,
    crowd,
    meter,
    random,
    fogInLight: stage.drawer.nodes,
    glows: stage.drawer.glows,
  });
  /** What the HUD is told of her weapons and her aim, when it changes. */
  const hud = createHudReports(events);
  /**
   * What frames cost, when the page wants stats (the readout's, or a benchmark's every frame):
   * without either, nothing is measured.
   */
  const stats =
    events.onStats || events.onFrame
      ? createFrameStats({
          drawer: stage.drawer,
          lighting,
          scene,
          pieces: () => ({
            pieces: state.fragments.bodies.length,
            pieceTriangles: views.fragments.triangles(),
          }),
          shots: () => shotsInFlight(state),
          copies: crowd.count,
          viewTimes: meter?.take,
          report: events.onStats && ((measured) => events.onStats?.(measured)),
          frame: events.onFrame && ((measured) => events.onFrame?.(measured)),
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

  /**
   * Bring her scope up a frame, or put it down: up while the right button is held with a weapon
   * she can look through in her hands (`scopeOf`), down otherwise. Only seen: the camera comes to
   * her eye, the mouse slows with the zoom, and nothing of the rules hears of it.
   */
  function raiseScope(real: number) {
    const scope = scopeOf(setup, state);
    const wanted = scope !== null && mouse.scoping();

    if (wanted && sighted?.scope !== scope) {
      const { hold, weapon } = inHand(setup.carried, state.armed);
      sighted = {
        scope,
        side: hold.side,
        colours: { body: weapon.look.body, accent: weapon.look.accent },
      };
    }
    if (wanted !== scopeWanted) {
      scopeWanted = wanted;
      scopeTurn = sighted ? turnOfMove(sighted, wanted) : null;
    }
    scopeUp = sighted ? scopeShare(scopeUp, { wanted, real, time: sighted.scope.time }) : 0;
    if (scopeTurn) {
      scopeTurn = turnOn(scopeTurn);
    }
    sight.share = scopeUp;
    sight.side = sighted?.side ?? 0;
    follow.setSight(sight);
  }

  /**
   * The turn of the scope's move that has just begun (up to her eye with `up`, else down): what
   * the crosshair is on now, under it again from where the move ends.
   */
  function turnOfMove({ side }: Sighted, up: boolean): ScopeTurn {
    const orbit = mouse.orbit();
    const point = crosshairPoint(setup, state, follow.aimRay());
    const pivot = sightPivot({
      feet: state.player.position,
      yaw: orbit.yaw,
      lens: follow.lens(),
      side,
      share: up ? 1 : 0,
    });

    return {
      turn: turnToward({ point, pivot, orbit }),
      from: raisedAt(scopeUp),
      to: up ? 1 : 0,
      done: 0,
    };
  }

  /** Turn the camera as far as the scope has moved this frame: `null` once the move is over. */
  function turnOn(move: ScopeTurn): ScopeTurn | null {
    const progress = moveProgress(move.from, move.to, raisedAt(scopeUp));
    const part = progress - move.done;

    if (part > 0) {
      const orbit = mouse.orbit();
      mouse.setOrbit({
        ...orbit,
        yaw: wrapAngle(orbit.yaw + move.turn.yaw * part),
        pitch: tiltWithin(orbit.pitch + move.turn.pitch * part, follow.lens()),
      });
    }

    return progress >= 1 ? null : { ...move, done: progress };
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
        detonate: input.readDetonateKey(),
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

  stage.loop((timestamp) => {
    const started = performance.now();
    renderer.info.reset();
    timer.update(timestamp);
    // Paused, no time passes: nothing steps but what was asked for one at a time, and nothing is
    // saved up to step on resuming. Slowed, the steps come less often, and so does the animation:
    // by the speed it is set to, and the beat of slow motion after a kill, on real time.
    const ticked = tick(clock, {
      frameTime: fixedFrameTime ?? timer.getDelta(),
      scale: timeScale * beatScale(beat, characterTuningOf(setup)),
      paused,
    });
    clock = ticked.clock;
    const { elapsed, real, alpha } = ticked;
    beat += real;

    for (let count = 0; count < ticked.steps; count++) {
      step();
    }
    raiseScope(real);
    // The mouse aims at the speed of the weapon in her hand, slower as a scope zooms in.
    const slowed = sighted ? scopedAimSpeed(sighted.scope.zoom, scopeUp) : 1;
    mouse.setAimSpeed(aimSpeedOf(setup, state.armed) * slowed);
    hud.report({
      setup,
      state,
      // Through a scope, the lens's angles: the circle round the crosshair marks the same enemies.
      fieldOfView: zoomedFieldOfView(camera.fov, sighted ? zoomAt(sighted.scope.zoom, scopeUp) : 1),
      height: stage.height(),
      scoped: lensAt(scopeUp) >= 0.5,
    });

    // What answers the player (the camera) goes by real time; what the game does (the bodies,
    // the beam, the pieces) by game time, so it slows and stops with the game.
    const frame = frameOfGame({
      state,
      setup,
      respawned,
      alpha,
      elapsed,
      real,
      owed: clock.owed,
      step: stepsRun,
    });
    stats?.syncBegins();
    views.sync(frame, camera);
    overlay?.sync({ ...frame.seats[frame.you], camera });
    // Every view has said what would throw light: the pool lights what its rule picks.
    meter?.begin();
    lightPool.light(camera.getWorldPosition(eye));
    meter?.end('lights');
    // And has added what it draws in copies: they are handed over, all at once.
    meter?.begin();
    crowd.show(camera);
    meter?.end('copies');
    stats?.syncEnded();
    respawned = false;
    // The camera itself stays still, so nothing that turns what is drawn moves the aim ray; the
    // scope's lens is drawn from the camera as turned, so it shows what the crosshair is on.
    stats?.drawBegins();
    scopeView.draw({
      drawer: stage.drawer,
      scene,
      camera: drawn.turn({ camera, real, alpha, strength: follow.lens().shake }),
      share: scopeUp,
      zoom: sighted?.scope.zoom ?? 1,
      colours: sighted?.colours ?? NO_COLOURS,
      width: stage.width(),
      height: stage.height(),
      real,
    });
    stats?.drawEnded();
    stats?.drawn({ timestamp, started, steps: ticked.steps, step: stepsRun });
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

    setLook: stage.setLook,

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
      overlay = make
        ? make({
            scene,
            setup: () => setup,
            physics: () => physics,
            fogInLight: stage.drawer.nodes,
            glows: stage.drawer.glows,
            lights: lightPool,
            crowd,
            meter,
          })
        : null;
    },

    play() {
      mouse.lock();
    },

    played() {
      return { ...tally, gameSeconds: stepsRun * STEP };
    },

    drawnBy: stage.drawnBy,
    passes: stage.drawer.passes,
    held: () =>
      census({
        scene,
        targets: [...stage.drawer.targets(), ...(stage.probes?.targets() ?? [])],
        shared: !stage.drawer.nodes,
      }),
    pixelRatio: () => renderer.getPixelRatio(),
    lighting: () => lighting,
    probes: () =>
      stage.probes && { counts: { ...stage.probes.counts }, baked: stage.probes.baked() },

    dispose() {
      disposed = true;
      stage.loop(null);
      stopLoading();
      views.dispose();
      scopeView.dispose();
      overlay?.dispose();
      overlay = null;
      lightPool.dispose();
      crowd.dispose();
      input.dispose();
      mouse.dispose();
      sound.dispose();
      timer.dispose();
      ports.bodies = undefined;
      physics?.dispose();
      physics = null;
      // What the GPU's timer still waits on, while its context is there.
      stats?.dispose();
      // The props' models, the scene's meshes, the renderer, its GL context and the canvas.
      stage.dispose();
      if (!assets) {
        store.dispose();
      }
    },
  };
}
