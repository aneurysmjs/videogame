// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startTickLoop } from './loop';

/** A loop of 10 ms ticks on a clock the test moves, and what it did. */
function looped() {
  vi.useFakeTimers();
  let clock = 0;
  const ticks: number[] = [];
  const dropped: number[] = [];
  const loop = startTickLoop({
    step: 10,
    catchUp: 5,
    now: () => clock,
    tick: (lateness) => ticks.push(lateness),
    dropped: (count) => dropped.push(count),
  });

  return {
    loop,
    ticks,
    dropped,
    /** Time passes, and the loop's timer fires as it comes due. */
    pass: (ms: number) => {
      for (let passed = 0; passed < ms; passed++) {
        clock += 1;
        vi.advanceTimersByTime(1);
      }
    },
    /** The process is busy for `ms`: a timer due meanwhile fires only after, and late. */
    busy: (ms: number) => {
      clock += ms;
      vi.advanceTimersByTime(ms);
    },
  };
}

describe('startTickLoop', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('ticks once a step, on time', () => {
    const { loop, ticks, pass } = looped();
    pass(100);
    loop.stop();

    expect(ticks).toEqual(Array.from({ length: 10 }, () => 0));
  });

  it('catches up the ticks that came due while it was busy, each told how late it ran', () => {
    const { loop, ticks, dropped, pass, busy } = looped();
    pass(10);
    busy(40);
    loop.stop();

    expect(ticks).toEqual([0, 30, 20, 10, 0]);
    expect(dropped).toEqual([]);
  });

  it('runs at most 5 at once, and drops the rest, saying how many', () => {
    const { loop, ticks, dropped, pass, busy } = looped();
    pass(10);
    busy(990);
    loop.stop();

    expect(ticks).toEqual([0, 40, 30, 20, 10, 0]);
    expect(dropped).toEqual([94]);
  });

  it('goes on in step after dropping, without a burst', () => {
    const { loop, ticks, pass, busy } = looped();
    pass(10);
    busy(990);
    ticks.length = 0;
    pass(30);
    loop.stop();

    expect(ticks).toEqual([0, 0, 0]);
  });

  it('stops', () => {
    const { loop, ticks, pass } = looped();
    pass(10);
    loop.stop();
    pass(100);

    expect(ticks).toHaveLength(1);
  });
});
