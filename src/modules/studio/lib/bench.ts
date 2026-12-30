import { STEP } from '@/modules/game/lib/clock';
import type { Content, Loadout } from '@/modules/game/lib/content';
import type { EnemyMode } from '@/modules/game/lib/enemies';
import { WEAPON_KEYS } from '@/modules/game/lib/inventory';
import type { LightBudget } from '@/modules/game/lib/lightPool';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import type { ProbeCounts, ProbeGrid, ProbesDrawn } from '@/modules/game/lib/probes';
import {
  isLightingAsAsked,
  type Lighting,
  type Quality,
  type QualityTier,
  type SunShadows,
} from '@/modules/game/lib/quality';
import type { DrawnBy, RendererChoice } from '@/modules/game/lib/renderer';
import type { FrameCounts, MeasuredFrame } from '@/modules/game/lib/stats';
import type { Held } from '@/modules/game/lib/videoMemory';
import { droneWeaponOf } from '@/modules/game/lib/weaponRegistry';

/**
 * The combat benchmark (phase 0 of the rendering plan), as far as it is pure: what a run is made
 * of (its stages, step by step), who plays it, and what its frames come to (each stage summed up,
 * the budget, a fingerprint of what was drawn). The workbench's Benchmark tab runs it
 * (`engine/benchRun.ts`) on the real game, played by a script (`lib/benchBot.ts`).
 *
 * A run is a timedemo: every frame covers one step of the rules (`CreateGameParams.frameTime`),
 * whatever the display took, so the same seed draws the same frames on every run and on every
 * machine, and two runs are compared frame for frame. On a 60 Hz display it lasts its seconds; on
 * a faster one the same frames go by sooner.
 */

/** The stages of a run, in order. */
export const BENCH_STAGES = ['warmup', 'patrol', 'firefight', 'heavy', 'aftermath'] as const;

/**
 * - `warmup`: she stands and looks all the way round, so everything is drawn once. Not in the
 *   summary: its shaders compile and its textures go up.
 * - `patrol`: she walks the level, then runs; the enemies only patrol.
 * - `firefight`: the enemies fight; she fires her gun at them, half of it through its scope.
 * - `heavy`: her rockets, a salvo of grenades and her laser, one after the other.
 * - `aftermath`: nobody is told to fire; the smoke clears, the pieces cool, she runs on.
 */
export type BenchStage = (typeof BENCH_STAGES)[number];

/** Seconds of game time each stage lasts in a full run: a minute in all. */
export const BENCH_SECONDS: Readonly<Record<BenchStage, number>> = {
  warmup: 5,
  patrol: 10,
  firefight: 20,
  heavy: 15,
  aftermath: 10,
};

/** How much the enemies do in each stage. */
const STAGE_MODES: Readonly<Record<BenchStage, EnemyMode>> = {
  warmup: 'patrolling',
  patrol: 'patrolling',
  firefight: 'fighting',
  heavy: 'fighting',
  aftermath: 'patrolling',
};

/** A stage of a run, in steps of the rules. */
export interface StagePlan {
  stage: BenchStage;
  /** Its first step, counted from 0, and the first step after it. */
  from: number;
  to: number;
  /** How much the enemies do in it (`Game.setEnemyMode`). */
  mode: EnemyMode;
}

/** A run, step by step. */
export interface BenchPlan {
  stages: readonly StagePlan[];
  /** Steps in all. */
  steps: number;
  /** The steps the canvas is saved after: the middle of each stage. */
  marks: readonly number[];
}

/**
 * A run of the five stages, each `scale` of its full length (1: a minute; a quarter: a quick run
 * to try a change with), a second at the least.
 */
export function benchPlan(scale = 1): BenchPlan {
  let from = 0;
  const stages = BENCH_STAGES.map((stage): StagePlan => {
    const steps = Math.max(1, Math.round(BENCH_SECONDS[stage] * scale)) / STEP;
    const planned = { stage, from, to: from + Math.round(steps), mode: STAGE_MODES[stage] };
    from = planned.to;

    return planned;
  });

  return {
    stages,
    steps: from,
    marks: stages.map((stage) => Math.floor((stage.from + stage.to) / 2)),
  };
}

/** The stage step `step` is in (counted from 0): the first before the run, the last after it. */
export function stageAt({ stages }: Pick<BenchPlan, 'stages'>, step: number): StagePlan {
  return stages.find((stage) => step < stage.to) ?? stages[stages.length - 1];
}

