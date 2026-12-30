import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import type { CreateGameParams, Game } from '@/modules/game/engine/createGame';
import type { MakeDrawer } from '@/modules/game/engine/drawer';
import type { MakeOverlay } from '@/modules/game/engine/frame';
import type { RapierModule } from '@/modules/game/engine/physicsWorld';
import { STEP } from '@/modules/game/lib/clock';
import { defaultTuning } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_LEVEL_DEFINITION } from '@/modules/game/lib/fixtures';
import { chance } from '@/modules/game/lib/hash';
import type { ProbeCounts } from '@/modules/game/lib/probes';
import {
  isLightingAsAsked,
  LIGHTS_AS_EVER,
  lightingOf,
  QUALITIES,
  type Quality,
  qualityOf,
  SHADOWS_AS_EVER,
} from '@/modules/game/lib/quality';
import type { FrameCounts, GpuTime, MeasuredFrame } from '@/modules/game/lib/stats';
import type { Held } from '@/modules/game/lib/videoMemory';
import type { BenchGuestsParams, GuestsCost } from '@/modules/studio/engine/benchGuests';
import {
  type BenchEngine,
  type BenchOutcome,
  type BenchProgress,
  type BenchRun,
  type BenchRunParams,
  startBenchRun,
} from '@/modules/studio/engine/benchRun';
import {
  BENCH_STAGES,
  benchLoadout,
  type BenchPlan,
  type BenchProbes,
  benchSamples,
  benchSummary,
} from '@/modules/studio/lib/bench';

/** A run of a second a stage, two of firefight: long enough to be told of once a second. */
const LENGTHS = [60, 60, 120, 60, 60];
const PLAN: BenchPlan = (() => {
  let from = 0;
  const stages = BENCH_STAGES.map((stage, index) => {
    const planned = {
      stage,
      from,
      to: from + LENGTHS[index],
      mode:
        stage === 'firefight' || stage === 'heavy'
          ? ('fighting' as const)
          : ('patrolling' as const),
    };
    from = planned.to;

    return planned;
  });

  return { stages, steps: from, marks: [30, 90, 180, 270, 330] };
})();

const SEED = 7;

/** The physics engine stands in: nothing here steps a world. */
const RAPIER = { stands: 'in' } as unknown as RapierModule;

/** The canvas's context stands in: it names its GPU and has a timer for it. */
const GL = {
  getExtension: (name: string) =>
    name === 'WEBGL_debug_renderer_info'
      ? { UNMASKED_RENDERER_WEBGL: 0x9246 }
      : name === 'EXT_disjoint_timer_query_webgl2'
        ? {}
        : null,
  getParameter: () => 'Test GPU',
};

const COUNTS: FrameCounts = {
  drawCalls: 80,
  shadowDraws: 40,
  triangles: 100_000,
  geometries: 30,
  textures: 20,
  programs: 12,
  pieces: 0,
  pieceTriangles: 0,
  particles: 0,
  shots: 0,
  lights: 1,
  copies: 0,
};

interface FrameParams {
  /** Which frame, and the steps run by its end. */
  frame: number;
  step: number;
  /** Steps run in it: one, unless the game is paused or slowed. */
  steps?: number;
  counts?: Partial<FrameCounts>;
  gpuTimes?: GpuTime[];
}

/** A frame as the loop measures it. */
function measured({
  frame,
  step,
  steps = 1,
  counts = {},
  gpuTimes = [],
}: FrameParams): MeasuredFrame {
  return {
    at: frame / 60,
    interval: 1 / 60,
    work: 0.004,
    steps,
    rules: 0.001,
    views: 0.002,
    submit: 0.001,
    gpu: gpuTimes.at(-1)?.seconds ?? null,
    frame,
    step,
    counts: { ...COUNTS, ...counts },
    gpuTimes,
  };
}

/** The game's handle, every method a mock. */
type GameMock = { [Method in keyof Game]: Mock<Game[Method]> };

/** A game a run made: where, what it was given, its handle and its canvas. */
interface MadeGame {
  container: HTMLElement;
  params: CreateGameParams;
  handle: GameMock;
  canvas: HTMLCanvasElement;
}

/** The other players a run made: what they were given, and what they cost a frame. */
interface MadeGuests {
  params: BenchGuestsParams;
  make: MakeOverlay;
  cost: GuestsCost;
}

