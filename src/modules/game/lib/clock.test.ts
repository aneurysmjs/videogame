import { describe, expect, it } from 'vitest';
import {
  BEAT,
  beatScale,
  type Clock,
  clampScale,
  MAX_FRAME_TIME,
  START_CLOCK,
  STEP,
  stepOnce,
  tick,
  type TickParams,
} from '@/modules/game/lib/clock';

const FULL_SPEED: Omit<TickParams, 'frameTime'> = { scale: 1, paused: false };

interface RunParams {
  frames: number;
  tick: TickParams;
}

/** The steps run over `frames` frames alike, and the clock after them. */
function run(clock: Clock, { frames, tick: params }: RunParams) {
  let next = clock;
  let steps = 0;
  for (let frame = 0; frame < frames; frame++) {
    const ticked = tick(next, params);
    next = ticked.clock;
    steps += ticked.steps;
  }
  return { clock: next, steps };
}

describe('tick', () => {
  it('runs one step a frame at 60 frames a second, and two at 30', () => {
    expect(run(START_CLOCK, { frames: 60, tick: { ...FULL_SPEED, frameTime: 1 / 60 } }).steps).toBe(
      60,
    );
    expect(run(START_CLOCK, { frames: 30, tick: { ...FULL_SPEED, frameTime: 1 / 30 } }).steps).toBe(
      60,
    );
  });

  it('runs 60 steps for every second of frames at any rate from 4 to 2,000 a second, none lost', () => {
    for (const fps of [
      4, 7, 24, 25, 30, 48, 50, 60, 72, 75, 90, 100, 120, 144, 165, 240, 1000, 2000,
    ]) {
      const ten = run(START_CLOCK, {
        frames: fps * 10,
        tick: { ...FULL_SPEED, frameTime: 1 / fps },
      });

      expect({ fps, steps: ten.steps }).toEqual({ fps, steps: 600 });
    }
  });

  it('runs 15 steps a frame below 4 frames a second: the game slows rather than leap', () => {
    const two = run(START_CLOCK, { frames: 20, tick: { ...FULL_SPEED, frameTime: 1 / 2 } });

    expect(two.steps).toBe(20 * 15);
    expect(MAX_FRAME_TIME / STEP).toBeCloseTo(15);
  });

  it('keeps what is left of a step for the next frame, and draws that far between steps', () => {
    const ticked = tick(START_CLOCK, { ...FULL_SPEED, frameTime: STEP * 1.5 });

    expect(ticked.steps).toBe(1);
    expect(ticked.clock.owed).toBeCloseTo(STEP / 2);
    expect(ticked.alpha).toBeCloseTo(0.5);
  });

  it('at a quarter of the speed, runs a quarter of the steps, each as long as ever', () => {
    const slow = run(START_CLOCK, {
      frames: 240,
      tick: { frameTime: 1 / 60, scale: 0.25, paused: false },
    });

    expect(slow.steps).toBe(60);
    // The animations run as slowly as the rules; the camera does not.
    const frame = tick(START_CLOCK, { frameTime: 1 / 60, scale: 0.25, paused: false });
    expect(frame.elapsed).toBeCloseTo(1 / 240);
    expect(frame.real).toBeCloseTo(1 / 60);
  });

  it('never runs faster than full speed, nor backwards', () => {
    expect(clampScale(4)).toBe(1);
    expect(clampScale(-1)).toBe(0);
    expect(clampScale(Number.NaN)).toBe(1);
    expect(tick(START_CLOCK, { frameTime: 1 / 60, scale: 0, paused: false }).steps).toBe(0);
  });

  it('skips ahead after a stall rather than replay it', () => {
    const ticked = tick(START_CLOCK, { ...FULL_SPEED, frameTime: 5 });

    expect(ticked.steps).toBe(Math.floor(MAX_FRAME_TIME / STEP + 1e-9));
    expect(ticked.real).toBe(MAX_FRAME_TIME);
  });

  it('runs nothing while paused, and owes nothing for the time it was', () => {
    const owing = tick(START_CLOCK, { ...FULL_SPEED, frameTime: STEP / 2 }).clock;
    const paused = run(owing, { frames: 120, tick: { frameTime: 1 / 60, scale: 1, paused: true } });

    expect(paused.steps).toBe(0);
    expect(paused.clock.owed).toBe(owing.owed);
    // Resuming carries on from where it stopped.
    expect(tick(paused.clock, { ...FULL_SPEED, frameTime: STEP / 2 }).steps).toBe(1);
  });
});

describe('stepOnce', () => {
  it('runs exactly one step at the next frame while paused, one step of game time', () => {
    const paused: TickParams = { frameTime: 1 / 60, scale: 1, paused: true };
    const ticked = tick(stepOnce(START_CLOCK), paused);

    expect(ticked.steps).toBe(1);
    expect(ticked.elapsed).toBeCloseTo(STEP);
    expect(ticked.real).toBe(0);
    // And only once.
    expect(tick(ticked.clock, paused).steps).toBe(0);
  });

  it('runs as many as were asked for between two frames', () => {
    const asked = stepOnce(stepOnce(stepOnce(START_CLOCK)));

    expect(tick(asked, { frameTime: 1 / 60, scale: 1, paused: true }).steps).toBe(3);
  });

  it('is dropped while the game runs: it is stepping already', () => {
    const ticked = tick(stepOnce(START_CLOCK), { ...FULL_SPEED, frameTime: 1 / 60 });

    expect(ticked.steps).toBe(1);
    expect(ticked.clock.queued).toBe(0);
  });
});

describe('a beat of slow motion (R7)', () => {
  const tuning = { beatSpeed: 0.35, beatLength: 0.5 };

  it('runs the game at its speed while it holds, then eases back to full by its end', () => {
    const along = Array.from({ length: 51 }, (_, at) => beatScale(at / 100, tuning));

    expect(beatScale(Infinity, tuning)).toBe(1);
    expect(along[0]).toBe(0.35);
    expect(beatScale(tuning.beatLength * BEAT.hold, tuning)).toBe(0.35);
    expect(along.at(-1)).toBe(1);
    // Never faster, then slower again.
    along.slice(1).forEach((scale, at) => expect(scale).toBeGreaterThanOrEqual(along[at]));
  });

  it('is no beat at all at full speed or with no length', () => {
    expect(beatScale(0.1, { ...tuning, beatSpeed: 1 })).toBe(1);
    expect(beatScale(0, { ...tuning, beatLength: 0 })).toBe(1);
  });

  it('slows the steps of the frames it lasts, and only those', () => {
    let clock: Clock = START_CLOCK;
    let beat = 0;
    let steps = 0;
    // A second at 60 frames a second, from a kill.
    for (let frame = 0; frame < 60; frame++) {
      const ticked = tick(clock, {
        frameTime: STEP,
        scale: beatScale(beat, tuning),
        paused: false,
      });
      clock = ticked.clock;
      // On real time: none passes while paused (`tick`).
      beat += ticked.real;
      steps += ticked.steps;
    }

    // Half a second, the first 40% of it at 0.35 and easing back after: some 13 steps fewer.
    expect(steps).toBeGreaterThan(44);
    expect(steps).toBeLessThan(50);
    expect(beatScale(beat, tuning)).toBe(1);
  });
});
