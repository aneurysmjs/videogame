import { describe, expect, it } from 'vitest';
import {
  type Beam,
  type BeamContact,
  beamEnd,
  beamSwing,
  castBeam,
  type Cut,
  type CutFace,
  type CutTarget,
  facesCut,
  LASER,
  LASER_OFF,
  type Stroke,
  sweepBeams,
  switchLaser,
  traceStroke,
} from '@/modules/game/lib/laser';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import { dot, sub } from '@/modules/game/lib/vec3';

const DT = 1 / 60;
const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const open: Colliders = { halfExtent: 30, blocks: [] };
const walled: Colliders = {
  halfExtent: 30,
  blocks: [{ min: vec(-1, 0, -6), max: vec(1, 3, -5) }],
};
const chest = vec(0, 1.25, 0);
const idle = { toggled: false, held: false };

describe('switchLaser', () => {
  it('is off until asked', () => {
    expect(switchLaser(LASER_OFF, idle, true)).toEqual({ weapon: LASER_OFF, firing: false });
  });

  it('fires while the button is held, and stops when it is let go', () => {
    const held = switchLaser(LASER_OFF, { toggled: false, held: true }, true);

    expect(held.firing).toBe(true);
    expect(switchLaser(held.weapon, idle, true).firing).toBe(false);
  });

  it('stays on after the key, until the key is pressed again', () => {
    const on = switchLaser(LASER_OFF, { toggled: true, held: false }, true);
    const still = switchLaser(on.weapon, idle, true);
    const off = switchLaser(still.weapon, { toggled: true, held: false }, true);

    expect(on.firing).toBe(true);
    expect(still.firing).toBe(true);
    expect(off.firing).toBe(false);
  });

  it('switches off for a holder who is not ready, and stays off afterwards', () => {
    const on = switchLaser(LASER_OFF, { toggled: true, held: false }, true);
    const down = switchLaser(on.weapon, { toggled: false, held: true }, false);

    expect(down.firing).toBe(false);
    expect(switchLaser(down.weapon, idle, true).firing).toBe(false);
  });

  it('returns the same weapon when nothing changes', () => {
    expect(switchLaser(LASER_OFF, { toggled: false, held: true }, true).weapon).toBe(LASER_OFF);
  });
});

describe('castBeam', () => {
  it('reaches as far as its range over open ground', () => {
    const beam = castBeam({ origin: chest, target: vec(0, 1.25, -5) }, open);

    expect(beam?.direction).toEqual(vec(0, 0, -1));
    expect(beam?.length).toBe(LASER.range);
    expect(beam?.blocked).toBe(false);
  });

  it('stops at the first block', () => {
    const beam = castBeam({ origin: chest, target: vec(0, 1.25, -10) }, walled);

    expect(beam?.length).toBeCloseTo(5);
    expect(beam?.blocked).toBe(true);
    expect(beamEnd(beam as Beam).z).toBeCloseTo(-5);
  });

  it('stops at the floor', () => {
    const beam = castBeam({ origin: chest, target: vec(0, 0, -2.5) }, open) as Beam;

    expect(beamEnd(beam).y).toBeCloseTo(0);
    expect(beamEnd(beam).z).toBeCloseTo(-2.5);
    expect(beam.blocked).toBe(true);
  });

  it('is nothing for a shot that points nowhere', () => {
    expect(castBeam({ origin: chest, target: chest }, open)).toBeNull();
  });
});

describe('beamSwing', () => {
  const toward = (x: number) =>
    castBeam({ origin: chest, target: vec(x, 1.25, -10) }, open) as Beam;

  it('is the angle the beam turned, per second', () => {
    // From straight ahead to 45° to the side, in a tenth of a second.
    expect(beamSwing(toward(0), toward(10), 0.1)).toBeCloseTo(Math.PI / 4 / 0.1);
    // A sixtieth of a second, and a turn too small for a cosine to tell from none.
    expect(beamSwing(toward(0), toward(0.0001), 1 / 60)).toBeCloseTo(0.0006, 6);
  });

  it('is nothing for a beam that holds still', () => {
    expect(beamSwing(toward(3), toward(3), 1 / 60)).toBe(0);
  });

  it('is nothing for a beam that has only just come on, or is off', () => {
    expect(beamSwing(null, toward(3), 1 / 60)).toBe(0);
    expect(beamSwing(toward(3), null, 1 / 60)).toBe(0);
  });
});

