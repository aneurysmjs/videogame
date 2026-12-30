import { REVISION } from 'three';
import { createGame, type CreateGameParams, type Game } from '@/modules/game/engine/createGame';
import type { MakeDrawer } from '@/modules/game/engine/drawer';
import { loadPhysics, type RapierModule } from '@/modules/game/engine/physicsWorld';
import { createAssetStore } from '@/modules/game/infra/assetStore';
import { CONTENT } from '@/modules/game/infra/content';
import { loadDrawer } from '@/modules/game/infra/loadDrawer';
import { modelFileSize } from '@/modules/game/infra/propModels';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, defaultTuning } from '@/modules/game/lib/content';
import { chance } from '@/modules/game/lib/hash';
import { type Quality, QUALITIES } from '@/modules/game/lib/quality';
import { DEFAULT_RENDERER, type DrawnBy, type RendererChoice } from '@/modules/game/lib/renderer';
import type { FrameCounts, GpuTime, MeasuredFrame } from '@/modules/game/lib/stats';
import { gameSetup } from '@/modules/game/lib/step/setup';
import type { Dressing } from '@/modules/game/lib/surface';
import type { Tuning } from '@/modules/game/lib/tuning';
import { createBenchControls } from '@/modules/studio/engine/benchControls';
import {
  type BenchGuests,
  type BenchGuestsParams,
  createBenchGuests,
} from '@/modules/studio/engine/benchGuests';
import { createMadeTrace } from '@/modules/studio/engine/benchTrace';
import {
  BENCH_DRONES,
  BENCH_PLAYERS,
  benchLoadout,
  type BenchPlan,
  benchQuality,
  type BenchRenderer,
  type BenchResult,
  benchSamples,
  type BenchScene,
  type BenchStage,
  benchSummary,
  type Made,
  stageAt,
} from '@/modules/studio/lib/bench';
import { benchSeats } from '@/modules/studio/lib/benchSeats';

/**
 * A run of the combat benchmark (`lib/bench.ts`), on the real game: made in `container`, played
 * by the bot through its controls (`engine/benchControls.ts`), every frame a step of the rules
 * (`CreateGameParams.frameTime`), with the other players drawn over it in the eight-player scene
 * (`engine/benchGuests.ts`), drawn by the renderer asked for (`lib/renderer.ts`). It waits,
 * paused, until every file is in and drawn, plays the plan step by step, recording every frame as
 * the loop measured it (`GameEvents.onFrame`) and what it made for the GPU to draw with
 * (`engine/benchTrace.ts`), saves the canvas at the plan's marks, and sums it all up
 * (`BenchResult`).
 *
 * The same seed draws the same frames: the rules roll from it, what is drawn at random too
 * (`CreateGameParams.random`), and nothing reads the time a frame really took.
 */

/** What makes a run's game, and the others drawn over it: the engine's own, or a test's. */
export interface BenchEngine {
  createGame(container: HTMLElement, params: CreateGameParams): Game;
  createGuests(params: BenchGuestsParams): BenchGuests;
  /** The physics engine, started. */
  loadPhysics(): Promise<RapierModule>;
  /** What makes the renderer chosen, its code fetched: nothing for today's (`loadDrawer`). */
  loadDrawer(choice: RendererChoice, quality: Quality): Promise<MakeDrawer | undefined>;
}

const ENGINE: BenchEngine = {
  createGame,
  createGuests: createBenchGuests,
  loadPhysics,
  loadDrawer,
};

/** Where a run is. */
export interface BenchProgress {
  /**
   * - `loading`: its files are on their way;
   * - `settling`: all in, the game paused while they are drawn for the first time;
   * - `running`: the plan, step by step;
   * - `ending`: played, the GPU's last answers on their way.
   */
  phase: 'loading' | 'settling' | 'running' | 'ending';
  /** Bytes of files in, and of how many. */
  loaded: number;
  total: number;
  /** Steps of the plan run, and the stage the next is in. */
  step: number;
  stage: BenchStage;
}

