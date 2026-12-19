// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  type Allowance,
  type BucketRule,
  createLateTicks,
  FLOOD,
  isLate,
  isShedding,
  join,
  JOINS,
  LOOP_RESOLUTION,
  loopDelayMs,
  recordTick,
  REPORTS,
  SHED,
  take,
  ticksDue,
} from './rates';

/** Which of messages sent at `times`, by a new connection, `rule` takes. */
function taken(times: readonly number[], rule: BucketRule): boolean[] {
  let allowance: Allowance | null = null;
  return times.map((at) => {
    const one = take(allowance, at, rule);
    allowance = one.allowance;
    return one.taken;
  });
}

/** The times of `perSecond` messages a second for `seconds`, from `from`, evenly. */
function evenly(perSecond: number, seconds: number, from = 0): number[] {
  return Array.from({ length: perSecond * seconds }, (_, sent) => from + (sent * 1000) / perSecond);
}

/** The times of `count` messages sent at once, at `at`. */
const atOnce = (count: number, at: number): number[] => Array.from({ length: count }, () => at);

describe('flooding', () => {
  it('is 120 messages a second, twice the input rate, with 600 saved for a burst', () => {
    expect(FLOOD).toEqual({ every: 1000 / 120, burst: 600 });
  });

  it('never comes at the input rate, nor at double it', () => {
    expect(taken(evenly(60, 60), FLOOD).every(Boolean)).toBe(true);
    expect(taken(evenly(120, 60), FLOOD).every(Boolean)).toBe(true);
  });

  it('does not come of a stall’s backlog, let go at once or over two seconds', () => {
    // Inputs for 20 s, then nothing for 9.5 s, then its 570 at once and the inputs again.
    const atOnceAfter = [...evenly(60, 20), ...atOnce(570, 29_500), ...evenly(60, 10, 29_500)];
    // A live match's: 2.85 s held, then the 171 and the inputs sent meanwhile, over 2 s (the
    // plan's run B again, closed by the rule before this one).
    const overTwoSeconds = [
      ...evenly(60, 20),
      ...evenly(146, 2, 22_850),
      ...evenly(60, 10, 24_850),
    ];

    expect(taken(atOnceAfter, FLOOD).every(Boolean)).toBe(true);
    expect(taken(overTwoSeconds, FLOOD).every(Boolean)).toBe(true);
  });

  it('comes of more than 10 s of inputs at once, at the 601st', () => {
    expect(taken(atOnce(700, 0), FLOOD).indexOf(false)).toBe(600);
  });

  it('comes of 240 messages a second within 5 s', () => {
    const first = taken(evenly(240, 10), FLOOD).indexOf(false);

    expect(first / 240).toBeGreaterThan(4.9);
    expect(first / 240).toBeLessThan(5.1);
  });
});

describe('joins from one address', () => {
  it('lets 30 a minute through, then refuses until the oldest is a minute old', () => {
    let times: number[] = [];
    for (let at = 0; at < 30; at++) {
      const joined = join(times, at * 1000, JOINS);
      expect(joined.allowed).toBe(true);
      times = joined.times;
    }

    expect(join(times, 30_000, JOINS).allowed).toBe(false);
    expect(join(times, 59_999, JOINS).allowed).toBe(false);
    expect(join(times, 60_001, JOINS).allowed).toBe(true);
  });

  it('keeps only the minute’s, so an address’s memory never grows', () => {
    const joined = join([1, 2, 3], 70_000, JOINS);

    expect(joined.times).toEqual([70_000]);
  });
});

describe('late ticks', () => {
  const step = 1000 / 60;

  it('is a tick run more than one tick after its time', () => {
    expect(isLate(step, step)).toBe(false);
    expect(isLate(step + 0.01, step)).toBe(true);
  });

  it('sheds load while more than 3 of the last 300 ran late, and stops when they age out', () => {
    expect(SHED).toEqual({ ticks: 300, most: 3 });
    const ticks = createLateTicks(SHED.ticks);
    for (let at = 0; at < 3; at++) {
      recordTick(ticks, true);
    }
    expect(isShedding(ticks, SHED)).toBe(false);
    recordTick(ticks, true);
    expect(isShedding(ticks, SHED)).toBe(true);
    for (let at = 0; at < 296; at++) {
      recordTick(ticks, false);
    }
    expect(isShedding(ticks, SHED)).toBe(true);
    recordTick(ticks, false);
    expect(isShedding(ticks, SHED)).toBe(false);
    expect(ticks.count).toBe(3);
  });
});

describe('ticksDue', () => {
  it('counts the ticks whose time has come and that have not run', () => {
    expect(ticksDue({ start: 0, done: 0, now: 16, step: 16.5 })).toBe(0);
    expect(ticksDue({ start: 0, done: 0, now: 16.5, step: 16.5 })).toBe(1);
    expect(ticksDue({ start: 0, done: 3, now: 100, step: 16.5 })).toBe(3);
    expect(ticksDue({ start: 0, done: 9, now: 100, step: 16.5 })).toBe(0);
  });
});

describe('loopDelayMs', () => {
  it('reads an idle loop as no delay, and a late one as how late', () => {
    const ms = 1e6;

    expect(loopDelayMs(LOOP_RESOLUTION * ms)).toBe(0);
    expect(loopDelayMs((LOOP_RESOLUTION - 1) * ms)).toBe(0);
    expect(loopDelayMs((LOOP_RESOLUTION + 4.5) * ms)).toBeCloseTo(4.5);
  });
});

describe('reports from one connection', () => {
  it('takes one every 5 s, as a page sends them', () => {
    expect(taken([0, 5000, 10_000, 15_000], REPORTS).every(Boolean)).toBe(true);
  });

  it('takes three a stall let go together, and drops the rest', () => {
    expect(taken([0, 5000, 14_000, 14_001, 14_002, 14_003], REPORTS)).toEqual([
      true,
      true,
      true,
      true,
      true,
      false,
    ]);
  });

  it('takes about one a second from a page that sends more', () => {
    const times = Array.from({ length: 100 }, (_, n) => n * 100);
    const count = taken(times, REPORTS).filter(Boolean).length;

    // Three in hand, then one a second over the 9.9 s.
    expect(count).toBe(3 + 9);
  });
});