describe('sweepBeams', () => {
  const aimedAt = (x: number) =>
    castBeam({ origin: chest, target: vec(x, 1.25, -10) }, open) as Beam;

  it('is just the beam itself when it has only now been switched on, or has not moved', () => {
    const beam = aimedAt(0);

    expect(sweepBeams({ from: null, to: beam, level: open })).toEqual([beam]);
    expect(sweepBeams({ from: beam, to: beam, level: open })).toEqual([beam]);
  });

  it('fills in a fast swing, so nothing narrow between the two beams is skipped', () => {
    const beams = sweepBeams({ from: aimedAt(-0.5), to: aimedAt(0.5), level: open });
    const ends = beams.map((beam) => beamEnd(beam));

    expect(beams.at(-1)).toEqual(aimedAt(0.5));
    expect(beams.length).toBeGreaterThan(4);
    for (let i = 1; i < ends.length; i++) {
      expect(Math.hypot(ends[i].x - ends[i - 1].x, ends[i].z - ends[i - 1].z)).toBeLessThan(0.4);
    }
  });

  it('never checks more than a set number of places', () => {
    expect(sweepBeams({ from: aimedAt(-10), to: aimedAt(10), level: open })).toHaveLength(
      LASER.maxSweepSteps,
    );
  });

  it('casts each place in between against the level', () => {
    // Swinging across the wall: the beams in between stop at it.
    const from = castBeam({ origin: chest, target: vec(-3, 1.25, -10) }, walled) as Beam;
    const to = castBeam({ origin: chest, target: vec(3, 1.25, -10) }, walled) as Beam;
    const beams = sweepBeams({ from, to, level: walled });

    expect(from.blocked || to.blocked).toBe(false);
    expect(beams.some((beam) => beam.blocked)).toBe(true);
  });
});

describe('traceStroke', () => {
  const robot: CutTarget = { kind: 'enemy', id: 2 };
  const shard: CutTarget = { kind: 'fragment', id: 7 };
  const along = vec(0, 0, -1);
  const up = vec(0, 1, 0);
  const touch = (point: Vec3, target: CutTarget = robot): BeamContact => ({
    target,
    point,
    direction: along,
    up,
  });

  /** The beam crossing the target through these points, one a step, then leaving it. */
  function draw(points: Vec3[]) {
    let stroke: Stroke | null = null;

    for (const point of points) {
      const traced = traceStroke(stroke, touch(point), DT);
      expect(traced.cut).toBeNull();
      stroke = traced.stroke;
    }

    return traceStroke(stroke, null, DT);
  }

  it('starts following where the beam first touches something', () => {
    const { stroke, cut } = traceStroke(null, touch(vec(0.2, 1, 0.4)), DT);

    expect(cut).toBeNull();
    expect(stroke).toMatchObject({ target: robot, entry: vec(0.2, 1, 0.4), time: 0 });
  });

  it('cuts level when the beam sweeps sideways across the target', () => {
    const { cut, stroke } = draw([vec(-0.3, 1, 0.4), vec(0, 1, 0.45), vec(0.3, 1, 0.4)]);

    expect(stroke).toBeNull();
    expect(cut?.target).toEqual(robot);
    expect(Math.abs(cut?.normal.y ?? 0)).toBeCloseTo(1);
    expect(cut?.sweep.x).toBeCloseTo(1);
    // At the height the beam was at, as far across as it went: from where it came onto the
    // target to where it left it.
    expect(cut?.point).toEqual(vec(0.3, 1, 0.4));
    expect(cut?.from).toEqual(vec(-0.3, 1, 0.4));
  });

  it('cuts upright when the beam sweeps down the target', () => {
    const { cut } = draw([vec(0.1, 1.4, 0.3), vec(0.1, 0.9, 0.45), vec(0.1, 0.4, 0.4)]);

    expect(Math.abs(cut?.normal.x ?? 0)).toBeCloseTo(1);
    expect(cut?.normal.y).toBeCloseTo(0);
  });

  it('cuts on the slant the beam was drawn at', () => {
    const { cut } = draw([vec(-0.3, 0.6, 0.4), vec(0.3, 1.2, 0.4)]);

    // The plane holds the beam, and both ends of the line that was drawn.
    expect(dot(cut?.normal as Vec3, along)).toBeCloseTo(0);
    expect(dot(cut?.normal as Vec3, sub(vec(-0.3, 0.6, 0.4), cut?.point as Vec3))).toBeCloseTo(0);
    expect(Math.abs(cut?.normal.x ?? 0)).toBeCloseTo(Math.SQRT1_2);
  });

  it('cuts nothing when the beam only brushes past', () => {
    expect(draw([vec(0.4, 1, 0.2)]).cut).toBeNull();
    expect(draw([vec(0.4, 1, 0.2), vec(0.42, 1, 0.2)]).cut).toBeNull();
  });

  it('does not count travel along the beam as a sweep', () => {
    // The point of contact moves deeper along the beam: the target moved, the aim did not.
    expect(draw([vec(0, 1, 0.4), vec(0, 1, 0.1)]).cut).toBeNull();
  });

  it('burns through on a slant when the beam is held still', () => {
    let stroke: Stroke | null = null;
    let steps = 0;
    let cut = null;

    while (!cut && steps < 100) {
      ({ stroke, cut } = traceStroke(stroke, touch(vec(0, 1, 0.4)), DT));
      steps++;
    }

    expect(steps * DT).toBeGreaterThanOrEqual(LASER.burnTime);
    expect(steps * DT).toBeLessThan(LASER.burnTime + 3 * DT);
    expect(stroke).toBeNull();
    expect(cut?.sweep).toEqual(vec(0, 0, 0));
    // The plane holds the beam, and leans by the resting slant.
    expect(dot(cut?.normal as Vec3, along)).toBeCloseTo(0);
    expect(Math.abs(cut?.normal.y ?? 0)).toBeCloseTo(Math.cos(LASER.restingSlant));
  });

  it('cuts along the sweep so far when the beam has been on the target long enough', () => {
    let stroke: Stroke | null = null;
    let cut = null;

    for (let step = 0; !cut && step < 100; step++) {
      ({ stroke, cut } = traceStroke(stroke, touch(vec(-0.3 + step * 0.01, 1, 0.4)), DT));
    }

    expect(Math.abs(cut?.normal.y ?? 0)).toBeCloseTo(1);
  });

  it('finishes one target and starts on the next when the beam moves between them', () => {
    const first = traceStroke(null, touch(vec(-0.3, 1, 0.4)), DT);
    const second = traceStroke(first.stroke, touch(vec(0.3, 1, 0.4)), DT);
    const moved = traceStroke(second.stroke, touch(vec(0, 0.2, 0), shard), DT);

    expect(moved.cut?.target).toEqual(robot);
    expect(moved.stroke).toMatchObject({ target: shard, entry: vec(0, 0.2, 0) });
  });

  it('holds a beam pointing straight down too', () => {
    let stroke: Stroke | null = null;
    let cut = null;

    for (let step = 0; !cut && step < 100; step++) {
      ({ stroke, cut } = traceStroke(
        stroke,
        { target: robot, point: vec(0, 1.5, 0), direction: vec(0, -1, 0), up },
        DT,
      ));
    }

    expect(Math.hypot(cut?.normal.x ?? 0, cut?.normal.y ?? 0, cut?.normal.z ?? 0)).toBeCloseTo(1);
    expect(cut?.normal.y).toBeCloseTo(0);
  });

  it('does nothing with no stroke and no contact', () => {
    expect(traceStroke(null, null, DT)).toEqual({ stroke: null, cut: null });
  });
});