/** The engine standing in: jsdom has no WebGL. Each game and each crowd made is kept. */
interface FakeEngine extends BenchEngine {
  games: MadeGame[];
  guests: MadeGuests[];
}

/** The page's clock, in ms: the tests move it. */
let now = 0;

function fakeEngine(): FakeEngine {
  const games: MadeGame[] = [];
  const guests: MadeGuests[] = [];

  return {
    games,
    guests,
    // The physics engine takes a tenth of a second to start.
    loadPhysics: async () => {
      now += 100;

      return RAPIER;
    },
    // Today's renderer is in the engine: nothing more to fetch.
    loadDrawer: async () => undefined,
    createGame(container, params) {
      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1080;
      canvas.getContext = (() => GL) as unknown as HTMLCanvasElement['getContext'];
      canvas.toBlob = (callback) => callback(new Blob(['png'], { type: 'image/png' }));
      container.append(canvas);
      const handle: GameMock = {
        setTuning: vi.fn<Game['setTuning']>(),
        setLook: vi.fn<Game['setLook']>(),
        setDrones: vi.fn<Game['setDrones']>(),
        setPaused: vi.fn<Game['setPaused']>(),
        setTimeScale: vi.fn<Game['setTimeScale']>(),
        stepOnce: vi.fn<Game['stepOnce']>(),
        setEnemyMode: vi.fn<Game['setEnemyMode']>(),
        setUntouchable: vi.fn<Game['setUntouchable']>(),
        respawnEnemies: vi.fn<Game['respawnEnemies']>(),
        setCamera: vi.fn<Game['setCamera']>(),
        lookFrom: vi.fn<Game['lookFrom']>(),
        setOverlay: vi.fn<Game['setOverlay']>(),
        drawnBy: vi.fn<Game['drawnBy']>(() => ({ renderer: 'WebGLRenderer', backend: 'WebGL 2' })),
        // As today's renderer answers: the passes of a tier that has them, at the tier's scale.
        held: vi.fn<Game['held']>(() => HELD),
        passes: vi.fn<Game['passes']>(() =>
          params.quality?.passes ? ['world', 'copy', 'bloom', 'output'] : null,
        ),
        pixelRatio: vi.fn<Game['pixelRatio']>(() => params.quality?.renderScale ?? 1),
        // As a game on today's renderer answers: the tier's own.
        lighting: vi.fn<Game['lighting']>(() =>
          lightingOf(params.quality ?? QUALITIES.medium, false),
        ),
        // As a game on today's renderer answers: the tier's grid, baked in a second and a half.
        probes: vi.fn<Game['probes']>(() =>
          (params.quality ?? QUALITIES.medium).probes
            ? { counts: PROBE_COUNTS, baked: 1500 }
            : null,
        ),
        play: vi.fn<Game['play']>(),
        played: vi.fn<Game['played']>(() => ({ enemiesDown: 0, deaths: 0, gameSeconds: 0 })),
        dispose: vi.fn<Game['dispose']>(() => canvas.remove()),
      };
      games.push({ container, params, handle, canvas });

      return handle;
    },
    createGuests(params) {
      const made: MadeGuests = {
        params,
        make: vi.fn<MakeOverlay>(),
        cost: { rules: 0.0005, shots: 3, pieces: 2, pieceTriangles: 40 },
      };
      guests.push(made);

      return { make: made.make, cost: () => made.cost, enemies: () => params.seats.length };
    },
  };
}

/** A run under test: the engine standing in, what the run was told, and how it ended. */
interface Bench {
  engine: FakeEngine;
  container: HTMLElement;
  run: BenchRun;
  progress: BenchProgress[];
  /** `done`'s answer once it has one: `undefined` until then. */
  outcome(): BenchOutcome | null | undefined;
  /** Its game, once the physics engine is in and the game made. */
  game(): Promise<MadeGame>;
}

