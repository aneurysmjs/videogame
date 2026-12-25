import type * as THREE from 'three';
import type { GpuTime } from '@/modules/game/lib/stats';

/**
 * The GPU's own time for a frame, apart from the page's: what the loop cannot see from its own
 * clock, since handing a frame to the GPU returns before the GPU has drawn it. One interface,
 * whatever draws: `createGpuTimer` gives today's renderer's (WebGL 2), and a renderer on another
 * API brings an implementation of its own.
 *
 * On WebGL 2 it is a timer query (`EXT_disjoint_timer_query_webgl2`: Chrome and Edge have it,
 * Firefox and Safari do not) round everything the frame hands over, every pass of it. An answer
 * comes a few frames late, and is thrown away when the GPU says its clock was disturbed
 * meanwhile (`GPU_DISJOINT_EXT`: another program took it, the laptop changed its speed), as it
 * then measured something else.
 */
export interface GpuTimer {
  /** Frame `frame` is about to be handed to the GPU: timed from here. */
  begin(frame: number): void;
  /** All of it has been handed over. */
  end(): void;
  /** The answers that have come since it was last asked, oldest first. */
  take(): GpuTime[];
  dispose(): void;
}

/** A frame whose answer has not come yet. */
interface Waiting {
  frame: number;
  query: WebGLQuery;
}

/**
 * The most frames it waits on at once: past it, the oldest is given up on. An answer comes a frame
 * late at a display's 60 a second; with the display's cap off (a benchmark's uncapped run, a frame
 * in a millisecond or two) it has come 165 ms late, over a hundred frames.
 */
export const MOST_WAITING = 256;

/** The extension's two numbers (it has no types of its own in the DOM's library). */
interface TimerQueryExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/**
 * A timer for what `renderer` draws, or `null` where the browser has none: then the GPU's time is
 * not known, and nothing is slowed for it.
 */
export function createGpuTimer(renderer: Pick<THREE.WebGLRenderer, 'getContext'>): GpuTimer | null {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const extension = gl.getExtension(
    'EXT_disjoint_timer_query_webgl2',
  ) as TimerQueryExtension | null;

  if (!extension || typeof gl.createQuery !== 'function') {
    return null;
  }

  const { TIME_ELAPSED_EXT, GPU_DISJOINT_EXT } = extension;
  let waiting: Waiting[] = [];
  /** The frame being timed now, or `null` between two. */
  let open: Waiting | null = null;

  return {
    begin(frame) {
      const query = open ? null : gl.createQuery();
      if (!query) {
        return;
      }

      gl.beginQuery(TIME_ELAPSED_EXT, query);
      open = { frame, query };
    },

    end() {
      if (!open) {
        return;
      }

      gl.endQuery(TIME_ELAPSED_EXT);
      waiting.push(open);
      open = null;
      // A context that never answers (lost, or a driver that drops queries) must not pile them up.
      while (waiting.length > MOST_WAITING) {
        gl.deleteQuery(waiting.shift()!.query);
      }
    },

    take() {
      const answered: GpuTime[] = [];

      while (
        waiting.length > 0 &&
        gl.getQueryParameter(waiting[0].query, gl.QUERY_RESULT_AVAILABLE)
      ) {
        const { frame, query } = waiting.shift()!;
        answered.push({ frame, seconds: gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e9 });
        gl.deleteQuery(query);
      }

      // Asked once the answers are read: reading it clears it, and it covers them all.
      return answered.length > 0 && gl.getParameter(GPU_DISJOINT_EXT) ? [] : answered;
    },

    dispose() {
      if (open) {
        gl.endQuery(TIME_ELAPSED_EXT);
        gl.deleteQuery(open.query);
        open = null;
      }
      for (const { query } of waiting) {
        gl.deleteQuery(query);
      }
      waiting = [];
    },
  };
}
