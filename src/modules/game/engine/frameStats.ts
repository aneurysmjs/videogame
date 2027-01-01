import type * as THREE from 'three';
import type { Drawer } from '@/modules/game/engine/drawer';
import type { GpuTimer } from '@/modules/game/engine/gpuTimer';
import { SEAT } from '@/modules/game/engine/matchViews';
import type { LaserPort } from '@/modules/game/lib/cuttables';
import type { CutPiece } from '@/modules/game/lib/fragments';
import type { Lighting } from '@/modules/game/lib/quality';
import {
  addRay,
  costlier,
  type FrameCounts,
  type FrameSample,
  frameTimes,
  type GameStats,
  type GpuTime,
  type MeasuredFrame,
  meterLaser,
  NO_RAYS,
  type RayCost,
  recordFrame,
  STATS,
  type ViewTimes,
} from '@/modules/game/lib/stats';

/** The pieces of what the laser cut, still in the world, and the triangles they hold. */
export interface PiecesHeld {
  pieces: number;
  pieceTriangles: number;
}

export interface FrameStatsParams {
  /**
   * What draws (`engine/drawer.ts`): it counts the draw calls, the triangles and what is on the
   * GPU, times the GPU, and says what it is and which passes a frame goes through.
   */
  drawer: Pick<Drawer, 'counts' | 'gpuTimer' | 'drawnBy' | 'passes'>;
  /** The light and shadow the game is drawn with (`lightingOf`): the readout says which. */
  lighting: Lighting;
  /** What is drawn: its particles and its lights are counted, for a benchmark. */
  scene: THREE.Scene;
  /** The pieces held now: asked only as a report is made. */
  pieces(): PiecesHeld;
  /** The shots in flight now (`shotsInFlight`): asked only for a benchmark. */
  shots(): number;
  /** The copies the last frame drew of the shapes the views share (`Crowd.count`). */
  copies(): number;
  /**
   * What each view took of the frame, by name, where the game times them (`engine/viewMeter.ts`):
   * asked once a frame, and told to a benchmark with it.
   */
  viewTimes?(): ViewTimes;
  /** Where the reports go, every `STATS.every` seconds (`GameEvents.onStats`), if anywhere. */
  report?(stats: GameStats): void;
  /** Told of every frame as it was measured (`GameEvents.onFrame`): a benchmark's. */
  frame?(frame: MeasuredFrame): void;
}

/** A frame as the loop drew it. */
export interface DrawnFrame {
  /** When it was asked for, in ms, on the loop's clock (the animation frame's timestamp). */
  timestamp: number;
  /** When the loop began working on it, in ms (`performance.now()`). */
  started: number;
  /** Physics steps run before it was drawn. */
  steps: number;
  /** Steps the rules have run since the game began, this frame's included. */
  step: number;
}

/**
 * What frames cost, for the admin's readout and for a benchmark: made only when the page wants
 * either. The loop marks where each part of its work begins and ends, and it takes the time.
 */
export interface FrameStats {
  /** `port` with its rays and cuts timed: what it does and gives back are the same. */
  metered<S, P extends CutPiece>(port: LaserPort<S, P>): LaserPort<S, P>;
  /** A step begins: timed from here, and its rays are counted from none. */
  stepBegins(): void;
  /** A step ended: its rays are kept if they cost more than any step's since the last report. */
  stepEnded(): void;
  /** The frame's views are about to be brought up to date, and have been. */
  syncBegins(): void;
  syncEnded(): void;
  /** The frame is about to be handed to the renderer, and has been: the GPU is timed over it. */
  drawBegins(): void;
  drawEnded(): void;
  /** A frame was drawn: recorded, and reported (every so often, and to a benchmark every time). */
  drawn(frame: DrawnFrame): void;
  /** Let go of what the GPU's timer still waits on. */
  dispose(): void;
}

/** What `sceneCounts` counts. */
export type SceneCounts = Pick<FrameCounts, 'particles' | 'lights'>;

/**
 * The particles drawn and the lights lit in `scene`, of what its views put straight in it: every
 * copy of a mesh drawn in copies (a layer of particles, the laser's sparks), and every light that
 * is on (a blast's, a flame's, the beam's; the level's own are deeper, and always on). Only the
 * scene's own children are looked at, and what each seat holds (`SEAT`), so it costs a frame next
 * to nothing.
 */
export function sceneCounts(scene: THREE.Object3D): SceneCounts {
  let particles = 0;
  let lights = 0;

  for (const child of scene.children) {
    if (!child.visible) {
      continue;
    }

    if (child.name === SEAT) {
      const held = sceneCounts(child);
      particles += held.particles;
      lights += held.lights;
      continue;
    }

    const light = child as Partial<THREE.Light>;
    const mesh = child as Partial<THREE.InstancedMesh>;
    const copies = (mesh.geometry as Partial<THREE.InstancedBufferGeometry> | undefined)
      ?.instanceCount;

    if (light.isLight) {
      lights += light.intensity! > 0 ? 1 : 0;
    } else if (mesh.isInstancedMesh) {
      particles += mesh.count!;
    } else if (mesh.isMesh && typeof copies === 'number' && Number.isFinite(copies)) {
      particles += copies;
    }
  }

  return { particles, lights };
}

