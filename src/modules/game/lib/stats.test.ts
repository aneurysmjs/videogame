import { describe, expect, it } from 'vitest';
import type { LaserPort, SolidHit, SolidOf, SolidRay } from '@/modules/game/lib/cuttables';
import type { CutPiece } from '@/modules/game/lib/fragments';
import type { Cut } from '@/modules/game/lib/laser';
import {
  addRay,
  costlier,
  type FrameSample,
  frameTimes,
  type LaserMeter,
  meterLaser,
  NO_RAYS,
  recordFrame,
  shotsInFlight,
} from '@/modules/game/lib/stats';
import { UP } from '@/modules/game/lib/vec3';

function frame(at: number, changes: Partial<FrameSample> = {}): FrameSample {
  return {
    at,
    interval: 1 / 60,
    work: 0.004,
    steps: 1,
    rules: 0.001,
    views: 0.002,
    submit: 0.001,
    gpu: null,
    ...changes,
  };
}

describe('recordFrame', () => {
  it('keeps the frames of the last second, the new one last', () => {
    const frames = [frame(0), frame(0.5), frame(0.9)];

    expect(recordFrame(frames, frame(1.2)).map((kept) => kept.at)).toEqual([0.5, 0.9, 1.2]);
  });

  it('keeps another span when told to', () => {
    expect(recordFrame([frame(0), frame(0.5)], frame(0.6), 0.2)).toEqual([frame(0.5), frame(0.6)]);
  });

  it('does not change the frames it was given', () => {
    const frames = [frame(0)];

    recordFrame(frames, frame(2));

    expect(frames).toEqual([frame(0)]);
  });
});

describe('frameTimes', () => {
  it('gives the rate, the average and worst frame and work, and steps per frame', () => {
    const times = frameTimes([
      frame(0, { interval: 0.01, work: 0.002, steps: 1 }),
      frame(0.01, { interval: 0.03, work: 0.006, steps: 2 }),
    ]);

    expect(times.rate).toBeCloseTo(50);
    expect(times.interval.average).toBeCloseTo(0.02);
    expect(times.interval.worst).toBeCloseTo(0.03);
    expect(times.work.average).toBeCloseTo(0.004);
    expect(times.work.worst).toBeCloseTo(0.006);
    expect(times.stepsPerFrame).toBe(1.5);
  });

  it('is all zeros before the first frame', () => {
    expect(frameTimes([])).toEqual({
      rate: 0,
      interval: { average: 0, worst: 0 },
      work: { average: 0, worst: 0 },
      stepsPerFrame: 0,
      parts: { rules: 0, views: 0, submit: 0 },
      gpu: null,
    });
  });

  it("averages the three parts of the loop's work", () => {
    const { parts } = frameTimes([
      frame(0, { rules: 0.001, views: 0.004, submit: 0.002 }),
      frame(0.01, { rules: 0.003, views: 0.002, submit: 0.002 }),
    ]);

    expect(parts.rules).toBeCloseTo(0.002);
    expect(parts.views).toBeCloseTo(0.003);
    expect(parts.submit).toBeCloseTo(0.002);
  });

  it("sums up the GPU's time over the frames it answered in, and has none without an answer", () => {
    const times = frameTimes([frame(0, { gpu: 0.004 }), frame(0.01), frame(0.02, { gpu: 0.008 })]);

    expect(times.gpu?.average).toBeCloseTo(0.006);
    expect(times.gpu?.worst).toBeCloseTo(0.008);
    expect(frameTimes([frame(0), frame(0.01)]).gpu).toBeNull();
  });
});

describe('shotsInFlight', () => {
  it("counts everyone's: her guns', the enemies' bolts, the drones', rockets and grenades", () => {
    const flight = (count: number) => ({
      projectiles: Array.from({ length: count }, () => ({}) as never),
      impacts: [],
      nextId: 1,
    });

    expect(
      shotsInFlight({
        shots: { gun: { ...flight(2), tracers: [] }, rifle: { ...flight(1), tracers: [] } },
        bolts: { soldier: flight(3), runner: flight(0) },
        droneShots: { sentinel: flight(4) },
        rockets: { flying: [{} as never], nextId: 2 },
        grenades: { flying: [{} as never, {} as never], nextId: 3 },
      }),
    ).toBe(13);
  });
});

describe('addRay and costlier', () => {
  it('adds up the rays of a step', () => {
    expect(addRay(addRay(NO_RAYS, 0.002), 0.003)).toEqual({ count: 2, time: 0.005 });
  });

  it('keeps the step that took longer, or cast more on a tie', () => {
    const slow = { count: 2, time: 0.008 };
    const many = { count: 9, time: 0.004 };

    expect(costlier(many, slow)).toBe(slow);
    expect(costlier(slow, many)).toBe(slow);
    expect(costlier({ count: 3, time: 0 }, NO_RAYS)).toEqual({ count: 3, time: 0 });
  });
});

/** A port metered on a clock only its rays and cuts move, and what it reported. */
interface MeteredPort {
  port: LaserPort<string, CutPiece>;
  rays: number[];
  cuts: number[];
}

const ROBOT: SolidOf<string> = { target: { kind: 'enemy', id: 1 }, solid: 'robot' };
const HIT: SolidHit<string> = { ...ROBOT, distance: 2, point: { x: 0, y: 1, z: 0 } };
const CUT: Cut = {
  target: ROBOT.target,
  point: HIT.point,
  normal: UP,
  direction: { x: 0, y: 0, z: 1 },
  sweep: UP,
  from: HIT.point,
};

/** A ray at `solids`, along +z. */
function rayAt(solids: SolidOf<string>[]): SolidRay<string> {
  return {
    origin: { x: 0, y: 1, z: -2 },
    direction: { x: 0, y: 0, z: 1 },
    near: 0,
    far: 10,
    solids,
  };
}

describe('meterLaser', () => {
  /** A port whose rays take 2 ms and cuts 9 ms. */
  function meteredPort(): MeteredPort {
    let clock = 0;
    const rays: number[] = [];
    const cuts: number[] = [];
    const port: LaserPort<string, CutPiece> = {
      solid: (target) => (target.kind === 'enemy' ? 'robot' : null),
      meet: (ray) => {
        clock += 0.002;
        return ray.solids.length > 0 ? HIT : null;
      },
      contact: (hit, direction) => ({ target: hit.target, point: hit.point, direction, up: UP }),
      slice: () => {
        clock += 0.009;
        return null;
      },
      addPiece: () => {},
    };
    const meter: LaserMeter = {
      now: () => clock,
      ray: (seconds) => rays.push(seconds),
      cut: (seconds) => cuts.push(seconds),
    };

    return { port: meterLaser(port, meter), rays, cuts };
  }

  it('times each ray and cut, and gives back what the port gave', () => {
    const { port, rays, cuts } = meteredPort();

    expect(port.meet(rayAt([ROBOT]))).toBe(HIT);
    expect(port.meet(rayAt([]))).toBeNull();
    expect(port.slice('robot', CUT)).toBeNull();

    expect(rays.map((seconds) => seconds.toFixed(3))).toEqual(['0.002', '0.002']);
    expect(cuts.map((seconds) => seconds.toFixed(3))).toEqual(['0.009']);
  });

  it('passes the rest through as it is', () => {
    const { port, rays, cuts } = meteredPort();

    expect(port.contact(HIT, UP)).toEqual({
      target: ROBOT.target,
      point: HIT.point,
      direction: UP,
      up: UP,
    });
    expect([rays, cuts]).toEqual([[], []]);
  });
});
