import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { getI18n } from '@/lib/i18n';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { QUALITY_STORAGE_KEY } from '@/modules/game/infra/quality.storage';
import type { Content } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_LEVEL_DEFINITION } from '@/modules/game/lib/fixtures';
import {
  LIGHTS_AS_EVER,
  QUALITIES,
  qualityOf,
  RENDER_SCALE,
  SHADOWS_AS_EVER,
} from '@/modules/game/lib/quality';
import type { FrameCounts, MeasuredFrame } from '@/modules/game/lib/stats';
import { BenchTab, type StartBench } from '@/modules/studio/components/BenchTab';
import { Workbench } from '@/modules/studio/components/Workbench';
import type { BenchOutcome, BenchProgress, BenchRunParams } from '@/modules/studio/engine/benchRun';
import { MAX_SEED, MIN_SEED } from '@/modules/studio/infra/arena.schema';
import {
  BENCH_STAGES,
  benchPlan,
  type BenchPlan,
  type BenchResult,
  benchSamples,
  benchSummary,
} from '@/modules/studio/lib/bench';

/** A second level beside the fixtures' own, to pick. */
const SECOND = { ...TEST_LEVEL_DEFINITION, id: 'second', name: 'Second level' };
const TWO_LEVELS: Content = { ...TEST_CONTENT, levels: [TEST_LEVEL_DEFINITION, SECOND] };

/** A run of twenty steps a stage. */
const PLAN: BenchPlan = {
  stages: BENCH_STAGES.map((stage, index) => ({
    stage,
    from: index * 20,
    to: index * 20 + 20,
    mode: 'patrolling',
  })),
  steps: 100,
  marks: [10, 30, 50, 70, 90],
};

const COUNTS: FrameCounts = {
  drawCalls: 84,
  shadowDraws: 41,
  triangles: 123_000,
  geometries: 40,
  textures: 24,
  programs: 33,
  pieces: 0,
  pieceTriangles: 0,
  particles: 12,
  shots: 2,
  lights: 1,
  copies: 9,
};

/** The frame that came late: in the firefight, 60 ms after the one before. */
const LATE = 50;

/** The frame that took long to make: in the heavy stage, 72 ms of work, though it came on time. */
const LONG = 70;

/** A frame a step, 60 a second but the late one, each costing the same but the long one. */
const FRAMES: MeasuredFrame[] = Array.from({ length: PLAN.steps }, (_, index) => {
  const frame = index + 1;

  return {
    at: frame / 60,
    interval: frame === LATE ? 0.06 : 1 / 60,
    work: frame === LONG ? 0.072 : 0.004,
    steps: 1,
    rules: 0.0002,
    views: 0.0021,
    submit: 0.0016,
    gpu: 0.0052,
    frame,
    step: frame,
    counts: COUNTS,
    gpuTimes: [{ frame, seconds: 0.0052 }],
  };
});

const RESULT: BenchResult = {
  version: 7,
  held: {
    maps: { count: 11, bytes: 212_500_000 },
    targets: { count: 1, bytes: 33_600_000 },
    meshes: { count: 40, bytes: 5_800_000 },
    bytes: 251_900_000,
    shared: true,
  },
  at: '2026-12-25T12:00:00.000Z',
  commit: null,
  scene: 'solo',
  players: 1,
  drones: 4,
  enemies: 5,
  guestLights: false,
  viewTimes: false,
  level: TEST_LEVEL_DEFINITION.id,
  character: 'test-player',
  seed: 7,
  plan: PLAN,
  renderer: {
    asked: 'classic',
    name: 'WebGLRenderer',
    three: '187',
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
    probes: null,
    lighting: 'tier',
  },
  page: { userAgent: 'test', width: 1920, height: 1080, isolated: false },
  start: {
    created: 0.1,
    firstFrame: 0.25,
    ready: 2.6,
    fetched: 7_700_000,
    made: { pipelines: 29, shaders: 58 },
    bake: null,
  },
  summary: benchSummary({ frames: FRAMES, saved: [] }, PLAN),
  samples: benchSamples({ frames: FRAMES }),
};

/** The same run on a browser that neither names its GPU nor times it. */
const UNTIMED_FRAMES = FRAMES.map((frame) => ({ ...frame, gpu: null, gpuTimes: [] }));
const UNTIMED: BenchResult = {
  ...RESULT,
  renderer: { ...RESULT.renderer, gpu: null, gpuTimer: null },
  page: { ...RESULT.page, isolated: true },
  summary: benchSummary({ frames: UNTIMED_FRAMES, saved: [] }, PLAN),
  samples: benchSamples({ frames: UNTIMED_FRAMES }),
};