/** The canvas as a frame left it, at one of the plan's marks. */
export interface BenchImage {
  stage: BenchStage;
  /** Steps run when it was saved. */
  step: number;
  /** A PNG. */
  blob: Blob;
}

/** What a run comes to. */
export interface BenchOutcome {
  result: BenchResult;
  /** The canvas at each mark, in order: fewer where the browser gave none. */
  images: BenchImage[];
}

export interface BenchRunParams {
  /** Where the game's canvas goes: its size is the canvas's. */
  container: HTMLElement;
  scene: BenchScene;
  /** The level's id. */
  level: string;
  seed: number;
  plan: BenchPlan;
  /** What draws it: today's renderer unless given. */
  renderer?: RendererChoice;
  /**
   * How much of the picture it is drawn with (`lib/quality.ts`): the medium tier unless given,
   * whatever the device (a run is the same run on any).
   */
  quality?: Quality;
  /**
   * Whether what the other players fire throws light (the eight-player scene's): not unless
   * told, so the scene stays lit as a game of one, and comparable with every run before.
   */
  guestLights?: boolean;
  /**
   * Whether each view is timed on its own (each stage's `viewsBy`): not unless told. It reads
   * the clock twice a view a player a frame, so a run that judges the frame's time leaves it off.
   */
  viewTimes?: boolean;
  /** What it is played with: what ships, as it is tuned, unless given. */
  content?: Content;
  /** What its level wears (`lib/surface.ts`): what ships, unless given. */
  dressing?: Dressing;
  tuning?: Tuning;
  /** The build's commit, where the page knows it. */
  commit?: string | null;
  /** Told where the run is: as it loads, then once a second of the plan. */
  onProgress?(progress: BenchProgress): void;
  engine?: BenchEngine;
}

export interface BenchRun {
  /** What it came to; `null` once called off. Rejects with what stopped it. */
  done: Promise<BenchOutcome | null>;
  /** Call it off and release its game: `done` gives `null`. */
  cancel(): void;
}

/** What the canvas must have drawn the same for a moment before a run begins: everything is in. */
const SETTLE = {
  /** Frames in a row, and ms, with nothing new drawn or put on the GPU. */
  frames: 90,
  ms: 2000,
  counts: ['drawCalls', 'triangles', 'geometries', 'textures', 'programs'],
} as const satisfies { frames: number; ms: number; counts: readonly (keyof FrameCounts)[] };

/**
 * What a run waits, once played, for the GPU's answers about its last frames: frames, and ms. An
 * answer comes a frame late at a display's 60 a second; with the display's cap off twelve frames
 * go by in a hundredth of a second, and an answer has come 165 ms late.
 */
const LATE = { frames: 12, ms: 250 } as const;

/** Steps between two reports of a run's progress: a second. */
const PROGRESS_EVERY = 60;

/** The GPU, and what times it. */
type GpuFacts = Pick<BenchRenderer, 'gpu' | 'gpuTimer'>;

/** What of a WebGPU adapter a run reads. */
interface Adapter {
  info?: Partial<Record<'vendor' | 'architecture' | 'device' | 'description', string>>;
  features: { has(name: string): boolean };
}

/** The browser's WebGPU, where it has one. */
interface WebGpu {
  requestAdapter(): Promise<Adapter | null>;
}

/** The GPU a canvas drawn through WebGL is on, as its context says. */
function webglFacts(canvas: HTMLCanvasElement | null): GpuFacts {
  // The context the renderer made: asking again for its kind gives the same one.
  const gl = canvas?.getContext('webgl2') ?? null;
  const names = gl?.getExtension('WEBGL_debug_renderer_info');
  const gpu = gl && names ? gl.getParameter(names.UNMASKED_RENDERER_WEBGL) : null;
  const timer = 'EXT_disjoint_timer_query_webgl2';

  return {
    gpu: typeof gpu === 'string' ? gpu : null,
    gpuTimer: gl?.getExtension(timer) ? timer : null,
  };
}