function startOn(params: Partial<BenchRunParams> = {}, engine = fakeEngine()): Bench {
  const container = document.createElement('div');
  const progress: BenchProgress[] = [];
  let outcome: BenchOutcome | null | undefined;
  const run = startBenchRun({
    container,
    scene: 'solo',
    level: TEST_LEVEL_DEFINITION.id,
    seed: SEED,
    plan: PLAN,
    content: TEST_CONTENT,
    onProgress: (told) => progress.push(told),
    engine,
    ...params,
  });
  // A run that fails is each test's own to look at.
  run.done.then(
    (ended) => {
      outcome = ended;
    },
    () => undefined,
  );

  return {
    engine,
    container,
    run,
    progress,
    outcome: () => outcome,
    async game() {
      await vi.waitFor(() => expect(engine.games).toHaveLength(1));

      return engine.games[0];
    },
  };
}

/** The game draws a frame, `ms` after the one before: the run is told what the loop measured. */
function draw({ params }: MadeGame, frame: FrameParams, ms = 16): MeasuredFrame {
  const drawn = measured(frame);
  now += ms;
  params.events?.onFrame?.(drawn);

  return drawn;
}

/** The frames a paused game draws until the run begins: nothing new for ninety, 30 ms apart. */
const SETTLING = 91;

/** Draw the paused game until the run begins: the frame it began after. */
function settle(game: MadeGame): number {
  for (let frame = 1; frame <= SETTLING; frame++) {
    draw(game, { frame, step: 0, steps: 0 }, 30);
  }

  return SETTLING;
}

/** The plan played: every frame the run recorded, and the last frame's number. */
interface Ran {
  frames: MeasuredFrame[];
  last: number;
}

/**
 * Play the whole plan after `from`, a frame a step, but one frame more in which no step ran
 * (the game slowed after a laser's kill) right after the firefight's mark.
 */
function playPlan(game: MadeGame, from: number): Ran {
  const frames: MeasuredFrame[] = [];
  let frame = from;
  for (let step = 1; step <= PLAN.steps; step++) {
    frames.push(draw(game, { frame: ++frame, step }));
    if (step === 180) {
      frames.push(draw(game, { frame: ++frame, step, steps: 0 }));
    }
  }

  return { frames, last: frame };
}

/** What a run waits, once played, for the GPU's last answers: frames, and ms. */
const LATE_FRAMES = 12;
const LATE_MS = 250;

/** The browser has WebGPU, as far as a run asks it: `gpu` is its `navigator.gpu`. */
function browserGpu(gpu: object) {
  Object.defineProperty(navigator, 'gpu', { configurable: true, value: gpu });
}

/** Play a run from its game's first frame to its result. */
async function played(bench: Bench, game: MadeGame): Promise<BenchOutcome | null> {
  const { last } = playPlan(game, settle(game));
  for (let late = 1; late <= LATE_FRAMES + 1; late++) {
    draw(game, { frame: last + late, step: PLAN.steps, steps: 0 }, 60);
  }

  return bench.run.done;
}

/** How many probes the fake game's grid has each way, where its tier has one. */
const PROBE_COUNTS: ProbeCounts = { x: 30, y: 5, z: 30 };

/** The grid a run on `quality` records, as the fake game answers. */
function recordedProbes(quality: Quality): BenchProbes | null {
  return quality.probes && { ...quality.probes, counts: PROBE_COUNTS };
}

/** What the fake game says it holds on the graphics card: the record keeps it as given. */
const HELD: Held = {
  maps: { count: 11, bytes: 212_500_000 },
  targets: { count: 1, bytes: 33_600_000 },
  meshes: { count: 40, bytes: 5_800_000 },
  bytes: 251_900_000,
  shared: true,
};

