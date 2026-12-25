import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createGpuTimer, MOST_WAITING } from '@/modules/game/engine/gpuTimer';

const TIME_ELAPSED_EXT = 0x88bf;
const GPU_DISJOINT_EXT = 0x8fbb;
const QUERY_RESULT = 0x8866;
const QUERY_RESULT_AVAILABLE = 0x8867;

/** A query as the fake context keeps it: what the GPU took, once it has an answer. */
interface FakeQuery {
  id: number;
  nanoseconds: number | null;
  deleted: boolean;
}

/** A WebGL 2 context that only answers timer queries, as the test tells it to. */
interface FakeContext {
  gl: WebGL2RenderingContext;
  queries: FakeQuery[];
  /** The queries begun and not ended: one at most, as WebGL allows. */
  open: FakeQuery[];
  /** The GPU says its clock was disturbed: read once, then cleared. */
  disturb(): void;
}

function fakeContext(hasTimer = true): FakeContext {
  const queries: FakeQuery[] = [];
  const open: FakeQuery[] = [];
  let disjoint = false;

  const gl = {
    QUERY_RESULT,
    QUERY_RESULT_AVAILABLE,
    getExtension: (name: string) =>
      hasTimer && name === 'EXT_disjoint_timer_query_webgl2'
        ? { TIME_ELAPSED_EXT, GPU_DISJOINT_EXT }
        : null,
    createQuery: () => {
      const query: FakeQuery = { id: queries.length, nanoseconds: null, deleted: false };
      queries.push(query);
      return query;
    },
    beginQuery: (_target: number, query: FakeQuery) => {
      open.push(query);
    },
    endQuery: () => {
      open.pop();
    },
    deleteQuery: (query: FakeQuery) => {
      query.deleted = true;
    },
    getQueryParameter: (query: FakeQuery, name: number) =>
      name === QUERY_RESULT_AVAILABLE ? query.nanoseconds !== null : query.nanoseconds,
    getParameter: (name: number) => {
      const was = name === GPU_DISJOINT_EXT && disjoint;
      disjoint = false;
      return was;
    },
  } as unknown as WebGL2RenderingContext;

  return {
    gl,
    queries,
    open,
    disturb: () => {
      disjoint = true;
    },
  };
}

function timerOn(context: FakeContext) {
  return createGpuTimer({ getContext: () => context.gl } as unknown as THREE.WebGLRenderer);
}

describe('createGpuTimer', () => {
  it('is null where the browser has no timer', () => {
    expect(timerOn(fakeContext(false))).toBeNull();
  });

  it('times a frame from begin to end, and gives its answer once it has come', () => {
    const context = fakeContext();
    const timer = timerOn(context)!;

    timer.begin(7);
    expect(context.open).toHaveLength(1);
    timer.end();
    expect(context.open).toHaveLength(0);
    // Not answered yet: nothing to give.
    expect(timer.take()).toEqual([]);

    context.queries[0].nanoseconds = 4_500_000;

    expect(timer.take()).toEqual([{ frame: 7, seconds: 0.0045 }]);
    expect(context.queries[0].deleted).toBe(true);
    // Given once.
    expect(timer.take()).toEqual([]);
  });

  it('gives the answers oldest first, and waits for the oldest before a newer one', () => {
    const context = fakeContext();
    const timer = timerOn(context)!;

    for (const frame of [1, 2, 3]) {
      timer.begin(frame);
      timer.end();
    }
    // The second has answered, the first has not: neither is given yet.
    context.queries[1].nanoseconds = 2_000_000;
    expect(timer.take()).toEqual([]);

    context.queries[0].nanoseconds = 1_000_000;

    expect(timer.take()).toEqual([
      { frame: 1, seconds: 0.001 },
      { frame: 2, seconds: 0.002 },
    ]);
  });

  it("throws the answers away when the GPU's clock was disturbed", () => {
    const context = fakeContext();
    const timer = timerOn(context)!;

    timer.begin(1);
    timer.end();
    context.queries[0].nanoseconds = 9_000_000;
    context.disturb();

    expect(timer.take()).toEqual([]);
    expect(context.queries[0].deleted).toBe(true);

    // The next frame is timed as any.
    timer.begin(2);
    timer.end();
    context.queries[1].nanoseconds = 3_000_000;
    expect(timer.take()).toEqual([{ frame: 2, seconds: 0.003 }]);
  });

  it('times one frame at a time: a second begin before the end is not another query', () => {
    const context = fakeContext();
    const timer = timerOn(context)!;

    timer.begin(1);
    timer.begin(2);

    expect(context.queries).toHaveLength(1);
    timer.end();
    // An end with nothing begun does nothing.
    timer.end();
    expect(context.open).toHaveLength(0);
  });

  it('gives up on the oldest frames when no answer ever comes', () => {
    const context = fakeContext();
    const timer = timerOn(context)!;

    for (let frame = 0; frame < MOST_WAITING + 8; frame++) {
      timer.begin(frame);
      timer.end();
    }

    expect(context.queries.filter((query) => query.deleted)).toHaveLength(8);
    expect(context.queries[7].deleted).toBe(true);
    expect(context.queries[8].deleted).toBe(false);
    expect(context.queries[MOST_WAITING + 7].deleted).toBe(false);
  });

  it('lets go of every query it holds when disposed, the one being timed too', () => {
    const context = fakeContext();
    const timer = timerOn(context)!;

    timer.begin(1);
    timer.end();
    timer.begin(2);
    timer.dispose();

    expect(context.open).toHaveLength(0);
    expect(context.queries.every((query) => query.deleted)).toBe(true);
  });
});