/**
 * The GPU a page is given through WebGPU: the adapter the browser gives when asked as three.js
 * asks (for no power preference), so the one it draws on. three.js times the GPU wherever the
 * adapter can (`timestamp-query`).
 */
async function webgpuFacts(): Promise<GpuFacts> {
  const gpu: WebGpu | undefined = Reflect.get(navigator, 'gpu');
  const adapter = await gpu?.requestAdapter().catch(() => null);
  const { vendor, architecture, device, description } = adapter?.info ?? {};
  const named = [vendor, architecture, device, description].filter(Boolean).join(' ');
  const timer = 'timestamp-query';

  return { gpu: named || null, gpuTimer: adapter?.features.has(timer) ? timer : null };
}

interface RendererOfParams {
  asked: RendererChoice;
  /** What the game says draws it: `null` from a game that never drew. */
  drawnBy: DrawnBy | null;
  canvas: HTMLCanvasElement | null;
}

/** What drew a run: the renderer as the game names it, the GPU as its API does. */
async function rendererOf({ asked, drawnBy, canvas }: RendererOfParams): Promise<BenchRenderer> {
  const facts = drawnBy?.backend === 'WebGPU' ? await webgpuFacts() : webglFacts(canvas);

  return {
    asked,
    name: drawnBy?.renderer ?? 'WebGLRenderer',
    three: REVISION,
    backend: drawnBy?.backend ?? 'WebGL 2',
    ...facts,
  };
}

/**
 * Start a run of `plan` in `container`. It plays by itself: `done` gives its result and the
 * images saved on the way, and `cancel` calls it off. Its game, its files and its canvas are
 * released as it ends, however it ends.
 */