/** What a run comes to: its result, and the frame saved in the firefight. */
const OUTCOME: BenchOutcome = {
  result: RESULT,
  images: [{ stage: 'firefight', step: 50, blob: new Blob(['png'], { type: 'image/png' }) }],
};

/** A run that goes on until it is told to end. */
interface HeldRun {
  start: Mock<StartBench>;
  cancel: Mock<() => void>;
  /** What the tab last asked for. */
  params(): BenchRunParams;
  /** The run says where it is. */
  tell(progress: Partial<BenchProgress>): void;
  finish(outcome: BenchOutcome | null): void;
  fail(error: Error): void;
}

function heldRun(): HeldRun {
  let finish: (outcome: BenchOutcome | null) => void = () => {};
  let fail: (error: Error) => void = () => {};
  const cancel = vi.fn<() => void>();
  const start = vi.fn<StartBench>(async () => ({
    done: new Promise<BenchOutcome | null>((resolve, reject) => {
      finish = resolve;
      fail = reject;
    }),
    cancel,
  }));
  const params = () => {
    const asked = start.mock.lastCall?.[0];
    if (!asked) {
      throw new Error('No run was started');
    }
    return asked;
  };

  return {
    start,
    cancel,
    params,
    tell: (progress) =>
      act(() =>
        params().onProgress?.({
          phase: 'running',
          loaded: 0,
          total: 0,
          step: 0,
          stage: 'warmup',
          ...progress,
        }),
      ),
    finish: (outcome) => finish(outcome),
    fail: (error) => fail(error),
  };
}

/** The tab's form, where its settings, its buttons and its status are. */
const form = () => within(screen.getByRole('form', { name: 'Benchmark settings' }));

/** Press Run, and wait for the run to have been asked for. */
async function runWith(user: ReturnType<typeof userEvent.setup>, held: HeldRun) {
  const asked = held.start.mock.calls.length;
  await user.click(form().getByRole('button', { name: 'Run the benchmark' }));
  await vi.waitFor(() => expect(held.start).toHaveBeenCalledTimes(asked + 1));
}

/** Pick `option` in the select called `name`. */
async function pick(user: ReturnType<typeof userEvent.setup>, name: string, option: string) {
  await user.click(form().getByRole('combobox', { name }));
  await user.click(await screen.findByRole('option', { name: option }));
}

/** The result's part of the tab, once a run has ended. */
async function findReport(): Promise<HTMLElement> {
  return screen.findByRole('region', { name: 'Result' });
}

/** What the report says beside `label`. */
function fact(report: HTMLElement, label: string): string | null {
  return within(report).getByText(label).nextElementSibling?.textContent ?? null;
}

/** The report's table of every stage. */
const STAGES = 'Stage by stage, times in milliseconds';

/** The numbers of the row headed `head` in the report's table called `table`, cell by cell. */
function rowOf(report: HTMLElement, table: string, head: string): (string | null)[] {
  const section = within(report).getByRole('region', { name: table });
  const header = within(section).getByRole('rowheader', { name: head });
  const cells = header.closest('tr')?.querySelectorAll('td') ?? [];

  return [...cells].map((cell) => cell.textContent);
}

/** The numbers of `stage`'s row of the table of stages, cell by cell. */
function row(report: HTMLElement, stage: string): (string | null)[] {
  return rowOf(report, STAGES, stage);
}

/** The addresses jsdom's stand-in for object urls gave, in order, and those let go of. */
let made: Blob[] = [];
let revoke: Mock<(url: string) => void>;

