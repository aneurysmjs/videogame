import * as THREE from 'three';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';
import { classicDrawerOf } from '@/modules/game/engine/drawer';
import {
  createFrameStats,
  type FrameStats,
  type FrameStatsParams,
  type PiecesHeld,
  sceneCounts,
} from '@/modules/game/engine/frameStats';
import { SEAT } from '@/modules/game/engine/matchViews';
import type { LaserPort } from '@/modules/game/lib/cuttables';
import type { CutPiece } from '@/modules/game/lib/fragments';
import { lightingOf, QUALITIES } from '@/modules/game/lib/quality';
import {
  type GameStats,
  type MeasuredFrame,
  NO_RAYS,
  STATS,
  type ViewTimes,
} from '@/modules/game/lib/stats';

/** What the renderer counted in its last frame, and holds on the GPU. */
const COUNTED = {
  render: { calls: 12, triangles: 3400 },
  memory: { geometries: 5, textures: 7 },
  programs: [{}, {}, {}],
};

/** The light and shadow the game says it is drawn with: told as it is, in every report. */
const LIGHTING = lightingOf(QUALITIES.medium, false);

/** A query of the GPU's timer, as the fake context keeps it. */
interface FakeQuery {
  nanoseconds: number | null;
}

/**
 * Today's renderer as the engine draws with it (`classicDrawerOf`), over one that counts
 * `COUNTED`, on a context whose timer answers as the test tells it to.
 */
interface FakeRenderer {
  drawer: FrameStatsParams['drawer'];
  /** The timer's queries, in the order they were begun. */
  queries: FakeQuery[];
}

function fakeRenderer(hasTimer: boolean): FakeRenderer {
  const queries: FakeQuery[] = [];
  const gl = {
    QUERY_RESULT: 1,
    QUERY_RESULT_AVAILABLE: 2,
    getExtension: () => (hasTimer ? { TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 } : null),
    createQuery: () => {
      const query: FakeQuery = { nanoseconds: null };
      queries.push(query);
      return query;
    },
    beginQuery: () => {},
    endQuery: () => {},
    deleteQuery: () => {},
    getQueryParameter: (query: FakeQuery, name: number) =>
      name === 2 ? query.nanoseconds !== null : query.nanoseconds,
    getParameter: () => false,
  };

  return {
    drawer: classicDrawerOf({
      info: COUNTED,
      shadowMap: { autoUpdate: true },
      getContext: () => gl,
    } as unknown as THREE.WebGLRenderer),
    queries,
  };
}

/** A laser port that does nothing, each call taking as long as the clock is moved on in it. */
function idlePort(took: () => void): LaserPort<object, CutPiece> {
  return {
    solid: () => null,
    meet: () => {
      took();
      return null;
    },
    contact: () => null,
    slice: () => {
      took();
      return null;
    },
    addPiece: () => {},
  } as unknown as LaserPort<object, CutPiece>;
}

/** Milliseconds the page's clock reads: moved on by a test, as work takes time. */
interface Clock {
  now: number;
}

interface Measured {
  clock: Clock;
  reports: GameStats[];
  /** Every frame as it was measured: only when the stats were asked for them. */
  frames: MeasuredFrame[];
  stats: FrameStats;
  pieces: Mock<() => PiecesHeld>;
  scene: THREE.Scene;
  /** The GPU timer's queries, in the order they were begun. */
  queries: FakeQuery[];
}

/** What a test's frame stats are made with. */
interface MeasuredParams {
  /** Whether the browser times the GPU. */
  timer?: boolean;
  /** Whether every frame is told too, as a benchmark asks. */
  everyFrame?: boolean;
  /** What each view took since it was last asked, where a benchmark times them: none unless given. */
  viewTimes?: () => ViewTimes;
}

