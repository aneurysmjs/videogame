/**
 * What a frame of the game costs, for the admin's readout (`components/StatsReadout.tsx`):
 * frames are recorded as the loop draws them (`recordFrame`), and `frameTimes` sums up the last
 * `STATS.span` seconds of them. The engine adds what the renderer counts and what the laser's
 * work took (`meterLaser`) (`GameStats`), and reports it every `STATS.every` seconds through
 * `GameEvents.onStats`. A benchmark is told of every frame instead (`MeasuredFrame`,
 * `GameEvents.onFrame`): the same sample, with what was drawn in it.
 */

import type { LaserPort } from '@/modules/game/lib/cuttables';
import type { CutPiece } from '@/modules/game/lib/fragments';
import type { Lighting } from '@/modules/game/lib/quality';
import type { DrawnBy } from '@/modules/game/lib/renderer';
import type { GameState } from '@/modules/game/lib/step/state';

export const STATS = {
  /** Seconds of frames summed up. */
  span: 1,
  /** Seconds between two reports. */
  every: 0.5,
} as const;

/** One frame, as the loop saw it. In seconds. */
export interface FrameSample {
  /** When it was drawn, on the loop's clock. */
  at: number;
  /** Since the frame before: what the player sees. At 60 Hz, 0.0167. */
  interval: number;
  /**
   * Spent in the loop's own code: the steps, the views, and handing the scene to the GPU. Not
   * the GPU's own work (`gpu`), which shows in `interval` once it is the slower of the two.
   */
  work: number;
  /** Physics steps run before it was drawn. */
  steps: number;
  /** Of `work`, what its steps took: the rules (`stepGame`), her input read with them. */
  rules: number;
  /** Of `work`, what bringing the views up to date took (every `FrameView.sync`). */
  views: number;
  /** Of `work`, what the renderer took: the scene sorted, culled and handed to the GPU. */
  submit: number;
  /**
   * What the GPU itself took over a frame drawn a little before: the newest it had answered for
   * as this one was drawn (an answer comes a few frames late). `null` with none: a browser with
   * no timer (`engine/gpuTimer.ts`), or no answer this frame.
   */
  gpu: number | null;
}

/** An average and the worst of a time, in seconds. */
export interface TimeSpread {
  average: number;
  worst: number;
}

/** The last `STATS.span` seconds of frames, summed up. Times in seconds. */
export interface FrameTimes {
  /** Frames a second. */
  rate: number;
  interval: TimeSpread;
  work: TimeSpread;
  stepsPerFrame: number;
  /** The loop's work in its three parts, each on average: they add up to `work` or a little less. */
  parts: FrameParts;
  /** The GPU's own time a frame, over the answers that came: `null` with none. */
  gpu: TimeSpread | null;
}

/** The three parts of the loop's work in a frame, in seconds. */
export interface FrameParts {
  rules: number;
  views: number;
  submit: number;
}

/** The GPU's own time for one frame, known a few frames after it was drawn. */
export interface GpuTime {
  /** Which frame, counted from the game's first (`MeasuredFrame.frame`). */
  frame: number;
  seconds: number;
}

/** What a frame drew, and what there was to draw. */
export interface FrameCounts {
  /** Draw calls and triangles, every pass of the frame counted (shadows, a scope's lens). */
  drawCalls: number;
  /**
   * Of the draw calls, those drawn into the sun's shadow map: every caster is drawn there once
   * more. 0 where no shadows are drawn, and on `WebGPURenderer`, which does not count them apart.
   */
  shadowDraws: number;
  triangles: number;
  /**
   * Geometries, textures and shader programs on the GPU (`WebGPURenderer` counts its shader
   * modules: a vertex shader and a fragment shader are two).
   */
  geometries: number;
  textures: number;
  programs: number;
  /** Pieces of what the laser cut, still in the world, and the triangles they hold. */
  pieces: number;
  pieceTriangles: number;
  /** Particles drawn: every copy of what is drawn in copies (smoke, flames, sparks). */
  particles: number;
  /**
   * Copies drawn of the shapes a game's views share (`engine/crowd.ts`): three for a drone all
   * there, one for a shot in flight, a tracer's streak or an impact. Each kind is one draw call
   * however many: 0 where everything is drawn a mesh at a time.
   */
  copies: number;
  /** Shots in flight, everyone's: bullets, bolts, rockets and grenades (`shotsInFlight`). */
  shots: number;
  /** Lights lit besides the level's own: a blast's, a rocket's flame, the laser's. */
  lights: number;
}

/**
 * A frame as the loop measured it, with what it drew: what a benchmark records, every frame
 * (`GameEvents.onFrame`). `gpu` is as in any sample; `gpuTimes` says which frame each answer is
 * for.
 */
export interface MeasuredFrame extends FrameSample {
  /** Which frame it is, counted from the game's first, 0. */
  frame: number;
  /** Steps the rules have run so far, this frame's included. */
  step: number;
  counts: FrameCounts;
  /** The GPU's answers that came as it was drawn, each for an earlier frame. None with no timer. */
  gpuTimes: readonly GpuTime[];
  /**
   * What each of the views took of `views`, by name (`ViewTimes`): only from a game told to time
   * them (`CreateGameParams.timeViews`).
   */
  viewTimes?: ViewTimes;
}