describe('the Benchmark tab', () => {
  beforeEach(() => {
    made = [];
    revoke = vi.fn<(url: string) => void>();
    // jsdom makes no object urls: each file or picture gets one of these.
    URL.createObjectURL = (blob: Blob) => `blob:bench-${made.push(blob)}`;
    URL.revokeObjectURL = revoke;
  });

  it('plays a minute of one player on the content’s first level, in a canvas of 1920 × 1080', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TWO_LEVELS} start={held.start} />);

    expect(form().getByRole('combobox', { name: 'Players' })).toHaveTextContent(
      'One player, four drones',
    );
    expect(form().getByRole('combobox', { name: 'Level' })).toHaveTextContent(
      TEST_LEVEL_DEFINITION.name,
    );
    expect(form().getByRole('combobox', { name: 'Canvas' })).toHaveTextContent('1920 × 1080');
    expect(form().getByRole('combobox', { name: 'Length' })).toHaveTextContent(
      'Full: a minute of the game',
    );
    expect(form().getByLabelText('Seed')).toHaveValue('7');
    // With no game in it the game's box is shut.
    const figure = screen.getByRole('figure', { name: 'The benchmark’s game' });
    expect(figure).toHaveStyle({ width: '640px', height: '0px' });

    await runWith(user, held);

    const { container: game, content, ...asked } = held.params();
    // Each by identity: matching an element part by part walks the whole page.
    expect(game.parentElement).toBe(figure);
    expect(content).toBe(TWO_LEVELS);
    expect(asked).toMatchObject({
      scene: 'solo',
      level: TEST_LEVEL_DEFINITION.id,
      seed: 7,
      plan: benchPlan(1),
    });
    // The game's box is the canvas's size (jsdom's display has a pixel a CSS pixel), shown smaller.
    expect(game).toHaveStyle({
      width: '1920px',
      height: '1080px',
      transform: 'scale(0.3333333333333333)',
    });
    expect(figure).toHaveStyle({ width: '640px', height: '360px' });
  });

  it('opens on the game’s own level where the content has it, as a tab of the workbench', async () => {
    render(<Workbench initialTab="bench" />);

    expect(screen.getByRole('tab', { name: 'Benchmark' })).toHaveAttribute('aria-selected', 'true');
    expect(form().getByRole('combobox', { name: 'Level' })).toHaveTextContent(
      CONTENT.levels.find(({ id }) => id === GAME_LEVEL)?.name ?? 'no such level',
    );
  });

  it('plays what the settings say', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TWO_LEVELS} start={held.start} />);

    await pick(user, 'Players', 'Eight players, thirty-two drones');
    await pick(user, 'Level', SECOND.name);
    await pick(user, 'Canvas', '2560 × 1440');
    await pick(user, 'Length', 'Short: a quarter of it');
    const seed = form().getByLabelText('Seed');
    await user.clear(seed);
    await user.type(seed, '12');
    await runWith(user, held);

    expect(held.params()).toMatchObject({
      scene: 'eight',
      level: SECOND.id,
      seed: 12,
      plan: benchPlan(0.25),
    });
    expect(held.params().container).toHaveStyle({ width: '2560px', height: '1440px' });
  });

  it('draws with today’s renderer unless another is picked', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    expect(form().getByRole('combobox', { name: 'Renderer' })).toHaveTextContent(
      'WebGLRenderer (what players get)',
    );
    await runWith(user, held);

    expect(held.params().renderer).toBe('classic');
  });

  it.each([
    ['WebGPURenderer on WebGPU', 'webgpu', /the readout names what is drawing/],
    ['WebGPURenderer on WebGL 2', 'webgl2', /drawing through its WebGL 2 backend/],
  ] as const)(
    'runs on %s when it is picked, and says what it is',
    async (label, renderer, hint) => {
      const user = userEvent.setup();
      const held = heldRun();
      render(<BenchTab content={TEST_CONTENT} start={held.start} />);

      await pick(user, 'Renderer', label);

      expect(form().getByText(hint)).toBeInTheDocument();
      await runWith(user, held);
      expect(held.params().renderer).toBe(renderer);
    },
  );

  it('draws a run with the medium tier at its own scale, whatever tier this browser keeps', async () => {
    localStorage.setItem(QUALITY_STORAGE_KEY, 'low');
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    expect(form().getByRole('combobox', { name: 'Quality tier' })).toHaveTextContent('Medium');
    expect(form().getByLabelText('Render scale')).toHaveValue('');
    await runWith(user, held);

    // A run is the same run for anyone: the tier as it ships, the very object.
    expect(held.params().quality).toBe(QUALITIES.medium);
    localStorage.clear();
  });

  it.each([
    ['Low', 'low', /what a phone is given/],
    ['High', 'high', /the new renderer has no pipeline/],
  ] as const)(
    'runs on the %s tier when it is picked, and says what it draws',
    async (label, tier, hint) => {
      const user = userEvent.setup();
      const held = heldRun();
      render(<BenchTab content={TEST_CONTENT} start={held.start} />);

      await pick(user, 'Quality tier', label);

      expect(form().getByText(hint)).toBeInTheDocument();
      await runWith(user, held);
      expect(held.params().quality).toBe(QUALITIES[tier]);
    },
  );

  it('runs at the render scale typed, on the tier picked', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await pick(user, 'Quality tier', 'High');
    await user.type(form().getByLabelText('Render scale'), '0.75');
    await runWith(user, held);

    expect(held.params().quality).toEqual(qualityOf('high', 0.75));
  });

  it('runs nothing at a render scale no admin may set, and says what one is', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);
    const scale = form().getByLabelText('Render scale');

    for (const typed of ['0.2', 'half', '3']) {
      await user.clear(scale);
      await user.type(scale, typed);
      await user.click(form().getByRole('button', { name: 'Run the benchmark' }));

      expect(
        await form().findByText(
          `A number from ${RENDER_SCALE.min} to ${RENDER_SCALE.max}, or nothing.`,
        ),
      ).toBeInTheDocument();
      expect(scale).toBeInvalid();
    }
    expect(held.start).not.toHaveBeenCalled();
  });

  it('keeps the tier and the render scale as they are while a run goes on', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);

    expect(form().getByRole('combobox', { name: 'Quality tier' })).toBeDisabled();
    expect(form().getByLabelText('Render scale')).toBeDisabled();
  });

  it('names the tier a run was drawn with, its scale, the pixels it gave and its passes', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.finish(OUTCOME);
    const report = await findReport();

    expect(fact(report, 'Quality')).toBe('Medium · × 1 (1 device pixels a CSS pixel)');
    expect(fact(report, 'Passes')).toBe('None');
  });

  it('says what the run held on the graphics card: all of it, its maps, what it drew into and its meshes', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.finish(OUTCOME);
    const report = await findReport();

    expect(
      within(report).getByText('251.9 MB: maps 212.5 MB, drawn into 33.6 MB, meshes 5.8 MB'),
    ).toBeInTheDocument();
    // The line beside the sum says a file's maps were held once.
    expect(fact(report, 'On the graphics card')).toBe(
      "251.9 MB: maps 212.5 MB, drawn into 33.6 MB, meshes 5.8 MBA file's maps held once, however many are drawn with it.",
    );
  });

  it('says so of a run whose renderer held a file’s maps once for each copy', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.finish({ ...OUTCOME, result: { ...RESULT, held: { ...RESULT.held, shared: false } } });
    const report = await findReport();

    expect(
      within(report).getByText(
        "A file's maps held once for each copy: this renderer does not share them.",
      ),
    ).toBeInTheDocument();
    expect(within(report).queryByText(/however many are drawn with it/)).not.toBeInTheDocument();
  });

  it('has the other players throw no light unless told, so a run stays what it was', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);
    const lights = form().getByRole('switch', { name: 'The other players’ lights' });

    expect(lights).not.toBeChecked();
    await runWith(user, held);
    expect(held.start.mock.calls[0][0].guestLights).toBe(false);
    // Kept as it is while the run goes on.
    expect(lights).toHaveAttribute('aria-disabled', 'true');
    held.finish(null);
    await vi.waitFor(() => expect(lights).not.toHaveAttribute('aria-disabled', 'true'));

    await user.click(lights);
    expect(lights).toBeChecked();
    await runWith(user, held);
    expect(held.start.mock.calls[1][0].guestLights).toBe(true);
  });

  it('times no view on its own unless told, and passes it on when it is', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);
    const timed = form().getByRole('switch', { name: 'Time each view' });

    expect(timed).not.toBeChecked();
    await runWith(user, held);
    expect(held.start.mock.calls[0][0].viewTimes).toBe(false);
    expect(timed).toHaveAttribute('aria-disabled', 'true');
    held.finish(null);
    await vi.waitFor(() => expect(timed).not.toHaveAttribute('aria-disabled', 'true'));

    await user.click(timed);
    await runWith(user, held);
    expect(held.start.mock.calls[1][0].viewTimes).toBe(true);
  });

  it('shows the frame’s work part by part, each at its median and p95, and what was drawn as copies', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.finish(OUTCOME);
    const report = await findReport();
    const work = 'The frame’s work part by part, times in milliseconds';

    expect(
      within(within(report).getByRole('region', { name: work }))
        .getAllByRole('columnheader')
        .map((head) => head.textContent),
    ).toEqual([
      'Stage',
      'Rules (median · p95)',
      'Views (median · p95)',
      'Draw (median · p95)',
      'Copies drawn (average · most)',
    ]);
    expect(rowOf(report, work, 'Firefight')).toEqual([
      '0.20 · 0.20',
      '2.10 · 2.10',
      '1.60 · 1.60',
      '9 · 9',
    ]);
    expect(rowOf(report, work, 'All but the warm-up')).toHaveLength(4);
    // A run that timed no view on its own has no table of them.
    expect(
      within(report).queryByRole('region', {
        name: 'The views’ time by what is drawn, in microseconds',
      }),
    ).not.toBeInTheDocument();
  });

  it('shows the views’ time by what is drawn where the run timed each, the costliest first', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);
    // The enemies cost the most; the shots are drawn in the firefight alone (steps 41 to 60).
    const frames = FRAMES.map((frame) => ({
      ...frame,
      viewTimes: {
        drones: 0.000047,
        enemies: 0.0005,
        ...(frame.step > 40 && frame.step <= 60 ? { shots: 0.000015 } : {}),
      },
    }));
    const timed: BenchResult = {
      ...RESULT,
      viewTimes: true,
      summary: benchSummary({ frames, saved: [] }, PLAN),
    };

    await runWith(user, held);
    held.finish({ ...OUTCOME, result: timed });
    const report = await findReport();
    const table = 'The views’ time by what is drawn, in microseconds';
    const section = within(report).getByRole('region', { name: table });

    expect(
      within(section)
        .getAllByRole('columnheader')
        .map((head) => head.textContent),
    ).toEqual([
      'View',
      'Warm-up',
      'Patrol',
      'Firefight',
      'Heavy weapons',
      'Aftermath',
      'All but the warm-up',
    ]);
    expect(
      within(section)
        .getAllByRole('rowheader')
        .map((head) => head.textContent),
    ).toEqual(['enemies', 'drones', 'shots']);
    expect(rowOf(report, table, 'drones')).toEqual(Array.from({ length: 6 }, () => '47 · 47'));
    // No shot outside the firefight: nothing, and over the run under one frame in twenty.
    expect(rowOf(report, table, 'shots')).toEqual(['0', '0', '15 · 15', '0', '0', '0 · 15']);
  });

  it('names the shadows and the lights a run was drawn with, and whose shots threw light', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.finish(OUTCOME);
    const report = await findReport();

    expect(fact(report, 'Sun’s shadows')).toBe('One map, 2048 px a side, over the level’s square');
    expect(fact(report, 'Lights thrown at once')).toBe(
      '4: up to 1 for beams, 1 for rockets’ flames, 2 for blastsHers alone throw light',
    );
  });

  it('names a map fitted to the level, a larger pool, and the other players’ lights', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);
    const lit: BenchResult = {
      ...RESULT,
      scene: 'eight',
      players: 8,
      guestLights: true,
      quality: {
        ...RESULT.quality,
        shadows: { mapSize: 4096, fitted: true },
        lights: { size: 16, beams: 2, flames: 6, blasts: 8 },
      },
    };

    await runWith(user, held);
    held.finish({ ...OUTCOME, result: lit });
    const report = await findReport();

    expect(fact(report, 'Sun’s shadows')).toBe('One map, 4096 px a side, fitted to the level');
    expect(fact(report, 'Lights thrown at once')).toBe(
      '16: up to 2 for beams, 6 for rockets’ flames, 8 for blastsEvery player’s shots throw light',
    );
  });

  it('says no shadows were drawn on a tier that has none', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);
    const low: BenchResult = {
      ...RESULT,
      quality: { ...RESULT.quality, tier: 'low', shadows: null, lights: QUALITIES.low.lights },
    };

    await runWith(user, held);
    held.finish({ ...OUTCOME, result: low });
    const report = await findReport();

    expect(fact(report, 'Sun’s shadows')).toBe('None');
  });

  it('names the passes of a run on the high tier, in the order a frame went through them', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);
    const high: BenchResult = {
      ...RESULT,
      quality: {
        ...RESULT.quality,
        tier: 'high',
        renderScale: 0.75,
        pixelRatio: 1.5,
        pipeline: 'on',
        passes: ['world', 'copy', 'bloom', 'output'],
      },
    };

    await runWith(user, held);
    held.finish({ ...OUTCOME, result: high });
    const report = await findReport();

    expect(fact(report, 'Quality')).toBe('High · × 0.75 (1.5 device pixels a CSS pixel)');
    expect(fact(report, 'Passes')).toBe('world · copy · bloom · output');
  });

  it('says so where the high tier was asked for and what drew the run has no pipeline', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);
    const unsupported: BenchResult = {
      ...RESULT,
      renderer: { ...RESULT.renderer, asked: 'webgl2', name: 'WebGPURenderer' },
      quality: {
        ...RESULT.quality,
        tier: 'high',
        renderScale: 1,
        pixelRatio: 1,
        pipeline: 'unsupported',
        passes: null,
        lighting: 'renderer',
      },
    };

    await runWith(user, held);
    held.finish({ ...OUTCOME, result: unsupported });
    const report = await findReport();

    expect(fact(report, 'Quality')).toBe('High · × 1 (1 device pixels a CSS pixel)');
    expect(fact(report, 'Passes')).toBe('None: no pipeline on this renderer');
    // Nor the tier's shadows and lights.
    expect(fact(report, 'Sun’s shadows')).toBe(
      'One map, 2048 px a side, over the level’s squareThose a game always had: this renderer draws no other',
    );
  });

  it('keeps the renderer picked as it is while a run goes on', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);

    expect(form().getByRole('combobox', { name: 'Renderer' })).toBeDisabled();
  });

  it('runs nothing on a seed that is not a whole number in the arena’s range', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    const seed = form().getByLabelText('Seed');
    await user.clear(seed);
    await user.type(seed, String(MAX_SEED + 1));
    await user.click(form().getByRole('button', { name: 'Run the benchmark' }));

    expect(
      await form().findByText(`A seed is a whole number from ${MIN_SEED} to ${MAX_SEED}.`),
    ).toBeInTheDocument();
    expect(held.start).not.toHaveBeenCalled();
  });

  it('says where the run is, and keeps its settings as they are meanwhile', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);
    const status = form().getByRole('status');

    expect(status).toHaveTextContent('');
    expect(form().queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();

    await runWith(user, held);

    expect(status).toHaveTextContent('Starting…');
    expect(form().getByRole('button', { name: 'Run the benchmark' })).toBeDisabled();
    expect(form().getByRole('button', { name: 'Stop' })).toBeEnabled();
    expect(form().getByRole('combobox', { name: 'Players' })).toBeDisabled();
    expect(form().getByLabelText('Seed')).toBeDisabled();

    held.tell({ phase: 'loading', loaded: 3, total: 10 });
    expect(status).toHaveTextContent('Fetching the game’s files…');

    held.tell({ phase: 'settling', loaded: 10, total: 10 });
    expect(status).toHaveTextContent('Everything is in: waiting until it is all drawn…');

    held.tell({ phase: 'running', step: 420, stage: 'patrol' });
    expect(status).toHaveTextContent('Patrol: step 420 of 3600');

    held.tell({ phase: 'running', step: 2400, stage: 'heavy' });
    expect(status).toHaveTextContent('Heavy weapons: step 2400 of 3600');

    held.tell({ phase: 'ending', step: 3600, stage: 'aftermath' });
    expect(status).toHaveTextContent('Played: waiting for the GPU’s last answers…');
  });

  it('shows the result: what was run, the budget, each stage, the file and the frames saved', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.finish(OUTCOME);
    const report = await findReport();
    const { fingerprint } = RESULT.summary;

    expect(form().getByRole('status')).toHaveTextContent('');
    expect(form().getByRole('button', { name: 'Run the benchmark' })).toBeEnabled();
    expect(form().queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();
    // Its game is gone: the box it was in is shut again.
    expect(screen.getByRole('figure', { name: 'The benchmark’s game' })).toHaveStyle({
      height: '0px',
    });

    expect(fact(report, 'Fingerprint')).toContain(fingerprint);
    expect(fact(report, 'Players · drones · enemies')).toBe('1 · 4 · 5');
    expect(fact(report, 'Frames · steps')).toBe('100 · 100');
    expect(fact(report, 'Canvas')).toBe('1920 × 1080');
    // 79 frames a sixtieth of a second apart and one of 60 ms, after the warm-up.
    expect(fact(report, 'Frames a second, on average')).toBe('58.1');
    expect(fact(report, 'GPU')).toBe('Test GPU');
    expect(fact(report, 'GPU timer')).toBe('EXT_disjoint_timer_query_webgl2');
    expect(fact(report, 'Clock')).toBe(
      'Coarse: the page is not cross-origin isolated (100 µs in Chrome)',
    );
    expect(fact(report, 'Start')).toBe(
      'Game made in 0.10 s, first frame at 0.25 s, ready at 2.60 s; 7.7 MB fetched',
    );

    // The budget: only the longest frame is over its line, the one that took 72 ms to make.
    const budget = within(report).getByRole('region', { name: 'Budget' });
    const lines = within(budget)
      .getAllByRole('listitem')
      .map((line) => [...line.children].map((part) => part.textContent));
    expect(lines).toEqual([
      ['Frame to frame (p95)', '16.67 ms of 16.67 ms', 'Met'],
      ['CPU: rules, views and draw (p95)', '3.90 ms of 8.00 ms', 'Met'],
      ['GPU (p95)', '5.20 ms of 10.00 ms', 'Met'],
      ['Longest frame after the warm-up', '72.00 ms of 50.00 ms', 'Over'],
    ]);

    // Each stage: its frames, frame to frame, the CPU, its three parts, the GPU, the late frames,
    // the draw calls and the triangles.
    expect(
      within(within(report).getByRole('region', { name: STAGES })).getByRole('table'),
    ).toBeInTheDocument();
    expect(row(report, 'Patrol')).toEqual([
      '20',
      '16.67 · 16.67 · 16.67',
      '3.90 · 3.90',
      '0.20 · 2.10 · 1.60',
      '5.20 · 5.20',
      '0 · 0',
      '84 · 84',
      // Of those draws, the ones into the sun's shadow map.
      '41 · 41',
      '123k · 123k',
    ]);
    // The third time is the stage's longest frame: the wait for it, or its own work.
    expect(row(report, 'Firefight').slice(0, 2)).toEqual(['20', '16.67 · 16.67 · 60.00']);
    expect(row(report, 'Firefight')[5]).toBe('1 · 1');
    expect(row(report, 'Warm-up')[0]).toBe('20');
    expect(row(report, 'Heavy weapons').slice(0, 2)).toEqual(['20', '16.67 · 16.67 · 72.00']);
    expect(row(report, 'Heavy weapons')[5]).toBe('0 · 0');
    expect(row(report, 'Aftermath')[0]).toBe('20');
    expect(row(report, 'All but the warm-up').slice(0, 2)).toEqual(['80', '16.67 · 16.67 · 72.00']);

    // The file is the result itself, named for what was run and what it drew.
    const file = within(report).getByRole('link', { name: 'Download the result (JSON)' });
    expect(file).toHaveAttribute('href', 'blob:bench-1');
    expect(file).toHaveAttribute('download', `bench-solo-1920x1080-seed7-${fingerprint}.json`);
    expect(made[0].type).toBe('application/json');
    expect(JSON.parse(await made[0].text())).toEqual(JSON.parse(JSON.stringify(RESULT)));

    const saved = within(report).getByRole('region', { name: 'Frames saved' });
    const image = within(saved).getByRole('img', { name: 'Firefight, step 50' });
    expect(image).toHaveAttribute('src', 'blob:bench-2');
    expect(made[1]).toBe(OUTCOME.images[0].blob);
    expect(image.closest('a')).toHaveAttribute('download', 'bench-firefight-50.png');
  });

  it('names what drew the run, and what it made to draw with before the plan began', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.finish(OUTCOME);
    const report = await findReport();

    expect(fact(report, 'Drawn by')).toBe('WebGLRenderer on WebGL 2');
    expect(fact(report, 'Programs or pipelines made')).toBe(
      '29 before the first step, 0 after the warm-up',
    );
  });

  it('says so where the run was drawn by another than was picked, and which steps made anything', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);
    // WebGPU asked for in a browser without it; the frames of steps 5 (the warm-up), 50 and 70
    // each made something to draw with.
    const made = FRAMES.map(({ step }) => ({
      pipelines: step === 5 ? 4 : step === 50 ? 2 : step === 70 ? 1 : 0,
      shaders: step === 50 ? 3 : 0,
    }));
    const fellBack: BenchResult = {
      ...RESULT,
      renderer: { ...RESULT.renderer, asked: 'webgpu', name: 'WebGPURenderer', backend: 'WebGL 2' },
      start: { ...RESULT.start, made: { pipelines: 48, shaders: 72 } },
      summary: benchSummary({ frames: FRAMES, saved: [], made }, PLAN),
      samples: benchSamples({ frames: FRAMES, made }),
    };

    await runWith(user, held);
    held.finish({ result: fellBack, images: [] });
    const report = await findReport();

    expect(fact(report, 'Drawn by')).toBe('WebGPURenderer on WebGL 2: not what was picked');
    // The warm-up's are not counted: it is there to make them.
    expect(fact(report, 'Programs or pipelines made')).toBe(
      '48 before the first step, 3 after the warm-upOn steps 50, 70',
    );
  });

  it('says so where the browser neither names its GPU nor times it', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.finish({ result: UNTIMED, images: [] });
    const report = await findReport();

    expect(fact(report, 'GPU')).toBe('Not named by this browser');
    expect(fact(report, 'GPU timer')).toBe('None on this browser: the GPU’s time is not measured');
    expect(fact(report, 'Clock')).toBe('Fine: the page is cross-origin isolated (5 µs in Chrome)');
    // The line is neither met nor over: nothing was measured.
    const budget = within(report).getByRole('region', { name: 'Budget' });
    const [, , gpu] = within(budget).getAllByRole('listitem');
    expect([...gpu.children].map((part) => part.textContent)).toEqual([
      'GPU (p95)',
      'Not measured (limit 10.00 ms)',
    ]);
    expect(row(report, 'Patrol')[4]).toBe('Not timed here');
    expect(within(report).queryByRole('region', { name: 'Frames saved' })).not.toBeInTheDocument();
  });

  it('stops a run, and shows nothing of it', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    await user.click(form().getByRole('button', { name: 'Stop' }));

    expect(held.cancel).toHaveBeenCalledTimes(1);
    expect(form().getByRole('status')).toHaveTextContent('Stopped.');
    expect(form().getByRole('button', { name: 'Run the benchmark' })).toBeEnabled();

    // What a stopped run still says goes nowhere: it ends with nothing, or even with a result.
    held.tell({ phase: 'running', step: 60, stage: 'warmup' });
    await act(async () => held.finish(OUTCOME));

    expect(form().getByRole('status')).toHaveTextContent('Stopped.');
    expect(screen.queryByRole('region', { name: 'Result' })).not.toBeInTheDocument();
    expect(made).toHaveLength(0);
  });

  it('says a run that ended with nothing was stopped', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.finish(null);

    expect(await form().findByText('Stopped.')).toBeInTheDocument();
    expect(form().getByRole('button', { name: 'Run the benchmark' })).toBeEnabled();
  });

  it('calls off a run stopped before its runner was in', async () => {
    const user = userEvent.setup();
    const cancel = vi.fn<() => void>();
    let arrive: (run: Awaited<ReturnType<StartBench>>) => void = () => {};
    const start = vi.fn<StartBench>(() => new Promise((resolve) => (arrive = resolve)));
    render(<BenchTab content={TEST_CONTENT} start={start} />);

    await user.click(form().getByRole('button', { name: 'Run the benchmark' }));
    await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
    await user.click(form().getByRole('button', { name: 'Stop' }));
    expect(cancel).not.toHaveBeenCalled();

    await act(async () => arrive({ done: new Promise(() => {}), cancel }));

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(form().getByRole('status')).toHaveTextContent('Stopped.');
  });

  it('calls a run off when the tab goes', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    const { unmount } = render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    unmount();

    expect(held.cancel).toHaveBeenCalledTimes(1);
  });

  it('says why a run failed, and can be run again', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.fail(new Error('This browser has no WebGL 2.'));

    expect(
      await form().findByText('The benchmark failed: This browser has no WebGL 2.'),
    ).toBeInTheDocument();
    expect(form().queryByRole('button', { name: 'Stop' })).not.toBeInTheDocument();

    await runWith(user, held);

    expect(form().getByRole('status')).toHaveTextContent('Starting…');
  });

  it('says why a run could not start', async () => {
    const user = userEvent.setup();
    const start = vi.fn<StartBench>(async () => {
      throw new Error('The runner did not load.');
    });
    render(<BenchTab content={TEST_CONTENT} start={start} />);

    await user.click(form().getByRole('button', { name: 'Run the benchmark' }));

    expect(
      await form().findByText('The benchmark failed: The runner did not load.'),
    ).toBeInTheDocument();
    expect(form().getByRole('button', { name: 'Run the benchmark' })).toBeEnabled();
  });

  it('lets go of a result’s file and pictures when the next run begins, or the tab goes', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    const { unmount } = render(<BenchTab content={TEST_CONTENT} start={held.start} />);

    await runWith(user, held);
    held.finish(OUTCOME);
    await findReport();
    expect(revoke).not.toHaveBeenCalled();

    await runWith(user, held);

    expect(screen.queryByRole('region', { name: 'Result' })).not.toBeInTheDocument();
    expect(revoke.mock.calls).toEqual([['blob:bench-1'], ['blob:bench-2']]);

    held.finish(OUTCOME);
    await findReport();
    unmount();

    expect(revoke.mock.calls.slice(2)).toEqual([['blob:bench-3'], ['blob:bench-4']]);
  });

  it('speaks the admin’s language', async () => {
    const user = userEvent.setup();
    const held = heldRun();
    render(
      <I18nextProvider i18n={getI18n('ru')}>
        <BenchTab content={TEST_CONTENT} start={held.start} />
      </I18nextProvider>,
    );
    const settings = within(screen.getByRole('form', { name: 'Настройки замера' }));

    await user.click(settings.getByRole('button', { name: 'Запустить замер' }));
    await vi.waitFor(() => expect(held.start).toHaveBeenCalledTimes(1));
    held.tell({ phase: 'running', step: 420, stage: 'patrol' });

    expect(settings.getByRole('status')).toHaveTextContent('Патруль: шаг 420 из 3600');

    held.finish(OUTCOME);
    const report = await screen.findByRole('region', { name: 'Результат' });

    // The stage is named by both tables: the one of stages, and the one of the frame's work.
    expect(within(report).getAllByRole('rowheader', { name: 'Тяжёлое оружие' })).toHaveLength(2);
    expect(within(report).getByText('72.00 мс из 50.00 мс')).toBeInTheDocument();
    expect(within(report).getByText('Превышено')).toBeInTheDocument();
  });
});