/** No answer from the GPU this frame. */
const NO_ANSWERS: readonly GpuTime[] = [];

/** Bytes of models (.glb) the page has fetched, from the browser's own record of what it loaded. */
function modelBytesLoaded(): number {
  return performance
    .getEntriesByType('resource')
    .filter((entry) => new URL(entry.name, location.href).pathname.endsWith('.glb'))
    .reduce((sum, entry) => sum + (entry as PerformanceResourceTiming).decodedBodySize, 0);
}

/**
 * Measures the game as it runs (`lib/stats.ts`): each frame's time and the three parts of the
 * loop's work in it, the GPU's own time where the browser has a timer (`engine/gpuTimer.ts`), the
 * laser's rays in the costliest step and its last cut, and what the renderer counts. Reported
 * every `STATS.every` seconds as the last second summed up (`report`), and every frame as it is
 * (`frame`). The loop tells it of each step and each frame; it decides nothing.
 */
export function createFrameStats({
  drawer,
  lighting,
  scene,
  pieces,
  shots,
  copies,
  viewTimes,
  report,
  frame: eachFrame,
}: FrameStatsParams): FrameStats {
  /**
   * The GPU's timer, asked for with the first frame handed over: a renderer that starts after
   * the game is made has none before.
   */
  let gpu: GpuTimer | null | undefined;
  /** The last second of frames. */
  let frames: FrameSample[] = [];
  let lastFrameAt: number | null = null;
  let nextReport = 0;
  /** Which frame is being measured, counted from the first. */
  let frameNumber = 0;
  /** When the part of the loop's work being timed began, in ms. */
  let began = 0;
  /** What each part has taken so far this frame, in ms. */
  let rules = 0;
  let views = 0;
  let submit = 0;
  /** The laser's rays in the step running, and in the costliest step since the last report. */
  let stepRays: RayCost = NO_RAYS;
  let worstRays: RayCost = NO_RAYS;
  /** Seconds the last cut took, `null` before the first. */
  let lastCut: number | null = null;

  /** What this frame drew, and what there was to draw. */
  function counted(): FrameCounts {
    return {
      ...drawer.counts(),
      ...pieces(),
      ...sceneCounts(scene),
      shots: shots(),
      copies: copies(),
    };
  }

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
      began = performance.now();
    },

    stepEnded() {
      rules += performance.now() - began;
      worstRays = costlier(worstRays, stepRays);
    },

    syncBegins() {
      began = performance.now();
    },

    syncEnded() {
      views += performance.now() - began;
    },

    drawBegins() {
      if (gpu === undefined) {
        gpu = drawer.gpuTimer();
      }
      gpu?.begin(frameNumber);
      began = performance.now();
    },

    drawEnded() {
      submit += performance.now() - began;
      gpu?.end();
    },

    drawn({ timestamp, started, steps, step }) {
      const at = timestamp / 1000;
      const gpuTimes = gpu?.take() ?? NO_ANSWERS;
      const sample: FrameSample = {
        at,
        // The first frame has none before it.
        interval: lastFrameAt === null ? 0 : at - lastFrameAt,
        work: (performance.now() - started) / 1000,
        steps,
        rules: rules / 1000,
        views: views / 1000,
        submit: submit / 1000,
        gpu: gpuTimes.at(-1)?.seconds ?? null,
      };
      if (lastFrameAt !== null && report) {
        frames = recordFrame(frames, sample);
      }
      lastFrameAt = at;
      // Taken every frame, told or not: a frame's times are its own.
      const taken = viewTimes?.();
      eachFrame?.({
        ...sample,
        frame: frameNumber,
        step,
        counts: counted(),
        gpuTimes,
        ...(taken && { viewTimes: taken }),
      });
      frameNumber += 1;
      rules = 0;
      views = 0;
      submit = 0;

      if (report && at >= nextReport) {
        nextReport = at + STATS.every;
        const { drawCalls, shadowDraws, triangles, geometries, textures } = drawer.counts();
        report({
          frames: frameTimes(frames),
          drawnBy: drawer.drawnBy(),
          passes: drawer.passes(),
          lighting,
          drawCalls,
          shadowDraws,
          triangles,
          copies: copies(),
          geometries,
          textures,
          ...pieces(),
          lastCut,
          rays: worstRays,
          modelBytes: modelBytesLoaded(),
        });
        worstRays = NO_RAYS;
      }
    },

    dispose() {
      gpu?.dispose();
    },
  };
}