/** Frame stats on a clock the test moves, reporting into a list. */
function measured({ timer = false, everyFrame = false, viewTimes }: MeasuredParams = {}): Measured {
  const clock: Clock = { now: 0 };
  vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
  const reports: GameStats[] = [];
  const frames: MeasuredFrame[] = [];
  const pieces = vi.fn<() => PiecesHeld>(() => ({ pieces: 2, pieceTriangles: 60 }));
  const scene = new THREE.Scene();
  const { drawer, queries } = fakeRenderer(timer);
  const stats = createFrameStats({
    drawer,
    lighting: LIGHTING,
    scene,
    pieces,
    shots: () => 9,
    copies: () => 7,
    report: (each) => reports.push(each),
    frame: everyFrame ? (each) => frames.push(each) : undefined,
    viewTimes,
  });

  return { clock, reports, frames, stats, pieces, scene, queries };
}

describe('createFrameStats', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports what the renderer counts and the pieces held, at once and then every so often', () => {
    const { reports, stats, pieces } = measured();
    const every = STATS.every * 1000;

    stats.drawn({ timestamp: 0, started: 0, steps: 1, step: 1 });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      lighting: LIGHTING,
      drawCalls: 12,
      shadowDraws: 0,
      triangles: 3400,
      geometries: 5,
      textures: 7,
      // What the game's shared shapes drew as copies, as the game counts them.
      copies: 7,
      pieces: 2,
      pieceTriangles: 60,
      lastCut: null,
      rays: NO_RAYS,
    });

    // Frames go by, and nothing more is said until it is time.
    for (let at = 100; at < every; at += 100) {
      stats.drawn({ timestamp: at, started: at, steps: 1, step: 1 });
    }
    expect(reports).toHaveLength(1);
    expect(pieces).toHaveBeenCalledTimes(1);

    stats.drawn({ timestamp: every, started: every, steps: 1, step: 1 });
    expect(reports).toHaveLength(2);
    expect(pieces).toHaveBeenCalledTimes(2);
  });

  it('says what draws, and that a frame goes through no passes with no pipeline', () => {
    const { reports, stats } = measured();

    stats.drawn({ timestamp: 0, started: 0, steps: 1, step: 1 });

    expect(reports[0].drawnBy).toEqual({ renderer: 'WebGLRenderer', backend: 'WebGL 2' });
    expect(reports[0].passes).toBeNull();
  });

  it('names the passes a frame goes through as its drawer does, as they are at each report', () => {
    const { drawer } = fakeRenderer(false);
    let passes: string[] | null = ['world', 'copy', 'bloom', 'output'];
    const reports: GameStats[] = [];
    const stats = createFrameStats({
      drawer: { ...drawer, passes: () => passes },
      lighting: LIGHTING,
      scene: new THREE.Scene(),
      pieces: () => ({ pieces: 0, pieceTriangles: 0 }),
      shots: () => 0,
      copies: () => 0,
      report: (each) => reports.push(each),
    });
    const every = STATS.every * 1000;

    stats.drawn({ timestamp: 0, started: 0, steps: 1, step: 1 });
    // The look's bloom turned down to nothing since: its pass no longer runs.
    passes = ['world', 'output'];
    stats.drawn({ timestamp: every, started: every, steps: 1, step: 2 });

    expect(reports.map((report) => report.passes)).toEqual([
      ['world', 'copy', 'bloom', 'output'],
      ['world', 'output'],
    ]);
    stats.dispose();
  });

  it('sums up the frames of the last second: how far apart, how much work, how many steps', () => {
    const { clock, reports, stats } = measured();

    // Ten frames a second, each 4 ms of work and two steps; the first only starts the count.
    for (let frame = 0; frame <= 5; frame++) {
      const at = frame * 100;
      clock.now = at + 4;
      stats.drawn({ timestamp: at, started: at, steps: 2, step: 2 });
    }
    const { frames } = reports.at(-1)!;

    expect(frames.rate).toBeCloseTo(10);
    expect(frames.interval.worst).toBeCloseTo(0.1);
    expect(frames.work.average).toBeCloseTo(0.004);
    expect(frames.stepsPerFrame).toBe(2);
  });

  it("times the laser's rays, and reports the costliest step's since the last report", () => {
    const { clock, reports, stats } = measured();
    const port = stats.metered(idlePort(() => (clock.now += 2)));
    const ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } } as never;
    stats.drawn({ timestamp: 0, started: 0, steps: 0, step: 0 });

    // A step of two rays, then one of a single ray: the first cost more.
    stats.stepBegins();
    port.meet(ray);
    port.meet(ray);
    stats.stepEnded();
    stats.stepBegins();
    port.meet(ray);
    stats.stepEnded();
    stats.drawn({ timestamp: 500, started: clock.now, steps: 2, step: 2 });

    expect(reports.at(-1)!.rays.count).toBe(2);
    expect(reports.at(-1)!.rays.time).toBeCloseTo(0.004);

    // Counted from none again once reported.
    stats.drawn({ timestamp: 1000, started: clock.now, steps: 0, step: 2 });
    expect(reports.at(-1)!.rays).toEqual(NO_RAYS);
  });

  it('times its last cut, and gives back what the port does', () => {
    const { clock, reports, stats } = measured();
    const plain = idlePort(() => (clock.now += 3));
    const port = stats.metered(plain);

    expect(port.slice({}, {} as never)).toBeNull();
    stats.drawn({ timestamp: 0, started: clock.now, steps: 0, step: 0 });

    expect(reports[0].lastCut).toBeCloseTo(0.003);
    expect(port.solid).toBe(plain.solid);
    expect(port.addPiece).toBe(plain.addPiece);
  });

  it('counts the bytes of the models the page has fetched, and of nothing else', () => {
    const { reports, stats } = measured();
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { name: 'https://example.test/assets/characters/alice.glb', decodedBodySize: 1000 },
      { name: 'https://example.test/assets/props/crate.glb?v=3', decodedBodySize: 200 },
      { name: 'https://example.test/assets/sounds/shot.mp3', decodedBodySize: 50 },
    ] as unknown as PerformanceEntryList);

    stats.drawn({ timestamp: 0, started: 0, steps: 0, step: 0 });

    expect(reports[0].modelBytes).toBe(1200);
  });

  it("splits a frame's work into its steps, its views and the renderer's", () => {
    const { clock, reports, stats } = measured();
    stats.drawn({ timestamp: 0, started: 0, steps: 0, step: 0 });

    // Two steps of 1 ms, 3 ms of views, 2 ms in the renderer, and 0.5 ms of the loop's own.
    for (let frame = 1; frame <= 3; frame++) {
      const started = (clock.now = frame * 100);
      for (let step = 0; step < 2; step++) {
        stats.stepBegins();
        clock.now += 1;
        stats.stepEnded();
      }
      clock.now += 0.5;
      stats.syncBegins();
      clock.now += 3;
      stats.syncEnded();
      stats.drawBegins();
      clock.now += 2;
      stats.drawEnded();
      stats.drawn({ timestamp: started, started, steps: 2, step: frame * 2 });
    }
    // The report after the frames: the next one due.
    clock.now = STATS.every * 1000;
    stats.drawn({ timestamp: clock.now, started: clock.now, steps: 0, step: 6 });
    const { frames } = reports.at(-1)!;

    // Three frames of work and one of none.
    expect(frames.parts.rules).toBeCloseTo((0.002 * 3) / 4);
    expect(frames.parts.views).toBeCloseTo((0.003 * 3) / 4);
    expect(frames.parts.submit).toBeCloseTo((0.002 * 3) / 4);
    expect(frames.work.worst).toBeCloseTo(0.0075);
    // No timer on this browser: the GPU's time is not known.
    expect(frames.gpu).toBeNull();
  });

  it('tells a benchmark of every frame: its number, its step, its parts and what it drew', () => {
    const { clock, frames, stats, scene } = measured({ everyFrame: true });
    const light = new THREE.PointLight('#ffffff', 3);
    scene.add(light, new THREE.PointLight('#ffffff', 0));

    stats.drawn({ timestamp: 0, started: 0, steps: 0, step: 0 });
    clock.now = 16;
    stats.stepBegins();
    clock.now += 1;
    stats.stepEnded();
    stats.drawn({ timestamp: 16, started: 16, steps: 1, step: 1 });

    expect(frames).toHaveLength(2);
    // The first has no frame before it.
    expect(frames[0]).toMatchObject({ frame: 0, step: 0, interval: 0 });
    expect(frames[1]).toMatchObject({ frame: 1, step: 1, steps: 1, gpu: null, gpuTimes: [] });
    expect(frames[1].interval).toBeCloseTo(0.016);
    expect(frames[1].rules).toBeCloseTo(0.001);
    expect(frames[1].counts).toEqual({
      drawCalls: 12,
      shadowDraws: 0,
      triangles: 3400,
      geometries: 5,
      textures: 7,
      programs: 3,
      pieces: 2,
      pieceTriangles: 60,
      particles: 0,
      shots: 9,
      lights: 1,
      copies: 7,
    });
    // No view was timed on its own: a frame says nothing of them.
    expect(frames[1]).not.toHaveProperty('viewTimes');
  });

  it('gives a benchmark each frame’s views one by one where they are timed, taken once a frame', () => {
    const taken = vi
      .fn<() => ViewTimes>()
      .mockReturnValueOnce({ drones: 0.00004 })
      .mockReturnValueOnce({ drones: 0.00005, shots: 0.00001 });
    const { frames, stats } = measured({ everyFrame: true, viewTimes: taken });

    stats.drawn({ timestamp: 0, started: 0, steps: 0, step: 0 });
    stats.drawn({ timestamp: 16, started: 16, steps: 1, step: 1 });

    expect(taken).toHaveBeenCalledTimes(2);
    expect(frames.map((frame) => frame.viewTimes)).toEqual([
      { drones: 0.00004 },
      { drones: 0.00005, shots: 0.00001 },
    ]);
  });

  it("gives each of the GPU's answers to the frame it is for, a few frames late", () => {
    const { frames, reports, stats, queries } = measured({ timer: true, everyFrame: true });
    const draw = (frame: number) => {
      stats.drawBegins();
      stats.drawEnded();
      stats.drawn({ timestamp: frame * 16, started: frame * 16, steps: 1, step: frame });
    };

    draw(0);
    draw(1);
    // The first frame's answer comes as the third is drawn.
    queries[0].nanoseconds = 6_000_000;
    draw(2);

    expect(frames[1].gpuTimes).toEqual([]);
    expect(frames[2].gpuTimes).toEqual([{ frame: 0, seconds: 0.006 }]);
    expect(frames[2].gpu).toBeCloseTo(0.006);

    stats.drawn({ timestamp: STATS.every * 1000, started: 0, steps: 0, step: 2 });
    expect(reports.at(-1)!.frames.gpu).toEqual({ average: 0.006, worst: 0.006 });
  });
});