/**
 * Seconds each of a game's views took in a frame, by the view's name as the engine lists them
 * (`createGameViews`: `player`, `enemies`, `drones`, `shots`, `explosions`…), every player's
 * views of a name together, with what is done once for them all (`lights`, `copies`).
 */
export type ViewTimes = Readonly<Record<string, number>>;

/** What the admin's readout shows. */
export interface GameStats {
  frames: FrameTimes;
  /** What is drawing (`lib/renderer.ts`), or `null` while its renderer has not started. */
  drawnBy: DrawnBy | null;
  /**
   * The pipeline's passes a frame goes through, by name and in order (`engine/pipeline.ts`), or
   * `null` with no pipeline: a tier that asks for none, or a renderer that has none.
   */
  passes: readonly string[] | null;
  /**
   * The light and shadow the game is drawn with (`lightingOf`): the sun's shadow map and the
   * lights it throws at once. Those a game always had on `WebGPURenderer`, whatever the tier.
   */
  lighting: Lighting;
  /** Draw calls and triangles in the last frame, and the draw calls into the shadow map. */
  drawCalls: number;
  shadowDraws: number;
  triangles: number;
  /** Copies drawn in the last frame of the shapes the views share (`FrameCounts.copies`). */
  copies: number;
  /** Geometries and textures on the GPU. */
  geometries: number;
  textures: number;
  /** Pieces of what the laser cut, still in the world. */
  pieces: number;
  /** Triangles those pieces hold. */
  pieceTriangles: number;
  /** Seconds the laser's last cut took (a graze too), `null` before the first. */
  lastCut: number | null;
  /** The laser's rays in the costliest step since the last report. */
  rays: RayCost;
  /** Bytes of models (.glb) the page has fetched. */
  modelBytes: number;
}

/** The frames so far with `sample` added, keeping only those within `span` seconds of it. */
export function recordFrame(
  frames: readonly FrameSample[],
  sample: FrameSample,
  span: number = STATS.span,
): FrameSample[] {
  return [...frames.filter((frame) => sample.at - frame.at < span), sample];
}

function averageOf(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** The frames summed up: all zeros with none, and no GPU time without an answer. */
export function frameTimes(frames: readonly FrameSample[]): FrameTimes {
  const intervals = frames.map((frame) => frame.interval);
  const works = frames.map((frame) => frame.work);
  const answers = frames.flatMap((frame) => (frame.gpu === null ? [] : [frame.gpu]));
  const average = averageOf(intervals);

  return {
    rate: average > 0 ? 1 / average : 0,
    interval: { average, worst: Math.max(0, ...intervals) },
    work: { average: averageOf(works), worst: Math.max(0, ...works) },
    stepsPerFrame: averageOf(frames.map((frame) => frame.steps)),
    parts: {
      rules: averageOf(frames.map((frame) => frame.rules)),
      views: averageOf(frames.map((frame) => frame.views)),
      submit: averageOf(frames.map((frame) => frame.submit)),
    },
    gpu:
      answers.length === 0 ? null : { average: averageOf(answers), worst: Math.max(0, ...answers) },
  };
}

/** What a game has in flight, of everything a count is kept of. */
export type InFlightState = Pick<
  GameState,
  'shots' | 'bolts' | 'droneShots' | 'rockets' | 'grenades'
>;

/**
 * How many shots are in flight in `state`, everyone's: her guns' and the drones' bullets, the
 * enemies' bolts, the rockets and the grenades.
 */
export function shotsInFlight({
  shots,
  bolts,
  droneShots,
  rockets,
  grenades,
}: InFlightState): number {
  const flights = [...Object.values(shots), ...Object.values(bolts), ...Object.values(droneShots)];

  return (
    flights.reduce((sum, flight) => sum + flight.projectiles.length, 0) +
    rockets.flying.length +
    grenades.flying.length
  );
}

/** The rays the laser cast in a step, and the seconds they took. */
export interface RayCost {
  count: number;
  time: number;
}

/** A step that cast none. */
export const NO_RAYS: RayCost = { count: 0, time: 0 };

/** `rays` and one more, which took `time` seconds. */
export function addRay(rays: RayCost, time: number): RayCost {
  return { count: rays.count + 1, time: rays.time + time };
}

/** The costlier of two steps' rays: the one that took longer, the one with more on a tie. */
export function costlier(a: RayCost, b: RayCost): RayCost {
  if (a.time !== b.time) {
    return a.time > b.time ? a : b;
  }

  return a.count >= b.count ? a : b;
}

/** Where a metered laser port says what its work took. */
export interface LaserMeter {
  /** The time now, in seconds. */
  now(): number;
  /** A ray was cast (`meet`), and took `seconds`. */
  ray(seconds: number): void;
  /** A cut was made (`slice`), or found to be a graze, and took `seconds`. */
  cut(seconds: number): void;
}

/**
 * `port` with its rays and cuts timed into `meter`, for the admin's readout: what it does and
 * gives back are the same. The engine meters only when the page wants stats.
 */
export function meterLaser<S, P extends CutPiece>(
  port: LaserPort<S, P>,
  meter: LaserMeter,
): LaserPort<S, P> {
  return {
    ...port,
    meet(ray) {
      const started = meter.now();
      const hit = port.meet(ray);
      meter.ray(meter.now() - started);

      return hit;
    },
    slice(solid, cut) {
      const started = meter.now();
      const sliced = port.slice(solid, cut);
      meter.cut(meter.now() - started);

      return sliced;
    },
  };
}