describe('facesCut', () => {
  /**
   * A face of a level cut, seen from above: a rectangle from `x0` to `x1` across, from z -0.2
   * to 0.2 down the beam, at height 1; with a hole if asked.
   */
  const face = (x0: number, x1: number, hole?: [number, number]): CutFace => ({
    rings: [
      [x0, 1, -0.2, x1, 1, -0.2, x1, 1, 0.2, x0, 1, 0.2],
      ...(hole ? [[hole[0], 1, -0.1, hole[0], 1, 0.1, hole[1], 1, 0.1, hole[1], 1, -0.1]] : []),
    ],
  });
  /** Two legs cut level at the knee, and an arm beside them: three faces in a row. */
  const faces = [face(-0.5, -0.3), face(-0.2, 0), face(0.3, 0.6)];
  /** A beam down -z, swept along x from `from` to `to` across the front of the faces. */
  const swept = (from: number, to: number): Cut => ({
    target: { kind: 'enemy', id: 1 },
    point: vec(to, 1, 0.2),
    normal: vec(0, 1, 0),
    direction: vec(0, 0, -1),
    sweep: vec(Math.sign(to - from), 0, 0),
    from: vec(from, 1, 0.2),
  });

  it('cuts every face the beam swept right across', () => {
    expect(facesCut(swept(-0.6, 0.7), faces)).toEqual([true, true, true]);
    expect(facesCut(swept(0.7, -0.6), faces)).toEqual([true, true, true]);
  });

  it('cuts only the faces whose middle the beam swept over, and the one it ended in', () => {
    // Across the first leg, ending in the air before the second.
    expect(facesCut(swept(-0.6, -0.25), faces)).toEqual([true, false, false]);
    // Over the second leg's middle and out the other side.
    expect(facesCut(swept(-0.15, 0.1), faces)).toEqual([false, true, false]);
    // Into the arm from the right, stopping short of its middle: the face it ended in.
    expect(facesCut(swept(0.7, 0.5), faces)).toEqual([false, false, true]);
  });

  it('cuts the face a beam held still burned into, and nothing beside it', () => {
    const held: Cut = { ...swept(0.4, 0.4), sweep: vec(0, 0, 0) };

    expect(facesCut(held, faces)).toEqual([false, false, true]);
  });

  it('cuts the face nearest where the beam ended when that is in none: a beam along an edge', () => {
    const held: Cut = { ...swept(0.2, 0.2), sweep: vec(0, 0, 0) };

    expect(facesCut(held, faces)).toEqual([false, false, true]);
  });

  it('knows a hole from its face: a beam ending in it cuts the nearest face round it', () => {
    const ring = [face(-1, 1, [-0.3, 0.3]), face(2, 3)];
    const held: Cut = { ...swept(0, 0), point: vec(0, 1, 0.05), sweep: vec(0, 0, 0) };

    expect(facesCut(held, ring)).toEqual([true, false]);
  });

  it('cuts nothing of no faces', () => {
    expect(facesCut(swept(-0.6, 0.7), [])).toEqual([]);
  });
});