/** What a run is played with. */
export const BENCH_SCENES = ['solo', 'eight'] as const;

/**
 * - `solo`: one player, her four drones, the level's enemies: the game as it is played.
 * - `eight`: the same, and seven more players with four drones each, drawn by the game's own
 *   views: what eight players would cost to draw. Nothing of the network.
 */
export type BenchScene = (typeof BENCH_SCENES)[number];

/** How many players a scene draws, and how many drones fly with each. */
export const BENCH_PLAYERS: Readonly<Record<BenchScene, number>> = { solo: 1, eight: 8 };
export const BENCH_DRONES = 4;

/**
 * The drones that fly with a player in the benchmark, types by id: every type there is once, in
 * the content's order, then the first type that carries a weapon again until `slots` are filled
 * (the first type of all, should none carry one). With what ships: a Sentinel, a Medic, an
 * Interceptor and a second Sentinel.
 */
export function benchSquad(
  content: Pick<Content, 'drones' | 'weapons'>,
  slots: number = BENCH_DRONES,
): string[] {
  const types = content.drones.map(({ id }) => id);
  const armed = content.drones.find(
    (definition) => droneWeaponOf(definition, content.weapons) !== null,
  );
  const filler = armed?.id ?? types[0];

  return Array.from({ length: slots }, (_, slot) => types[slot] ?? filler);
}

/**
 * What a player carries in the benchmark: the first character's whole arsenal on her keys, as the
 * workbench's arena gives it (as many as she has keys), and `benchSquad`'s drones. Over her cap,
 * as the arena's is: every weapon is fired in a run.
 */
export function benchLoadout(content: Pick<Content, 'characters' | 'drones' | 'weapons'>): Loadout {
  const { id, arsenal } = defaultCharacter(content);

  return {
    character: id,
    weapons: arsenal.slice(0, WEAPON_KEYS.length),
    drones: benchSquad(content),
  };
}

/** How long a run is, as the scale of its plan (`benchPlan`): a minute, or a quarter of one. */
export const BENCH_LENGTHS = { full: 1, short: 0.25 } as const;

export type BenchLength = keyof typeof BENCH_LENGTHS;

/**
 * The sizes a run's canvas may be, in the pixels it draws: 1080p, 1440p and 4K, and 1080p's half
 * and one and a half (the same frames on a quarter and on two and a quarter times its pixels: what
 * grows with them is the GPU's).
 */
export const BENCH_CANVASES = [
  { id: '960x540', width: 960, height: 540 },
  { id: '1920x1080', width: 1920, height: 1080 },
  { id: '2560x1440', width: 2560, height: 1440 },
  { id: '2880x1620', width: 2880, height: 1620 },
  { id: '3840x2160', width: 3840, height: 2160 },
] as const;

export type BenchCanvas = (typeof BENCH_CANVASES)[number];
export type BenchCanvasId = BenchCanvas['id'];

/** The size a run's canvas is unless another is picked. */
export const BENCH_CANVAS: BenchCanvasId = '1920x1080';

/** The canvas `id` names. One that is not there is a bug, and says so. */
export function benchCanvas(id: string): BenchCanvas {
  const canvas = BENCH_CANVASES.find((each) => each.id === id);
  if (!canvas) {
    throw new Error(`No canvas "${id}" (${BENCH_CANVASES.map((each) => each.id).join(', ')}).`);
  }

  return canvas;
}

/** A size in CSS pixels. */
export interface BoxSize {
  width: number;
  height: number;
}

/**
 * The size of the box, in CSS pixels, whose canvas draws `canvas`'s pixels on a display of
 * `devicePixelRatio`: the game draws as many pixels a CSS pixel as the display has, two at the
 * most (`engine/stage.ts`).
 */
export function canvasBox({ width, height }: BoxSize, devicePixelRatio: number): BoxSize {
  const ratio = Math.min(Math.max(devicePixelRatio, 1), 2);

  return { width: width / ratio, height: height / ratio };
}

/** How a list of times is spread, in seconds: all zeros for none. */
export interface Spread {
  median: number;
  /** The time 95 of 100 are at or under, and 99 of 100. */
  p95: number;
  p99: number;
  worst: number;
  mean: number;
}

