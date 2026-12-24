import type * as THREE from 'three';
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest';
import {
  createFrameStats,
  type FrameStats,
  type PiecesHeld,
} from '@/modules/game/engine/frameStats';
import type { LaserPort } from '@/modules/game/lib/cuttables';
import type { CutPiece } from '@/modules/game/lib/fragments';
import { type GameStats, NO_RAYS, STATS } from '@/modules/game/lib/stats';

/** What the renderer counted in its last frame, and holds on the GPU. */
const COUNTED = {
  render: { calls: 12, triangles: 3400 },
  memory: { geometries: 5, textures: 7 },
};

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
  stats: FrameStats;
  pieces: Mock<() => PiecesHeld>;
}

/** Frame stats on a clock the test moves, reporting into a list. */
function measured(): Measured {
  const clock: Clock = { now: 0 };
  vi.spyOn(performance, 'now').mockImplementation(() => clock.now);
  const reports: GameStats[] = [];
  const pieces = vi.fn<() => PiecesHeld>(() => ({ pieces: 2, pieceTriangles: 60 }));
  const stats = createFrameStats({
    renderer: { info: COUNTED } as unknown as THREE.WebGLRenderer,
    pieces,
    report: (each) => reports.push(each),
  });

  return { clock, reports, stats, pieces };
}

describe('createFrameStats', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports what the renderer counts and the pieces held, at once and then every so often', () => {
    const { reports, stats, pieces } = measured();
    const every = STATS.every * 1000;

    stats.drawn({ timestamp: 0, started: 0, steps: 1 });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      drawCalls: 12,
      triangles: 3400,
      geometries: 5,
      textures: 7,
      pieces: 2,
      pieceTriangles: 60,
      lastCut: null,
      rays: NO_RAYS,
    });

    // Frames go by, and nothing more is said until it is time.
    for (let at = 100; at < every; at += 100) {
      stats.drawn({ timestamp: at, started: at, steps: 1 });
    }
    expect(reports).toHaveLength(1);
    expect(pieces).toHaveBeenCalledTimes(1);

    stats.drawn({ timestamp: every, started: every, steps: 1 });
    expect(reports).toHaveLength(2);
    expect(pieces).toHaveBeenCalledTimes(2);
  });

  it('sums up the frames of the last second: how far apart, how much work, how many steps', () => {
    const { clock, reports, stats } = measured();

    // Ten frames a second, each 4 ms of work and two steps; the first only starts the count.
    for (let frame = 0; frame <= 5; frame++) {
      const at = frame * 100;
      clock.now = at + 4;
      stats.drawn({ timestamp: at, started: at, steps: 2 });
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
    stats.drawn({ timestamp: 0, started: 0, steps: 0 });

    // A step of two rays, then one of a single ray: the first cost more.
    stats.stepBegins();
    port.meet(ray);
    port.meet(ray);
    stats.stepEnded();
    stats.stepBegins();
    port.meet(ray);
    stats.stepEnded();
    stats.drawn({ timestamp: 500, started: clock.now, steps: 2 });

    expect(reports.at(-1)!.rays.count).toBe(2);
    expect(reports.at(-1)!.rays.time).toBeCloseTo(0.004);

    // Counted from none again once reported.
    stats.drawn({ timestamp: 1000, started: clock.now, steps: 0 });
    expect(reports.at(-1)!.rays).toEqual(NO_RAYS);
  });

  it('times its last cut, and gives back what the port does', () => {
    const { clock, reports, stats } = measured();
    const plain = idlePort(() => (clock.now += 3));
    const port = stats.metered(plain);

    expect(port.slice({}, {} as never)).toBeNull();
    stats.drawn({ timestamp: 0, started: clock.now, steps: 0 });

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

    stats.drawn({ timestamp: 0, started: 0, steps: 0 });

    expect(reports[0].modelBytes).toBe(1200);
  });
});
