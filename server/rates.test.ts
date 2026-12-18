// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  countMessage,
  createLateTicks,
  FLOOD,
  isFlooding,
  isLate,
  isShedding,
  join,
  JOINS,
  LOOP_RESOLUTION,
  loopDelayMs,
  NO_MESSAGES,
  type RateWindow,
  recordTick,
  type ReportAllowance,
  REPORTS,
  SHED,
  takeReport,
  ticksDue,
} from './rates';

/** `perSecond` messages a second for `seconds`, from `from`, evenly. */
function sending(perSecond: number, seconds: number, from = 0): RateWindow[] {
  const windows: RateWindow[] = [];
  let windowed = NO_MESSAGES;
  for (let sent = 0; sent < perSecond * seconds; sent++) {
    windowed = countMessage(windowed, from + (sent * 1000) / perSecond, FLOOD);
    windows.push(windowed);
  }

  return windows;
}

describe('flooding', () => {
  it('is more than twice the input rate, 120 a second, held for 2 s', () => {
    expect(FLOOD).toEqual({ window: 1000, rate: 120, held: 2 });
  });

  it('never comes at the input rate, nor at double it', () => {
    expect(sending(60, 30).some((each) => isFlooding(each, FLOOD))).toBe(false);
    expect(sending(120, 30).some((each) => isFlooding(each, FLOOD))).toBe(false);
  });

  it('comes in the second second past double the rate, not the first', () => {
    const windows = sending(150, 3);
    const first = windows.findIndex((each) => isFlooding(each, FLOOD));

    expect(first).toBeGreaterThan(150);
    expect(first).toBeLessThan(300);
  });

  it('does not come of one burst, nor of bursts with a quiet second between them', () => {
    // A stall's backlog, sent at once: 200 in a moment, then the rate again.
    let windowed = NO_MESSAGES;
    for (let sent = 0; sent < 200; sent++) {
      windowed = countMessage(windowed, 5000, FLOOD);
    }
    const after = sending(60, 2, 5500).map((each) => ({ ...each }));
    windowed = after.reduce((last, each) => countMessage(last, each.start, FLOOD), windowed);

    expect(isFlooding(windowed, FLOOD)).toBe(false);
    const apart = [...sending(200, 1, 0), ...sending(200, 1, 2500)];
    expect(apart.some((each) => isFlooding(each, FLOOD))).toBe(false);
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
  /** Which of reports sent at `times` are taken. */
  function taken(times: readonly number[]): boolean[] {
    let allowance: ReportAllowance | null = null;
    return times.map((at) => {
      const take = takeReport(allowance, at, REPORTS);
      allowance = take.allowance;
      return take.taken;
    });
  }

  it('takes one every 5 s, as a page sends them', () => {
    expect(taken([0, 5000, 10_000, 15_000]).every(Boolean)).toBe(true);
  });

  it('takes three a stall let go together, and drops the rest', () => {
    expect(taken([0, 5000, 14_000, 14_001, 14_002, 14_003])).toEqual([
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
    const count = taken(times).filter(Boolean).length;

    // Three in hand, then one a second over the 9.9 s.
    expect(count).toBe(3 + 9);
  });
});