const NO_SPREAD: Spread = { median: 0, p95: 0, p99: 0, worst: 0, mean: 0 };

/** The value `share` (0 to 1) of `sorted` are at or under: the nearest rank, no value made up. */
export function percentile(sorted: readonly number[], share: number): number {
  if (sorted.length === 0) {
    return 0;
  }

  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1))];
}

/** How `values` are spread. */
export function spreadOf(values: readonly number[]): Spread {
  if (values.length === 0) {
    return NO_SPREAD;
  }

  const sorted = [...values].sort((a, b) => a - b);

  return {
    median: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    p99: percentile(sorted, 0.99),
    worst: sorted[sorted.length - 1],
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
  };
}

/** A count over a stage's frames: on average, and at the most. */
export interface CountSpread {
  mean: number;
  most: number;
}

/**
 * What a time may be over a limit and still be within it: two ticks of a page's clock (0.1 ms).
 * A display's refreshes fall on the limits themselves (three of them at 60 a second are 50 ms,
 * at 120 a second 25 ms), a hundredth of a millisecond to either side from one run to the next.
 */
const BUDGET_SLACK = 0.0002;

/** Frames that came late, by how late: over 25 ms after the one before, and over 50 ms. */
export interface Hitches {
  over25: number;
  over50: number;
}

/** A stage's frames summed up. Times in seconds. */
export interface StageSummary {
  /** The stage, or `overall`: every stage but the warm-up. */
  stage: BenchStage | 'overall';
  frames: number;
  /** From one frame to the next: what a player sees. */
  interval: Spread;
  /** The three parts of the loop's work together: the rules, the views and the renderer. */
  cpu: Spread;
  rules: Spread;
  views: Spread;
  submit: Spread;
  /**
   * The views' time by what was drawn (`ViewTimes`: a kind of view, every player's together, and
   * the game's own `lights` and `copies`), where the run timed each: `null` where it did not.
   */
  viewsBy: Readonly<Record<string, Spread>> | null;
  /** All of the loop's work: `cpu`, and the little the loop does besides. */
  work: Spread;
  /** The GPU's own time, over the frames it answered for: `null` with none. */
  gpu: Spread | null;
  /** How many frames the GPU answered for. */
  gpuFrames: number;
  hitches: Hitches;
  /**
   * The longest frame: its own work, or the wait for it since the one before, whichever is more.
   * A frame that took 60 ms to make is that long, though the next one's wait says 50 on a display
   * of 60 a second.
   */
  longest: number;
  counts: Readonly<Record<keyof FrameCounts, CountSpread>>;
}

/**
 * What was made for the GPU to draw with, counted as the browser was asked for it: programs
 * linked and shaders compiled on WebGL, pipelines and shader modules made on WebGPU.
 */
export interface Made {
  pipelines: number;
  shaders: number;
}

/** What a run recorded. */
export interface BenchRecord {
  /** Every frame from the run's first step to its last, in order. */
  frames: readonly MeasuredFrame[];
  /** What each of `frames` made, in the same order; nothing made where it is left out. */
  made?: readonly Made[];
  /**
   * The frames (`MeasuredFrame.frame`) an image of the canvas was saved after: reading it back
   * holds the next frame up, which is then left out of the intervals, the hitches and the
   * longest frame.
   */
  saved: readonly number[];
}

const COUNT_KEYS: readonly (keyof FrameCounts)[] = [
  'drawCalls',
  'shadowDraws',
  'triangles',
  'geometries',
  'textures',
  'programs',
  'pieces',
  'pieceTriangles',
  'particles',
  'shots',
  'lights',
  'copies',
];

/**
 * The frames' time in each view, by its name: `null` where no frame timed them. A frame a view
 * took no time in counts as none of it.
 */
function viewsBy(frames: readonly MeasuredFrame[]): Readonly<Record<string, Spread>> | null {
  const names = new Set(frames.flatMap((frame) => Object.keys(frame.viewTimes ?? {})));
  if (names.size === 0) {
    return null;
  }

  return Object.fromEntries(
    [...names]
      .sort()
      .map((name) => [name, spreadOf(frames.map((frame) => frame.viewTimes?.[name] ?? 0))]),
  );
}

/** The stage a recorded frame belongs to: that of the last step it ran. */
function stageOf(plan: BenchPlan, { step }: Pick<MeasuredFrame, 'step'>): BenchStage {
  return stageAt(plan, Math.max(0, step - 1)).stage;
}