describe('startBenchRun', () => {
  beforeEach(() => {
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(navigator, 'gpu');
  });

  it('makes the real game for a run: paused, the bot at its controls, a frame a step, nobody hurt', async () => {
    const bench = startOn();
    const { container, params, handle } = await bench.game();

    expect(container).toBe(bench.container);
    expect(params.content).toBe(TEST_CONTENT);
    expect(params.tuning).toEqual(defaultTuning(TEST_CONTENT));
    expect(params.loadout).toEqual(benchLoadout(TEST_CONTENT));
    expect(params.level).toBe(TEST_LEVEL_DEFINITION.id);
    expect(params.seed).toBe(SEED);
    expect(params.enemyMode).toBe('patrolling');
    expect(params.untouchable).toBe(true);
    // The medium tier unless told: the picture a run was always drawn with.
    expect(params.quality).toBe(QUALITIES.medium);
    // Every frame is a step of the rules, whatever time it really took.
    expect(params.frameTime).toBe(STEP);
    expect(params.controls).toBeTypeOf('function');
    // What is drawn at random is rolled from the seed: the same every run.
    expect([params.random?.(), params.random?.(), params.random?.()]).toEqual([
      chance([SEED, 0]),
      chance([SEED, 1]),
      chance([SEED, 2]),
    ]);
    // Nothing steps until everything is in and drawn, and nobody is drawn over a game of one.
    expect(handle.setPaused.mock.calls).toEqual([[true]]);
    expect(handle.setOverlay).not.toHaveBeenCalled();
    expect(bench.engine.guests).toHaveLength(0);
    expect(bench.progress).toEqual([
      { phase: 'loading', loaded: 0, total: 0, step: 0, stage: 'warmup' },
    ]);
  });

  it('begins once nothing new has been drawn for ninety frames and two seconds', async () => {
    const bench = startOn();
    const game = await bench.game();
    const { setPaused } = game.handle;
    let frame = 0;
    const paused = (count: number, ms: number, counts: Partial<FrameCounts> = {}) => {
      for (let drawn = 0; drawn < count; drawn++) {
        draw(game, { frame: ++frame, step: 0, steps: 0, counts }, ms);
      }
    };

    // Plenty of frames, all alike, but in a second and a half: too soon.
    paused(1, 16);
    paused(95, 16);
    expect(setPaused).toHaveBeenCalledTimes(1);
    expect(bench.progress.at(-1)).toMatchObject({ phase: 'settling', step: 0 });

    // A texture goes up: the wait begins again. Then long enough, but a frame short of ninety.
    paused(1, 16, { textures: 21 });
    paused(89, 40, { textures: 21 });
    expect(setPaused).toHaveBeenCalledTimes(1);

    paused(1, 40, { textures: 21 });

    expect(setPaused.mock.calls).toEqual([[true], [false]]);
    expect(bench.progress.at(-1)).toEqual({
      phase: 'running',
      loaded: 0,
      total: 0,
      step: 0,
      stage: 'warmup',
    });
  });

  it('plays the plan: the enemies do as each stage says, and it is told of once a second', async () => {
    const bench = startOn();
    const game = await bench.game();
    const { setEnemyMode, setPaused } = game.handle;
    const from = settle(game);
    bench.progress.length = 0;
    /** The step after which the enemies were told what to do. */
    const told: Record<number, string> = {};

    for (let step = 1; step <= PLAN.steps; step++) {
      const before = setEnemyMode.mock.calls.length;
      draw(game, { frame: from + step, step });
      if (setEnemyMode.mock.calls.length > before) {
        told[step] = setEnemyMode.mock.lastCall?.[0] ?? '';
      }
    }

    // They fight from the firefight's first step to the heavy stage's last.
    expect(told).toEqual({ 120: 'fighting', 300: 'patrolling' });
    expect(bench.progress.map(({ phase, step, stage }) => [phase, step, stage])).toEqual([
      ['running', 60, 'patrol'],
      ['running', 120, 'firefight'],
      ['running', 180, 'firefight'],
      ['running', 240, 'heavy'],
      ['running', 300, 'aftermath'],
      ['ending', 360, 'aftermath'],
    ]);
    // Played: the game stops stepping, and goes on drawing for the GPU's last answers.
    expect(setPaused.mock.calls).toEqual([[true], [false], [true]]);
    expect(bench.outcome()).toBeUndefined();
  });

  it('gives the result twelve frames and a quarter of a second on: every frame it recorded, summed up, and the canvas at each mark', async () => {
    const bench = startOn({ commit: 'abc1234' });
    const game = await bench.game();
    const settled = settle(game);
    const ready = now;
    const { frames, last } = playPlan(game, settled);
    const played = now;

    // The GPU answers for the last frames once the plan is played: three frames on, here.
    const answer = { frame: last, seconds: 0.006 };
    for (let late = 1; late <= LATE_FRAMES; late++) {
      draw(game, {
        frame: last + late,
        step: PLAN.steps,
        steps: 0,
        gpuTimes: late === 3 ? [answer] : [],
      });
    }
    await Promise.resolve();
    // Twelve frames on, but a fifth of a second: an answer may still be on its way.
    expect(now - played).toBeLessThan(LATE_MS);
    expect(bench.outcome()).toBeUndefined();
    expect(game.handle.dispose).not.toHaveBeenCalled();

    draw(game, { frame: last + LATE_FRAMES + 1, step: PLAN.steps, steps: 0 }, 60);
    expect(now - played).toBeGreaterThanOrEqual(LATE_MS);
    const outcome = await bench.run.done;

    const final = frames[frames.length - 1];
    const record = {
      frames: [...frames.slice(0, -1), { ...final, gpuTimes: [answer] }],
      // jsdom has neither WebGL nor WebGPU to make anything through.
      made: frames.map(() => ({ pipelines: 0, shaders: 0 })),
      // The frame each mark's step ran in: not the one that waited on the slowed game.
      saved: PLAN.marks.map((mark) => settled + mark + (mark > 180 ? 1 : 0)),
    };
    expect(outcome?.result).toEqual({
      version: 7,
      held: HELD,
      at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      commit: 'abc1234',
      scene: 'solo',
      players: 1,
      drones: 4,
      enemies: TEST_LEVEL_DEFINITION.enemies.length,
      guestLights: false,
      viewTimes: false,
      level: TEST_LEVEL_DEFINITION.id,
      character: 'test-player',
      seed: SEED,
      plan: PLAN,
      renderer: {
        asked: 'classic',
        name: 'WebGLRenderer',
        three: expect.stringMatching(/^\d+/),
        backend: 'WebGL 2',
        gpu: 'Test GPU',
        gpuTimer: 'EXT_disjoint_timer_query_webgl2',
      },
      quality: {
        tier: 'medium',
        renderScale: 1,
        pixelRatio: 1,
        pipeline: 'off',
        passes: null,
        shadows: SHADOWS_AS_EVER,
        lights: LIGHTS_AS_EVER,
        probes: recordedProbes(QUALITIES.medium),
        lighting: 'tier',
      },
      page: { userAgent: navigator.userAgent, width: 1920, height: 1080, isolated: false },
      // Asked for at 1000 ms: the physics engine a tenth of a second, the first frame 30 ms on.
      start: {
        created: expect.closeTo(0.1, 6),
        firstFrame: expect.closeTo(0.13, 6),
        ready: expect.closeTo((ready - 1000) / 1000, 6),
        fetched: 0,
        made: { pipelines: 0, shaders: 0 },
        bake: QUALITIES.medium.probes ? 1500 : null,
      },
      summary: benchSummary(record, PLAN),
      samples: benchSamples(record),
    });
    // The late answer is the last frame's, and the frame that waited is among those recorded.
    expect(outcome?.result.samples.gpu.at(-1)).toBe(6);
    expect(outcome?.result.samples.step).toHaveLength(PLAN.steps + 1);
    expect(outcome?.images.map(({ stage, step }) => [stage, step])).toEqual([
      ['warmup', 30],
      ['patrol', 90],
      ['firefight', 180],
      ['heavy', 270],
      ['aftermath', 330],
    ]);
    expect(outcome?.images.every(({ blob }) => blob.type === 'image/png')).toBe(true);

    // Its game is released with the run, and a frame still on its way says nothing more.
    expect(game.handle.dispose).toHaveBeenCalledTimes(1);
    expect(bench.container.querySelector('canvas')).toBeNull();
    expect(() => draw(game, { frame: last + 20, step: PLAN.steps, steps: 0 })).not.toThrow();
  });

  it('draws seven more players over the game of eight, and counts what they cost', async () => {
    const bench = startOn({ scene: 'eight' });
    const game = await bench.game();
    const [guests] = bench.engine.guests;

    expect(bench.engine.guests).toHaveLength(1);
    expect(guests.params.seats.map(({ seat }) => seat)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(guests.params.plan).toBe(PLAN);
    expect(guests.params.seed).toBe(SEED);
    expect(guests.params.rapier).toBe(RAPIER);
    // They are drawn from the game's own files, and roll what they draw from the same dice.
    expect(guests.params.store).toBe(game.params.assets);
    expect(guests.params.random).toBe(game.params.random);
    expect(game.handle.setOverlay.mock.calls).toEqual([[guests.make]]);

    const { last } = playPlan(game, settle(game));
    // Slow frames: a quarter of a second is over long before the twelfth, which it still waits for.
    for (let late = 1; late < LATE_FRAMES; late++) {
      draw(game, { frame: last + late, step: PLAN.steps, steps: 0 }, 100);
    }
    await Promise.resolve();
    expect(bench.outcome()).toBeUndefined();

    draw(game, { frame: last + LATE_FRAMES, step: PLAN.steps, steps: 0 }, 100);
    const outcome = await bench.run.done;

    expect(outcome?.result).toMatchObject({
      scene: 'eight',
      players: 8,
      drones: 32,
      // The level's, and one each of the others'.
      enemies: TEST_LEVEL_DEFINITION.enemies.length + 7,
    });
    // Their rules ran inside the game's views: counted as rules, in ms. Their shots and pieces too.
    const { samples } = outcome!.result;
    expect(samples.rules[0]).toBeCloseTo(1.5, 6);
    expect(samples.views[0]).toBeCloseTo(1.5, 6);
    expect(samples.shots[0]).toBe(3);
    expect(samples.pieces[0]).toBe(2);
    // Lit as a game of one is, as every run before: the others throw no light unless told.
    expect(bench.engine.guests[0].params.lights).toBe(false);
    expect(outcome!.result.guestLights).toBe(false);
  });

  it('has the other players throw light when told, and says so in its record', async () => {
    const bench = startOn({ scene: 'eight', guestLights: true });
    const game = await bench.game();

    const outcome = await played(bench, game);

    expect(bench.engine.guests[0].params.lights).toBe(true);
    expect(outcome?.result.guestLights).toBe(true);
  });

  it('times no view on its own unless told: reading the clock round each is work of its own', async () => {
    const bench = startOn();
    const game = await bench.game();

    const outcome = await played(bench, game);

    expect(game.params.timeViews).toBe(false);
    expect(outcome?.result.viewTimes).toBe(false);
    expect(outcome?.result.summary.overall.viewsBy).toBeNull();
  });

  it('has the game time each view when told, and says so in its record', async () => {
    const bench = startOn({ viewTimes: true });
    const game = await bench.game();

    const outcome = await played(bench, game);

    expect(game.params.timeViews).toBe(true);
    expect(outcome?.result.viewTimes).toBe(true);
  });

  it('records no light of the others in a scene of one, whatever was asked', async () => {
    const bench = startOn({ guestLights: true });
    const game = await bench.game();

    const outcome = await played(bench, game);

    expect(bench.engine.guests).toHaveLength(0);
    expect(outcome?.result.guestLights).toBe(false);
  });

  it('gives nothing once called off, and releases its game', async () => {
    const bench = startOn();
    const game = await bench.game();
    settle(game);
    draw(game, { frame: 100, step: 1 });

    bench.run.cancel();

    expect(await bench.run.done).toBeNull();
    expect(game.handle.dispose).toHaveBeenCalledTimes(1);
    // What its game still draws says nothing, and calling it off again does nothing.
    const told = bench.progress.length;
    draw(game, { frame: 101, step: 60 });
    bench.run.cancel();

    expect(bench.progress).toHaveLength(told);
    expect(game.handle.dispose).toHaveBeenCalledTimes(1);
  });

  it('makes no game when called off before the physics engine is in', async () => {
    const bench = startOn();

    bench.run.cancel();

    expect(await bench.run.done).toBeNull();
    await Promise.resolve();
    expect(bench.engine.games).toHaveLength(0);
  });

  it('fetches the renderer asked for, and gives the game what makes it: today’s unless told', async () => {
    const todays = fakeEngine();
    const asked = vi.spyOn(todays, 'loadDrawer');
    const plain = startOn({}, todays);
    expect((await plain.game()).params.drawer).toBeUndefined();
    expect(asked).toHaveBeenCalledExactlyOnceWith('classic', QUALITIES.medium);
    plain.run.cancel();

    const others = fakeEngine();
    const make: MakeDrawer = () => {
      throw new Error('no renderer is made here');
    };
    others.loadDrawer = vi.fn<BenchEngine['loadDrawer']>(async () => make);
    const picked = startOn({ renderer: 'webgl2' }, others);
    expect((await picked.game()).params.drawer).toBe(make);
    expect(others.loadDrawer).toHaveBeenCalledExactlyOnceWith('webgl2', QUALITIES.medium);
    picked.run.cancel();
  });

  it('draws the run with the tier it is given, at its render scale, and records both with its passes', async () => {
    const quality = qualityOf('high', 0.75);
    const engine = fakeEngine();
    const asked = vi.spyOn(engine, 'loadDrawer');
    const bench = startOn({ quality }, engine);
    const game = await bench.game();

    expect(game.params.quality).toBe(quality);
    expect(asked).toHaveBeenCalledExactlyOnceWith('classic', quality);

    const outcome = await played(bench, game);

    expect(outcome?.result.quality).toEqual({
      tier: 'high',
      renderScale: 0.75,
      pixelRatio: 0.75,
      pipeline: 'on',
      passes: ['world', 'copy', 'bloom', 'output'],
      // The tier's own shadows and lights, as today's renderer draws them.
      shadows: QUALITIES.high.sun,
      lights: QUALITIES.high.lights,
      probes: recordedProbes(QUALITIES.high),
      lighting: 'tier',
    });
  });

  it('records the low tier as it is: no pipeline, none asked for', async () => {
    const bench = startOn({ quality: QUALITIES.low });
    const game = await bench.game();

    const outcome = await played(bench, game);

    expect(outcome?.result.quality).toEqual({
      tier: 'low',
      renderScale: 1,
      pixelRatio: 1,
      pipeline: 'off',
      passes: null,
      // No shadows, and her beam's light alone.
      shadows: null,
      lights: QUALITIES.low.lights,
      // No grid of light probes.
      probes: null,
      lighting: 'tier',
    });
  });

  it('says a run on the new renderer went through no pipeline, the high tier asked for or not', async () => {
    const bench = startOn({ renderer: 'webgpu', quality: QUALITIES.high });
    const game = await bench.game();
    game.handle.drawnBy.mockReturnValue({ renderer: 'WebGPURenderer', backend: 'WebGL 2' });
    // As the new renderer's drawer answers, whatever its tier.
    game.handle.passes.mockReturnValue(null);
    game.handle.lighting.mockReturnValue(lightingOf(QUALITIES.high, true));

    const outcome = await played(bench, game);

    expect(outcome?.result.quality).toMatchObject({
      tier: 'high',
      pipeline: 'unsupported',
      passes: null,
      // Nor the tier's shadows and lights: those a game always had.
      shadows: SHADOWS_AS_EVER,
      lights: LIGHTS_AS_EVER,
      lighting: isLightingAsAsked(QUALITIES.high, lightingOf(QUALITIES.high, true))
        ? 'tier'
        : 'renderer',
    });
  });

  it('names what drew the run against what was asked for: WebGPU asked, WebGL 2 drawing', async () => {
    const bench = startOn({ renderer: 'webgpu' });
    const game = await bench.game();
    game.handle.drawnBy.mockReturnValue({ renderer: 'WebGPURenderer', backend: 'WebGL 2' });

    const outcome = await played(bench, game);

    // The GPU is named, and timed, as its WebGL 2 context says.
    expect(outcome?.result.renderer).toEqual({
      asked: 'webgpu',
      name: 'WebGPURenderer',
      three: expect.stringMatching(/^\d+/),
      backend: 'WebGL 2',
      gpu: 'Test GPU',
      gpuTimer: 'EXT_disjoint_timer_query_webgl2',
    });
  });

  it('names the GPU a run on WebGPU drew on as its adapter does, and what times it there', async () => {
    const requestAdapter = vi.fn<() => Promise<unknown>>(async () => ({
      info: { vendor: 'test', architecture: 'gpu-3', device: '', description: 'Test GPU 9000' },
      features: new Set(['timestamp-query']),
    }));
    browserGpu({ requestAdapter });
    const bench = startOn({ renderer: 'webgpu' });
    const game = await bench.game();
    game.handle.drawnBy.mockReturnValue({ renderer: 'WebGPURenderer', backend: 'WebGPU' });

    const outcome = await played(bench, game);

    expect(outcome?.result.renderer).toMatchObject({
      asked: 'webgpu',
      name: 'WebGPURenderer',
      backend: 'WebGPU',
      gpu: 'test gpu-3 Test GPU 9000',
      gpuTimer: 'timestamp-query',
    });
  });

  it('says a GPU on WebGPU is neither named nor timed where the browser gives no adapter', async () => {
    browserGpu({ requestAdapter: () => Promise.reject(new Error('no adapter')) });
    const bench = startOn({ renderer: 'webgpu' });
    const game = await bench.game();
    game.handle.drawnBy.mockReturnValue({ renderer: 'WebGPURenderer', backend: 'WebGPU' });

    const outcome = await played(bench, game);

    expect(outcome?.result.renderer).toMatchObject({ gpu: null, gpuTimer: null });
  });

  it('records what each frame made to draw with: before the plan, and by step after it began', async () => {
    // The browser's own, standing in: the run counts what is asked of it, whatever draws.
    const browsers = { linkProgram: () => undefined, compileShader: () => undefined };
    const own = { ...browsers };
    vi.stubGlobal('WebGL2RenderingContext', { prototype: browsers });
    const link = (times: number) => {
      for (let made = 0; made < times; made++) {
        browsers.compileShader();
        browsers.compileShader();
        browsers.linkProgram();
      }
    };
    const bench = startOn();
    const game = await bench.game();

    // As the level comes in, before the first step: 24 programs.
    link(24);
    const settled = settle(game);
    const frames: MeasuredFrame[] = [];
    let frame = settled;
    for (let step = 1; step <= PLAN.steps; step++) {
      // One in the warm-up, which is there for it; two by the frame of step 200, in the fight.
      link(step === 10 ? 1 : step === 200 ? 2 : 0);
      frames.push(draw(game, { frame: ++frame, step }));
    }
    for (let late = 1; late <= LATE_FRAMES + 1; late++) {
      draw(game, { frame: frame + late, step: PLAN.steps, steps: 0 }, 60);
    }
    const outcome = await bench.run.done;

    expect(outcome?.result.start.made).toEqual({ pipelines: 24, shaders: 48 });
    const { pipelines, shaders, step } = outcome!.result.samples;
    expect(pipelines.filter((made) => made > 0)).toEqual([1, 2]);
    expect(step.filter((_, index) => pipelines[index] > 0)).toEqual([10, 200]);
    expect(shaders[step.indexOf(200)]).toBe(4);
    expect(outcome?.result.summary.madeLate).toEqual({ pipelines: 2, shaders: 4, steps: [200] });
    // The run over, the browser's own functions are back.
    expect(browsers).toEqual(own);
  });

  it('fails with what the renderer said when it could not start, and releases its game', async () => {
    const bench = startOn({ renderer: 'webgpu' });
    const game = await bench.game();

    game.params.events?.onFailure?.(new Error('No adapter, and no WebGL 2 either'));

    await expect(bench.run.done).rejects.toThrow('No adapter, and no WebGL 2 either');
    expect(game.handle.dispose).toHaveBeenCalledTimes(1);
    expect(bench.container.querySelector('canvas')).toBeNull();
  });

  it('fails with a device lost in the middle of the plan, and records nothing of it', async () => {
    const bench = startOn({ renderer: 'webgpu' });
    const game = await bench.game();
    const from = settle(game);
    for (let step = 1; step <= 100; step++) {
      draw(game, { frame: from + step, step });
    }

    game.params.events?.onFailure?.(new Error('The WebGPU device was lost'));

    await expect(bench.run.done).rejects.toThrow('The WebGPU device was lost');
    expect(bench.outcome()).toBeUndefined();
    expect(game.handle.dispose).toHaveBeenCalledTimes(1);
    // A frame still on its way says nothing more.
    expect(() => draw(game, { frame: from + 101, step: 101 })).not.toThrow();
  });

  it('fails with what kept its game from being made', async () => {
    const engine = fakeEngine();
    engine.createGame = () => {
      throw new Error('This browser has no WebGL 2.');
    };
    const bench = startOn({}, engine);

    await expect(bench.run.done).rejects.toThrow('This browser has no WebGL 2.');
  });

  it('fails with what a frame threw, and releases its game', async () => {
    const bench = startOn();
    const game = await bench.game();
    const from = settle(game);
    game.handle.setEnemyMode.mockImplementation(() => {
      throw new Error('The game is gone.');
    });

    for (let step = 1; step <= 120; step++) {
      draw(game, { frame: from + step, step });
    }

    await expect(bench.run.done).rejects.toThrow('The game is gone.');
    expect(game.handle.dispose).toHaveBeenCalledTimes(1);
  });
});
