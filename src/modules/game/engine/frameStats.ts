import type * as THREE from 'three';
import type { LaserPort } from '@/modules/game/lib/cuttables';
import type { CutPiece } from '@/modules/game/lib/fragments';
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

/** The pieces of what the laser cut, still in the world, and the triangles they hold. */
export interface PiecesHeld {
  pieces: number;
  pieceTriangles: number;
}

export interface FrameStatsParams {
  /** What counts the draw calls, the triangles and what is on the GPU. */
  renderer: THREE.WebGLRenderer;
  /** The pieces held now: asked only as a report is made. */
  pieces(): PiecesHeld;
  /** Where the reports go, every `STATS.every` seconds (`GameEvents.onStats`). */
  report(stats: GameStats): void;
}

/** A frame as the loop drew it. */
export interface DrawnFrame {
  /** When it was asked for, in ms, on the loop's clock (the animation frame's timestamp). */
  timestamp: number;
  /** When the loop began working on it, in ms (`performance.now()`). */
  started: number;
  /** Physics steps run before it was drawn. */
  steps: number;
}

/** What frames cost, for the admin's readout: made only when the page wants stats. */
export interface FrameStats {
  /** `port` with its rays and cuts timed: what it does and gives back are the same. */
  metered<S, P extends CutPiece>(port: LaserPort<S, P>): LaserPort<S, P>;
  /** A step begins: its rays are counted from none. */
  stepBegins(): void;
  /** A step ended: its rays are kept if they cost more than any step's since the last report. */
  stepEnded(): void;
  /** A frame was drawn: recorded, and reported every so often. */
  drawn(frame: DrawnFrame): void;
}

/** Bytes of models (.glb) the page has fetched, from the browser's own record of what it loaded. */
function modelBytesLoaded(): number {
  return performance
    .getEntriesByType('resource')
    .filter((entry) => new URL(entry.name, location.href).pathname.endsWith('.glb'))
    .reduce((sum, entry) => sum + (entry as PerformanceResourceTiming).decodedBodySize, 0);
}

/**
 * Measures the game as it runs (`lib/stats.ts`): the last second of frames, the laser's rays in
 * the costliest step and its last cut, and what the renderer counts, reported every
 * `STATS.every` seconds. The loop tells it of each step and each frame; it decides nothing.
 */
export function createFrameStats({ renderer, pieces, report }: FrameStatsParams): FrameStats {
  /** The last second of frames. */
  let frames: FrameSample[] = [];
  let lastFrameAt: number | null = null;
  let nextReport = 0;
  /** The laser's rays in the step running, and in the costliest step since the last report. */
  let stepRays: RayCost = NO_RAYS;
  let worstRays: RayCost = NO_RAYS;
  /** Seconds the last cut took, `null` before the first. */
  let lastCut: number | null = null;

  return {
    metered: (port) =>
      meterLaser(port, {
        now: () => performance.now() / 1000,
        ray: (seconds) => {
          stepRays = addRay(stepRays, seconds);
        },
        cut: (seconds) => {
          lastCut = seconds;
        },
      }),

    stepBegins() {
      stepRays = NO_RAYS;
    },

    stepEnded() {
      worstRays = costlier(worstRays, stepRays);
    },

    drawn({ timestamp, started, steps }) {
      const at = timestamp / 1000;
      if (lastFrameAt !== null) {
        const work = (performance.now() - started) / 1000;
        frames = recordFrame(frames, { at, interval: at - lastFrameAt, work, steps });
      }
      lastFrameAt = at;

      if (at >= nextReport) {
        nextReport = at + STATS.every;
        const { render, memory } = renderer.info;
        report({
          frames: frameTimes(frames),
          drawCalls: render.calls,
          triangles: render.triangles,
          geometries: memory.geometries,
          textures: memory.textures,
          ...pieces(),
          lastCut,
          rays: worstRays,
          modelBytes: modelBytesLoaded(),
        });
        worstRays = NO_RAYS;
      }
    },
  };
}