/** What `summed` is given: the frames, each with the GPU's answer for it, and those held up. */
interface SummedParams {
  stage: StageSummary['stage'];
  frames: readonly MeasuredFrame[];
  /** The GPU's time for each frame it answered for, by the frame's number. */
  answers: ReadonlyMap<number, number>;
  /** The frames held up by an image being saved: not in the intervals. */
  heldUp: ReadonlySet<number>;
}

function summed({ stage, frames, answers, heldUp }: SummedParams): StageSummary {
  const onTime = frames.filter(({ frame }) => !heldUp.has(frame));
  const intervals = onTime.map((each) => each.interval);
  const gpu = frames.flatMap(({ frame }) => {
    const seconds = answers.get(frame);
    return seconds === undefined ? [] : [seconds];
  });
  const counts = Object.fromEntries(
    COUNT_KEYS.map((key) => {
      const values = frames.map((frame) => frame.counts[key]);
      const total = values.reduce((sum, value) => sum + value, 0);

      return [
        key,
        { mean: values.length ? total / values.length : 0, most: Math.max(0, ...values) },
      ];
    }),
  ) as Record<keyof FrameCounts, CountSpread>;

  return {
    stage,
    frames: frames.length,
    interval: spreadOf(intervals),
    cpu: spreadOf(frames.map((frame) => frame.rules + frame.views + frame.submit)),
    rules: spreadOf(frames.map((frame) => frame.rules)),
    views: spreadOf(frames.map((frame) => frame.views)),
    submit: spreadOf(frames.map((frame) => frame.submit)),
    viewsBy: viewsBy(frames),
    work: spreadOf(frames.map((frame) => frame.work)),
    gpu: gpu.length > 0 ? spreadOf(gpu) : null,
    gpuFrames: gpu.length,
    hitches: {
      over25: intervals.filter((interval) => interval > 0.025 + BUDGET_SLACK).length,
      over50: intervals.filter((interval) => interval > 0.05 + BUDGET_SLACK).length,
    },
    longest: onTime.reduce((most, each) => Math.max(most, each.interval, each.work), 0),
    counts,
  };
}

/** What a frame may cost, on the reference machine at its own resolution: the budget. */
export const BENCH_BUDGET = {
  /** From one frame to the next, 95 of 100: 60 a second. */
  interval: 1 / 60,
  /** The loop's three parts together, 95 of 100. */
  cpu: 0.008,
  /** The GPU's own time, 95 of 100. */
  gpu: 0.01,
  /** The longest frame after the warm-up: its own work, or the wait for it (`longest`). */
  longest: 0.05,
} as const;

/** One line of the budget: what was measured against what it may be. */
export interface BudgetLine {
  limit: number;
  /** `null`: not measured (no GPU timer on this browser). */
  value: number | null;
  /** `null` for a line not measured. */
  met: boolean | null;
}

export type BudgetCheck = Readonly<Record<keyof typeof BENCH_BUDGET, BudgetLine>>;

function budgetLine(limit: number, value: number | null): BudgetLine {
  return { limit, value, met: value === null ? null : value <= limit + BUDGET_SLACK };
}

/** A run against the budget: every stage but the warm-up, as `overall` sums them up. */
export function budgetCheck(overall: StageSummary): BudgetCheck {
  return {
    interval: budgetLine(BENCH_BUDGET.interval, overall.interval.p95),
    cpu: budgetLine(BENCH_BUDGET.cpu, overall.cpu.p95),
    gpu: budgetLine(BENCH_BUDGET.gpu, overall.gpu?.p95 ?? null),
    longest: budgetLine(BENCH_BUDGET.longest, overall.longest),
  };
}

/** A run summed up. */
export interface BenchSummary {
  /** Each stage, in order. */
  stages: readonly StageSummary[];
  /** Every stage but the warm-up. */
  overall: StageSummary;
  budget: BudgetCheck;
  /**
   * What was drawn, frame by frame after the warm-up, as eight hex digits: two runs that drew the
   * same frames have the same one (`drawnFingerprint`).
   */
  fingerprint: string;
  /** What was made on a frame of the fight: after the warm-up, where nothing should be. */
  madeLate: MadeLate;
}

/** What frames after the warm-up made for the GPU to draw with (`Made`), and which did. */
export interface MadeLate extends Made {
  /** The steps of the frames that made any, in order. */
  steps: readonly number[];
}

