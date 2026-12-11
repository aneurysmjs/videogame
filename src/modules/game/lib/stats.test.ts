import { describe, expect, it } from 'vitest';
import { type FrameSample, frameTimes, recordFrame } from '@/modules/game/lib/stats';

function frame(at: number, changes: Partial<FrameSample> = {}): FrameSample {
  return { at, interval: 1 / 60, work: 0.004, steps: 1, ...changes };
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
    });
  });
});
