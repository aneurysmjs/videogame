/**
 * What a frame of the game costs, for the admin's readout (`components/StatsReadout.tsx`):
 * frames are recorded as the loop draws them (`recordFrame`), and `frameTimes` sums up the last
 * `STATS.span` seconds of them. The engine adds what the renderer counts and what the laser's
 * work took (`meterLaser`) (`GameStats`), and reports it every `STATS.every` seconds through
 * `GameEvents.onStats`.
 */

import type { LaserPort } from '@/modules/game/lib/cuttables';
import type { CutPiece } from '@/modules/game/lib/fragments';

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
   * the GPU's own work, which shows in `interval` once it is the slower of the two.
   */
  work: number;
  /** Physics steps run before it was drawn. */
  steps: number;
}

/** The last `STATS.span` seconds of frames, summed up. Times in seconds. */
export interface FrameTimes {
  /** Frames a second. */
  rate: number;
  interval: { average: number; worst: number };
  work: { average: number; worst: number };
  stepsPerFrame: number;
}

/** What the admin's readout shows. */
export interface GameStats {
  frames: FrameTimes;
  /** Draw calls and triangles in the last frame. */
  drawCalls: number;
  triangles: number;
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

/** The frames summed up: all zeros with none. */
export function frameTimes(frames: readonly FrameSample[]): FrameTimes {
  const intervals = frames.map((frame) => frame.interval);
  const works = frames.map((frame) => frame.work);
  const average = averageOf(intervals);

  return {
    rate: average > 0 ? 1 / average : 0,
    interval: { average, worst: Math.max(0, ...intervals) },
    work: { average: averageOf(works), worst: Math.max(0, ...works) },
    stepsPerFrame: averageOf(frames.map((frame) => frame.steps)),
  };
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