/** What the frames of `record` after `plan`'s warm-up made. */
export function madeLate({ frames, made = [] }: BenchRecord, plan: BenchPlan): MadeLate {
  const late: { pipelines: number; shaders: number; steps: number[] } = {
    pipelines: 0,
    shaders: 0,
    steps: [],
  };
  frames.forEach((frame, index) => {
    const { pipelines = 0, shaders = 0 } = made[index] ?? {};
    if (pipelines + shaders === 0 || stageOf(plan, frame) === 'warmup') {
      return;
    }
    late.pipelines += pipelines;
    late.shaders += shaders;
    late.steps.push(frame.step);
  });

  return late;
}

/** FNV-1a over whole numbers, 32 bits. */
function mixed(hash: number, value: number): number {
  let next = hash;
  for (let shift = 0; shift < 32; shift += 8) {
    next = Math.imul(next ^ ((value >>> shift) & 0xff), 0x01000193);
  }

  return next >>> 0;
}

/**
 * A fingerprint of what `frames` drew: each frame's step and what it counted of what is drawn
 * (draw calls, triangles, particles, shots, pieces and their triangles, lights). The same for two
 * runs that drew the same frames; what the GPU holds (geometries, textures, programs) is left
 * out, as a browser may put it there a frame sooner or later. The draws into the shadow map
 * are among the draw calls, and are not read apart (`shadowDraws`): a run from before they were
 * counted has the fingerprint it always had.
 */
export function drawnFingerprint(
  frames: readonly Pick<MeasuredFrame, 'step' | 'counts'>[],
): string {
  let hash = 0x811c9dc5;
  for (const { step, counts } of frames) {
    for (const value of [
      step,
      counts.drawCalls,
      counts.triangles,
      counts.particles,
      counts.shots,
      counts.pieces,
      counts.pieceTriangles,
      counts.lights,
    ]) {
      hash = mixed(hash, value);
    }
  }

  return hash.toString(16).padStart(8, '0');
}

/** `record` summed up against `plan`: each stage, all but the warm-up, the budget, the fingerprint. */
export function benchSummary(record: BenchRecord, plan: BenchPlan): BenchSummary {
  const answers = new Map<number, number>();
  for (const frame of record.frames) {
    for (const answer of frame.gpuTimes) {
      answers.set(answer.frame, answer.seconds);
    }
  }
  // The frame after an image was saved waited for it to be read back.
  const heldUp = new Set(record.saved.map((frame) => frame + 1));
  const byStage = new Map<BenchStage, MeasuredFrame[]>(BENCH_STAGES.map((stage) => [stage, []]));
  for (const frame of record.frames) {
    byStage.get(stageOf(plan, frame))!.push(frame);
  }
  const counted = record.frames.filter((frame) => stageOf(plan, frame) !== 'warmup');
  const overall = summed({ stage: 'overall', frames: counted, answers, heldUp });

  return {
    stages: BENCH_STAGES.map((stage) =>
      summed({ stage, frames: byStage.get(stage)!, answers, heldUp }),
    ),
    overall,
    budget: budgetCheck(overall),
    fingerprint: drawnFingerprint(counted),
    madeLate: madeLate(record, plan),
  };
}

/** What drew a run. */
export interface BenchRenderer {
  /**
   * The renderer asked for (`lib/renderer.ts`). What drew is in `name` and `backend`: another
   * where WebGPU was asked for and the browser has none (three.js then draws through WebGL 2).
   */
  asked: RendererChoice;
  /**
   * The renderer's name (`WebGLRenderer`, `WebGPURenderer`), three.js's revision and the API it
   * draws through (`WebGL 2`, `WebGPU`).
   */
  name: DrawnBy['renderer'];
  three: string;
  backend: DrawnBy['backend'];
  /** The GPU as the browser names it, or `null` where it does not say. */
  gpu: string | null;
  /**
   * What timed the GPU, or `null`: not timed on this browser. Two measures, not to be held one
   * against the other: `EXT_disjoint_timer_query_webgl2` is the time from a frame's first
   * command to its last, and `timestamp-query` (WebGPU) the time of its passes added up.
   */
  gpuTimer: string | null;
}