describe('sceneCounts', () => {
  it('counts every copy of what is drawn in copies, and the lights that are on', () => {
    const scene = new THREE.Scene();
    const layer = new THREE.Mesh(
      new THREE.InstancedBufferGeometry(),
      new THREE.MeshBasicMaterial(),
    );
    layer.geometry.instanceCount = 40;
    const sparks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
      16,
    );
    sparks.count = 5;
    const hidden = new THREE.Mesh(
      new THREE.InstancedBufferGeometry(),
      new THREE.MeshBasicMaterial(),
    );
    hidden.geometry.instanceCount = 100;
    hidden.visible = false;
    const dark = new THREE.PointLight('#ffffff', 0);
    const lit = new THREE.PointLight('#ffffff', 2);
    // The level's own lights are deeper in the scene: never counted.
    const level = new THREE.Group().add(new THREE.DirectionalLight('#ffffff', 2));
    scene.add(layer, sparks, hidden, dark, lit, level, new THREE.Mesh());

    expect(sceneCounts(scene)).toEqual({ particles: 45, lights: 1 });
  });

  it('counts what a seat holds, while somebody is in it', () => {
    const scene = new THREE.Scene();
    const sparks = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshBasicMaterial(),
      16,
    );
    const seat = new THREE.Group().add(sparks);
    seat.name = SEAT;
    scene.add(seat);
    expect(sceneCounts(scene)).toEqual({ particles: 16, lights: 0 });

    seat.visible = false;
    expect(sceneCounts(scene)).toEqual({ particles: 0, lights: 0 });
  });
});