export function startBenchRun({
  container,
  scene,
  level,
  seed,
  plan,
  renderer: asked = DEFAULT_RENDERER,
  quality = QUALITIES.medium,
  guestLights = false,
  viewTimes = false,
  content = CONTENT,
  dressing,
  tuning = defaultTuning(content),
  commit = null,
  onProgress,
  engine = ENGINE,
}: BenchRunParams): BenchRun {
  let over = false;
  let release: () => void = () => undefined;
  let settle: (outcome: BenchOutcome | null) => void = () => undefined;
  let fail: (error: unknown) => void = () => undefined;
  const done = new Promise<BenchOutcome | null>((resolve, reject) => {
    settle = resolve;
    fail = reject;
  });

  /** The run ends, here and now: released, and `done` told. */
  function end(tell: () => void) {
    if (over) {
      return;
    }
    over = true;
    release();
    tell();
  }

  async function begin() {
    const began = performance.now();
    const [rapier, drawer] = await Promise.all([
      engine.loadPhysics(),
      engine.loadDrawer(asked, quality),
    ]);
    if (over) {
      return;
    }

    const loadout = benchLoadout(content);
    /** The game's own setup, made here too: the seats are on its level's floor. */
    const planned = gameSetup({ content, level, tuning, seed, loadout });
    const seats = benchSeats({
      level: planned.level,
      grid: planned.world.grid,
      players: BENCH_PLAYERS[scene],
    });
    const store = createAssetStore({ sizeOf: modelFileSize });
    let rolls = 0;
    const random = () => chance([seed, rolls++]);
    const guests =
      seats.length > 1
        ? engine.createGuests({
            plan,
            seats: seats.slice(1),
            seed,
            rapier,
            store,
            random,
            lights: guestLights,
          })
        : null;

    const frames: MeasuredFrame[] = [];
    /** What each of them made for the GPU to draw with, and what was made before the first. */
    const made: Made[] = [];
    let madeFirst: Made = { pipelines: 0, shaders: 0 };
    /** The frames an image was saved after, and the images as they come. */
    const saved: number[] = [];
    const images: BenchImage[] = [];
    const pending: Promise<void>[] = [];
    /** The GPU's answers that came once the plan was played. */
    const late: GpuTime[] = [];
    let phase: BenchProgress['phase'] = 'loading';
    /** Its result is made: only the images' files are still being written. */
    let concluded = false;
    let mode = plan.stages[0].mode;
    /** What the canvas last drew, since when, and for how many frames. */
    let drawn = '';
    let since = 0;
    let still = 0;
    let firstFrame: number | null = null;
    let ready = 0;
    /** The frame the plan's last step was drawn in, and when. */
    let last = 0;
    let played = 0;

    const canvasOf = () => container.querySelector('canvas');

    /** `measured` with what the others added: their rules counted as rules, their shots and pieces. */
    function withGuests(measured: MeasuredFrame): MeasuredFrame {
      if (!guests) {
        return measured;
      }
      const cost = guests.cost();

      return {
        ...measured,
        rules: measured.rules + cost.rules,
        views: Math.max(0, measured.views - cost.rules),
        counts: {
          ...measured.counts,
          shots: measured.counts.shots + cost.shots,
          pieces: measured.counts.pieces + cost.pieces,
          pieceTriangles: measured.counts.pieceTriangles + cost.pieceTriangles,
        },
      };
    }

    function report(step: number) {
      const { loaded, total } = store.progress();
      onProgress?.({ phase, loaded, total, step, stage: stageAt(plan, step).stage });
    }

    /** Save the canvas as the frame just drawn left it: read back now, a PNG a moment later. */
    function save(step: number) {
      const canvas = canvasOf();
      if (!canvas) {
        return;
      }
      const stage = stageAt(plan, Math.max(0, step - 1)).stage;
      pending.push(
        new Promise((resolve) => {
          canvas.toBlob((blob) => {
            if (blob) {
              images.push({ stage, step, blob });
            }
            resolve();
          }, 'image/png');
        }),
      );
    }

    /** Paused, the game draws what it has: begin once every file is in and nothing new is drawn. */
    function settling(measured: MeasuredFrame, now: number) {
      const { loaded, total } = store.progress();
      const counted = SETTLE.counts.map((key) => measured.counts[key]).join('/');
      const next: BenchProgress['phase'] = loaded < total ? 'loading' : 'settling';
      if (next !== phase) {
        phase = next;
        report(0);
      }
      if (loaded < total || counted !== drawn) {
        drawn = counted;
        since = now;
        still = 0;

        return;
      }
      still += 1;
      if (still >= SETTLE.frames && now - since >= SETTLE.ms) {
        phase = 'running';
        ready = now;
        madeFirst = madeSoFar;
        report(0);
        game.setPaused(false);
      }
    }

    /** A frame of the plan: recorded, and what its step count asks for done. */
    function running(measured: MeasuredFrame, now: number, madeIn: Made) {
      const frame = withGuests(measured);
      const { step } = frame;
      frames.push(frame);
      made.push(madeIn);
      // What the enemies do from the next step on.
      const next = stageAt(plan, step).mode;
      if (next !== mode) {
        mode = next;
        game.setEnemyMode(mode);
      }
      // A mark is saved once: after the frame its step ran in, not those that wait on a slowed game.
      if (plan.marks.includes(step) && frame.steps > 0) {
        saved.push(frame.frame);
        save(step);
      }
      if (step >= plan.steps) {
        phase = 'ending';
        last = frame.frame;
        played = now;
        game.setPaused(true);
        report(step);
      } else if (frame.steps > 0 && step % PROGRESS_EVERY === 0) {
        report(step);
      }
    }

    /** Played: a few frames more for the GPU's last answers, then the result. */
    function ending(measured: MeasuredFrame, now: number) {
      late.push(...measured.gpuTimes);
      if (measured.frame - last < LATE.frames || now - played < LATE.ms) {
        return;
      }
      concluded = true;
      // The late answers go with the run's last frame: each says which frame it is for.
      const final = frames[frames.length - 1];
      const record = {
        frames: [...frames.slice(0, -1), { ...final, gpuTimes: [...final.gpuTimes, ...late] }],
        made,
        saved,
      };
      const canvas = canvasOf();
      const players = BENCH_PLAYERS[scene];
      const result: Omit<BenchResult, 'renderer'> = {
        version: 7,
        at: new Date().toISOString(),
        commit,
        scene,
        players,
        drones: players * BENCH_DRONES,
        enemies: planned.level.enemies.length + (guests?.enemies() ?? 0),
        // Only where there are others to throw it.
        guestLights: guests !== null && guestLights,
        viewTimes,
        level,
        character: loadout.character,
        seed,
        plan,
        quality: benchQuality({
          quality,
          pixelRatio: game.pixelRatio(),
          passes: game.passes(),
          lighting: game.lighting(),
          probes: game.probes(),
        }),
        held: game.held(),
        page: {
          userAgent: navigator.userAgent,
          width: canvas?.width ?? 0,
          height: canvas?.height ?? 0,
          isolated: globalThis.crossOriginIsolated === true,
        },
        start: {
          created: (created - began) / 1000,
          firstFrame: ((firstFrame ?? created) - began) / 1000,
          ready: (ready - began) / 1000,
          fetched: store.fetched(),
          made: madeFirst,
          bake: game.probes()?.baked ?? null,
        },
        summary: benchSummary(record, plan),
        samples: benchSamples(record),
      };
      // The images are read back already: only their PNGs are still being written. What drew
      // is asked now, while the game still has its canvas.
      Promise.all([rendererOf({ asked, drawnBy: game.drawnBy(), canvas }), ...pending]).then(
        ([drew]) => {
          end(() =>
            settle({
              result: { ...result, renderer: drew },
              images: images.sort((a, b) => a.step - b.step),
            }),
          );
        },
        (error: unknown) => end(() => fail(error)),
      );
    }

    function onFrame(measured: MeasuredFrame) {
      if (over || concluded) {
        return;
      }
      try {
        const now = performance.now();
        firstFrame ??= now;
        // What was made since the frame before this one was told of: by this frame, or between.
        const madeIn = trace.take();
        if (phase === 'running') {
          running(measured, now, madeIn);
        } else if (phase === 'ending') {
          ending(measured, now);
        } else {
          madeSoFar = {
            pipelines: madeSoFar.pipelines + madeIn.pipelines,
            shaders: madeSoFar.shaders + madeIn.shaders,
          };
          settling(measured, now);
        }
      } catch (error) {
        end(() => fail(error));
      }
    }

    /** Everything the page makes for the GPU from here on, whatever draws. */
    const trace = createMadeTrace();
    let madeSoFar: Made = { pipelines: 0, shaders: 0 };
    release = () => trace.dispose();

    const game = engine.createGame(container, {
      level,
      content,
      ...(dressing ? { dressing } : {}),
      tuning,
      loadout,
      seed,
      assets: store,
      enemyMode: mode,
      // Nobody goes down: a run is the same fight to its end.
      untouchable: true,
      quality,
      controls: createBenchControls({ plan, seat: seats[0] }),
      frameTime: STEP,
      random,
      timeViews: viewTimes,
      drawer,
      events: {
        onFrame,
        // A renderer that could not start, or lost its device: the run is over, and says why.
        onFailure: (error) => end(() => fail(error)),
      },
    });
    const created = performance.now();
    release = () => {
      trace.dispose();
      game.dispose();
      store.dispose();
    };
    // Nothing steps until everything is in and drawn: the first step is the plan's first.
    game.setPaused(true);
    if (guests) {
      game.setOverlay(guests.make);
    }
    report(0);
  }

  begin().catch((error: unknown) => end(() => fail(error)));

  return {
    done,
    cancel: () => end(() => settle(null)),
  };
}