/**
 * Whether a run's frames went through the pipeline (`engine/pipeline.ts`): `on`; `off`, its tier
 * asks for none; or `unsupported`, its tier asks for one and what drew it has none (three.js's
 * new renderer, whatever the tier, or a GPU whose targets hold no light).
 */
export type BenchPipeline = 'on' | 'off' | 'unsupported';

/** How much of the picture a run was drawn with (`lib/quality.ts`). */
export interface BenchQuality {
  tier: QualityTier;
  /** The render scale asked for, and the device pixels a CSS pixel was drawn with, a side. */
  renderScale: number;
  pixelRatio: number;
  pipeline: BenchPipeline;
  /** The passes each frame went through, in order, or `null` where a frame was one draw. */
  passes: string[] | null;
  /**
   * The sun's shadows as they were drawn: one map of the whole level, its side in pixels, and
   * whether it was fitted to the level (`lib/sunFit.ts`). `null` where none were drawn. Those a
   * game always had on three.js's new renderer, whatever the tier asks.
   */
  shadows: SunShadows | null;
  /** The pool of lights the run threw from: its size, and each kind's share (`lib/lightPool.ts`). */
  lights: LightBudget;
  /**
   * The grid of light probes the shade was lit by (`lib/probes.ts`): how far apart, and how many
   * each way. `null` for none: a tier without, or three.js's new renderer, whatever the tier.
   */
  probes: BenchProbes | null;
  /**
   * Whether those shadows, lights and probes are the tier's own (`tier`), or the renderer's that
   * drew them in their place (`renderer`): three.js's new renderer keeps those a game always had.
   */
  lighting: BenchLighting;
}

/** A run's grid of light probes: as the tier lays it, and how many that made each way. */
export interface BenchProbes extends ProbeGrid {
  counts: ProbeCounts;
}

export type BenchLighting = 'tier' | 'renderer';

export interface BenchQualityParams {
  /** What the run was asked to be drawn with. */
  quality: Quality;
  /** The device pixels a CSS pixel was drawn with (`Game.pixelRatio`). */
  pixelRatio: number;
  /** The passes its frames went through (`Game.passes`), `null` for none. */
  passes: readonly string[] | null;
  /** The light and shadow it was drawn with (`Game.lighting`). */
  lighting: Lighting;
  /** Its grid of light probes as drawn (`Game.probes`), `null` for none. */
  probes: ProbesDrawn | null;
}

/** What a run's record says of its tier: what was asked for, and what a frame really was. */
export function benchQuality({
  quality,
  pixelRatio,
  passes,
  lighting,
  probes,
}: BenchQualityParams): BenchQuality {
  return {
    tier: quality.tier,
    renderScale: quality.renderScale,
    pixelRatio,
    pipeline: passes ? 'on' : quality.passes ? 'unsupported' : 'off',
    passes: passes ? [...passes] : null,
    shadows: lighting.sun ? { ...lighting.sun } : null,
    lights: { ...lighting.lights },
    probes: lighting.probes && probes ? { ...lighting.probes, counts: { ...probes.counts } } : null,
    lighting: isLightingAsAsked(quality, lighting) ? 'tier' : 'renderer',
  };
}

/** The page a run was drawn in. */
export interface BenchPage {
  userAgent: string;
  /** The canvas, in the pixels it draws. */
  width: number;
  height: number;
  /** Whether the page is cross-origin isolated: its clock ticks every 5 µs then, else every 100. */
  isolated: boolean;
}

/** How long a run took to start, in seconds from the game being asked for. */
export interface BenchStart {
  /** The game made: its scene built, its files asked for. */
  created: number;
  /** Its first frame drawn. */
  firstFrame: number;
  /** Everything in and drawn, the run about to begin. */
  ready: number;
  /** Bytes of files fetched for it: 0 when the page had them all. */
  fetched: number;
  /** What was made for the GPU to draw with before the plan's first step. */
  made: Made;
  /**
   * How long its grid of light probes took to bake, in milliseconds (`Game.probes`): `null` for
   * a run with none.
   */
  bake: number | null;
}

/** A run's frames, a column a number, to work them out again: times in ms, to the microsecond. */
export interface BenchSamples {
  step: number[];
  interval: number[];
  work: number[];
  rules: number[];
  views: number[];
  submit: number[];
  /** `null` where the GPU gave no answer. */
  gpu: (number | null)[];
  drawCalls: number[];
  /** Of each frame's draw calls, those into the sun's shadow map. */
  shadowDraws: number[];
  triangles: number[];
  particles: number[];
  shots: number[];
  pieces: number[];
  lights: number[];
  /** What each frame drew as copies of a shape (`FrameCounts.copies`). */
  copies: number[];
  /** What each frame made for the GPU to draw with (`Made`): all zeros once everything is. */
  pipelines: number[];
  shaders: number[];
}

