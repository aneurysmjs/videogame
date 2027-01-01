import { census } from '@/modules/game/engine/census';
import { createControls, type MakeControls } from '@/modules/game/engine/controls';
import type { MakeDrawer } from '@/modules/game/engine/drawer';
import { createDrawnCamera } from '@/modules/game/engine/drawnCamera';
import type { FrameView, MakeOverlay } from '@/modules/game/engine/frame';
import { createFrameStats } from '@/modules/game/engine/frameStats';
import { createGameViews } from '@/modules/game/engine/gameViews';
import { createHudReports, type HudEvents } from '@/modules/game/engine/hudReports';
import { createLaserPort } from '@/modules/game/engine/laserPort';
import { createLightPool } from '@/modules/game/engine/lightPool';
import { createLocalSource } from '@/modules/game/engine/localSource';
import { createMatchEngine } from '@/modules/game/engine/matchEngine';
import { createScopeView } from '@/modules/game/engine/scope';
import { createScopeControl } from '@/modules/game/engine/scopeControl';
import { createSoundPlayer } from '@/modules/game/engine/sound';
import { createViewMeter } from '@/modules/game/engine/viewMeter';
import type { AssetProgress, AssetStore } from '@/modules/game/infra/assetStore';
import {
  type CharacterModel,
  characterModel,
  enemyModelsOf,
  type EnemyModels,
} from '@/modules/game/infra/characterModels';
import { CONTENT } from '@/modules/game/infra/content';
import { DEFAULT_LOOK } from '@/modules/game/infra/look';
import {
  type PropModels,
  propModelsOf,
  type WeaponModels,
  weaponModelsOf,
} from '@/modules/game/infra/propModels';
import { storedQuality } from '@/modules/game/infra/quality.storage';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import { DRESSING, type SurfaceModels, surfaceModelsOf } from '@/modules/game/infra/surfaces';
import type { CameraSettings, CameraView } from '@/modules/game/lib/camera';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, defaultTuning, type Loadout } from '@/modules/game/lib/content';
import { type EnemyMode, spawningTypes } from '@/modules/game/lib/enemies';
import type { Look } from '@/modules/game/lib/look';
import type { ProbesDrawn } from '@/modules/game/lib/probes';
import type { Lighting, Quality } from '@/modules/game/lib/quality';
import type { DrawnBy } from '@/modules/game/lib/renderer';
import type { PlayedGame } from '@/modules/game/lib/run';
import { type GameStats, type MeasuredFrame, shotsInFlight } from '@/modules/game/lib/stats';
import type { GameEvent } from '@/modules/game/lib/step/events';
import { aimSpeedOf } from '@/modules/game/lib/step/readouts';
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
 * It is a match of one in the engine every match is played in (`engine/matchEngine.ts`), stepped
 * by the rules on this page (`engine/localSource.ts`). What is here is what only single-player
 * has: the sounds and what the HUD is told, the scope, the camera's shake and kick, what a page
 * measures, and the handle.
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
  /** The game and its rules, stepped on this page. */
  const source = createLocalSource({
    content,
    loadout,
    level: levelId,
    tuning: initialTuning,
    seed,
    mode: enemyMode,
    untouchable,
  });
  const { level, character } = source.setup();
  const engine = createMatchEngine(container, {
    stage: {
      level,
      props: content.props,
      models: propModels,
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
    },
    lens: content.camera.settings,
    // A person's keys and mouse, unless the page gave a script's.
    controls: (target) =>
      controls(target, {
        camera: content.camera.settings,
        onLockChange: (locked) => events.onPointerLock?.(locked),
        setup: source.setup,
        state: source.state,
      }),
    // The page's store, shared with the editor's preview; without one, a store of its own.
    assets,
    onLoading: (progress) => events.onLoading?.(progress),
    frameTime: fixedFrameTime,
  });
  const { stage, store, follow, crowd, mouse } = engine;
  const { renderer, scene } = stage;
  const { camera } = follow;
  /**
   * What the frame is drawn from: the camera, turned by a blast's shake, her shot's kick and her
   * weapon's recoil. The aim and the views read `camera`, never this: all three are only seen.
   */
  const drawn = createDrawnCamera();
  /** Her scope as she raises it, and what draws it over the frame while it is up. */
  const scope = createScopeControl({ mouse, follow });
  const scopeView = createScopeView();
  // With a scope up a frame is drawn in passes: what it costs is counted for the whole frame
  // (reset as each frame begins), not for its last pass alone.
  renderer.info.autoReset = false;
  // The library: any recording the editor gives an enemy can be played by its file name.
  const sound = createSoundPlayer(container, { sounds: content.sounds, library: SOUND_FILES });
  /**
   * The lights the game throws (her beam's, a flame's, a blast's): as many as the tier has, all
   * made now and dark until used. three.js's new renderer keeps those a game always had.
   */
  const { lighting } = stage;
  const lightPool = createLightPool(scene, lighting.lights);
  /** What times each view apart, for a benchmark told to: none in any other game. */
  const meter = timeViews && events.onFrame ? createViewMeter() : null;
  /** Everything drawn from the state: the player first, who places the camera. */
  const views = createGameViews(scene, {
    setup: source.setup(),
    state: source.state(),
    // Unless given, the model of the character the loadout names.
    playerModel: playerModel === undefined ? characterModel(character.model) : playerModel,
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
            pieces: source.state().fragments.bodies.length,
            pieceTriangles: views.fragments.triangles(),
          }),
          shots: () => shotsInFlight(source.state()),
          copies: crowd.count,
          viewTimes: meter?.take,
          report: events.onStats && ((measured) => events.onStats?.(measured)),
          frame: events.onFrame && ((measured) => events.onFrame?.(measured)),
        })
      : null;
  /** Drawn over the game from outside (`setOverlay`): none but the admin's debug view. */
  let overlay: FrameView | null = null;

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
        // A pick ('armed') is drawn from the switch it begins (the player's view), not here; the
        // respawn and the beat of slow motion a kill starts are the source's.
        case 'reloading':
          hud.reloading(event.seconds);
          break;
        case 'exploded':
          drawn.jolt({
            at: event.at,
            radius: event.radius,
            from: source.state().player.position,
          });
          break;
      }
    }
  }

  /** The laser's work on the meshes on screen, over the views that draw what it cuts. */
  const laser = createLaserPort(views);
  source.start({
    keyboard: engine.keyboard,
    mouse,
    follow,
    // Timed only when the page wants stats.
    laser: stats?.metered(laser) ?? laser,
    stats,
    aimed: drawn.aimed,
    happened: play,
  });

  engine.run({
    views,
    overlay: () => overlay,
    lights: lightPool,
    meter,
    stats,
    source: {
      ...source,

      frame(times) {
        const setup = source.setup();
        const state = source.state();
        scope.raise({ setup, state, real: times.real });
        // The mouse aims at the speed of the weapon in her hand, slower as a scope zooms in.
        mouse.setAimSpeed(aimSpeedOf(setup, state.armed) * scope.aimSpeed());
        hud.report({
          setup,
          state,
          // Through a scope, the lens's angles: the circle round the crosshair marks the same
          // enemies.
          fieldOfView: scope.fieldOfView(camera.fov),
          height: stage.height(),
          scoped: scope.through(),
        });

        return source.frame(times);
      },

      // The camera itself stays still, so nothing that turns what is drawn moves the aim ray; the
      // scope's lens is drawn from the camera as turned, so it shows what the crosshair is on.
      draw({ real, alpha }) {
        scopeView.draw({
          drawer: stage.drawer,
          scene,
          camera: drawn.turn({ camera, real, alpha, strength: follow.lens().shake }),
          ...scope.drawn(),
          width: stage.width(),
          height: stage.height(),
          real,
        });
      },
    },
  });

  /** Her health as the HUD shows it, in whole points: as the step reports it. */
  const healthShown = () => Math.ceil(source.state().vitals.health);

  return {
    setTuning(next) {
      const shown = healthShown();
      source.setTuning(next);
      if (healthShown() !== shown) {
        events.onHealthRetuned?.(healthShown());
      }
      // A type given a share loads now, before the first of it spawns.
      views.enemies.want(spawningTypes(source.setup().world.roster));
    },

    setLook: stage.setLook,
    setDrones: source.setDrones,

    setPaused(paused) {
      source.setPaused(paused);
      // Nothing steps while paused, so nothing would stop the hum: the next step starts it again.
      if (paused) {
        sound.hush();
      }
    },

    setTimeScale: source.setTimeScale,

    stepOnce() {
      if (source.paused()) {
        engine.stepOnce();
      }
    },

    setEnemyMode: source.setEnemyMode,
    setUntouchable: source.setUntouchable,
    respawnEnemies: source.respawnEnemies,
    setCamera: follow.setLens,
    lookFrom: mouse.lookFrom,

    setOverlay(make) {
      overlay?.dispose();
      overlay = make
        ? make({
            scene,
            setup: source.setup,
            physics: source.physics,
            fogInLight: stage.drawer.nodes,
            glows: stage.drawer.glows,
            lights: lightPool,
            crowd,
            meter,
          })
        : null;
    },

    play: mouse.lock,
    played: () => ({ ...source.tally(), gameSeconds: engine.steps() * STEP }),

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
      engine.stop();
      views.dispose();
      scopeView.dispose();
      overlay?.dispose();
      overlay = null;
      lightPool.dispose();
      sound.dispose();
      source.dispose();
      // What the GPU's timer still waits on, while its context is there.
      stats?.dispose();
      engine.dispose();
    },
  };
}