/** Seconds as ms, to the microsecond. */
function ms(seconds: number): number {
  return Math.round(seconds * 1e6) / 1e3;
}

/** `record`'s frames as columns. */
export function benchSamples({
  frames,
  made = [],
}: Pick<BenchRecord, 'frames' | 'made'>): BenchSamples {
  const answers = new Map<number, number>();
  for (const frame of frames) {
    for (const answer of frame.gpuTimes) {
      answers.set(answer.frame, answer.seconds);
    }
  }

  return {
    step: frames.map((frame) => frame.step),
    interval: frames.map((frame) => ms(frame.interval)),
    work: frames.map((frame) => ms(frame.work)),
    rules: frames.map((frame) => ms(frame.rules)),
    views: frames.map((frame) => ms(frame.views)),
    submit: frames.map((frame) => ms(frame.submit)),
    gpu: frames.map(({ frame }) => {
      const seconds = answers.get(frame);
      return seconds === undefined ? null : ms(seconds);
    }),
    drawCalls: frames.map((frame) => frame.counts.drawCalls),
    shadowDraws: frames.map((frame) => frame.counts.shadowDraws),
    triangles: frames.map((frame) => frame.counts.triangles),
    particles: frames.map((frame) => frame.counts.particles),
    shots: frames.map((frame) => frame.counts.shots),
    pieces: frames.map((frame) => frame.counts.pieces),
    lights: frames.map((frame) => frame.counts.lights),
    copies: frames.map((frame) => frame.counts.copies),
    pipelines: frames.map((_, index) => made[index]?.pipelines ?? 0),
    shaders: frames.map((_, index) => made[index]?.shaders ?? 0),
  };
}

/** A run, as it is shown and saved (a JSON file). */
export interface BenchResult {
  /**
   * The shape of this file: 2 since a run names the renderer asked for and what each frame made
   * (`renderer.asked`, `start.made`, `summary.madeLate`, the samples' `pipelines` and `shaders`),
   * 3 since it names the tier and the render scale it was drawn at (`quality`), 4 since it
   * names the sun's shadows and the pool of lights (`quality.shadows`, `quality.lights`,
   * `quality.lighting`),
   * whether the other players threw light (`guestLights`), and the draws into the shadow map
   * (`shadowDraws`, in each stage's counts and in the samples), 5 since it names what was drawn
   * as copies of a shape (`copies`, in each stage's counts and in the samples) and whether each
   * view was timed (`viewTimes`, and each stage's `viewsBy`), 6 since it names what the game held
   * on the graphics card at its end (`held`), 7 since it names the grid of light probes the shade
   * was lit by (`quality.probes`) and how long it took to bake (`start.bake`).
   */
  version: 7;
  /** When it ended, as an ISO date. */
  at: string;
  /** The build's commit, where the build names it. */
  commit: string | null;
  scene: BenchScene;
  players: number;
  /** Drones flying, everyone's, and the enemies they fight: the level's, and the others' own. */
  drones: number;
  enemies: number;
  /**
   * Whether what the other players fired threw light (the eight-player scene's): `false` as
   * every run before version 4 had it, the scene lit as a game of one.
   */
  guestLights: boolean;
  /**
   * Whether each view was timed on its own (each stage's `viewsBy`): two readings of the clock a
   * view a player a frame, so a run that judges the frame's time leaves it off.
   */
  viewTimes: boolean;
  level: string;
  character: string;
  seed: number;
  /** Each stage's steps, and the run's. */
  plan: BenchPlan;
  renderer: BenchRenderer;
  quality: BenchQuality;
  page: BenchPage;
  start: BenchStart;
  /**
   * What the game held on the graphics card as the run ended, counted from what it drew with
   * (`Game.held`, `engine/census.ts`): its maps, what it drew into, its meshes. `shared` says
   * how the renderer holds a file's maps (once on today's, once a copy on three.js's new one).
   */
  held: Held;
  summary: BenchSummary;
  samples: BenchSamples;
}
