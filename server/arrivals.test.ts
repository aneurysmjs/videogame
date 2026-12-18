import { describe, expect, it } from 'vitest';
import { type Arrival, ARRIVALS, type Arrivals, inputArrived, NO_ARRIVALS } from './arrivals';

/** A page's clock this far from the server's: they never meet, and need not. */
const OFFSET = 7_654_321;

/** A frame's length at 60 a second, in ms. */
const STEP = 1000 / 60;

interface Sent {
  /** When the page sent it, on its clock less `OFFSET`. */
  sent: number;
  /** When the server read it, on its own. */
  read: number;
}

/** What the server makes of these inputs, each read in turn. */
function arrive(inputs: readonly Sent[], from: Arrivals = NO_ARRIVALS): Arrival[] {
  let arrivals = from;
  return inputs.map(({ sent, read }) => {
    const arrival = inputArrived(arrivals, { sent: sent + OFFSET, read });
    arrivals = arrival.arrivals;
    return arrival;
  });
}

/** A page sending one input a step from `from`, each taking `delay` ms to arrive. */
function steady(from: number, count: number, delay = 40): Sent[] {
  return Array.from({ length: count }, (_, n) => ({
    sent: from + n * STEP,
    read: from + n * STEP + delay,
  }));
}

const most = (arrivals: Arrival[], key: 'held' | 'sendGap' | 'arrivalGap'): number =>
  Math.max(...arrivals.map((arrival) => arrival[key] ?? 0));

describe('how inputs arrived', () => {
  it('holds nothing back on a steady link, whatever the clocks say', () => {
    const arrivals = arrive(steady(0, 600));

    expect(most(arrivals, 'held')).toBeCloseTo(0, 6);
    expect(most(arrivals, 'sendGap')).toBeCloseTo(STEP, 6);
    expect(most(arrivals, 'arrivalGap')).toBeCloseTo(STEP, 6);
    expect(arrivals[0]).toMatchObject({ sendGap: null, arrivalGap: null, held: 0 });
  });

  it('reads a stall on the way up as inputs held, from the stall’s length down to none', () => {
    // The page sends every step; for 800 ms nothing gets through, then all of it at once.
    const before = steady(0, 60);
    const stalled = steady(1000, 48).map(({ sent }) => ({ sent, read: 1800 + 40 }));
    const after = steady(1800, 60);
    const arrivals = arrive([...before, ...stalled, ...after]);
    const held = arrivals.slice(60, 108).map((arrival) => arrival.held);

    expect(held[0]).toBeCloseTo(800, 6);
    // A ramp: each input sent later in the stall was held a step less.
    expect(held.every((each, n) => n === 0 || each < held[n - 1])).toBe(true);
    expect(most(arrivals, 'sendGap')).toBeCloseTo(1000 - 59 * STEP, 6);
    expect(most(arrivals.slice(60), 'sendGap')).toBeLessThan(STEP + 1e-6);
    expect(most(arrivals, 'arrivalGap')).toBeGreaterThan(800);
  });

  it('reads a frozen page as a gap in what it sent, with nothing held', () => {
    // 600 ms with no frame, then the steps the page's clock still runs (15 at most), at once.
    const before = steady(0, 60);
    const burst = Array.from({ length: 15 }, () => ({ sent: 1583, read: 1623 }));
    const after = steady(1600, 60);
    const arrivals = arrive([...before, ...burst, ...after]);

    expect(most(arrivals, 'held')).toBeCloseTo(0, 6);
    expect(arrivals[60].sendGap).toBeCloseTo(1583 - 59 * STEP, 6);
    expect(arrivals[60].arrivalGap).toBeCloseTo(arrivals[60].sendGap ?? 0, 6);
  });

  it('reads a hidden tab the same way: one long gap in what it sent, nothing held', () => {
    const before = steady(0, 60);
    const back = steady(9000, 60);
    const arrivals = arrive([...before, ...back]);

    expect(arrivals[60].sendGap).toBeCloseTo(9000 - 59 * STEP, 6);
    expect(most(arrivals, 'held')).toBeCloseTo(0, 6);
  });

  it('measures held from the quickest of the last minute, not from the first input', () => {
    // The link was slow at first (200 ms), then quick (40 ms) from 10 s on.
    const slow = steady(0, 60, 200);
    const quick = steady(10_000, 60, 40);
    const later = steady(80_000, 60, 200);
    const arrivals = arrive([...slow, ...quick, ...later]);

    expect(arrivals[59].held).toBeCloseTo(0, 6);
    // Held by the quick link's measure, then forgotten a minute after it.
    expect(arrivals[119].held).toBeCloseTo(0, 6);
    expect(arrivals[120].held).toBeCloseTo(0, 6);
    expect(arrivals[0].arrivals.spans).toHaveLength(1);
    expect(arrivals.at(-1)?.arrivals.spans.length).toBeLessThanOrEqual(ARRIVALS.spans);
  });

  it('keeps a minute of spans, at most', () => {
    const arrivals = arrive(
      Array.from({ length: 200 }, (_, n) => ({ sent: n * 1000, read: n * 1000 + 40 })),
    );

    expect(arrivals.at(-1)?.arrivals.spans.length).toBeLessThanOrEqual(ARRIVALS.spans);
  });

  it('reads two clocks drifting apart as almost nothing held in a minute', () => {
    // The page's clock runs 100 parts in a million slow: 6 ms a minute.
    const arrivals = arrive(
      Array.from({ length: 3600 }, (_, n) => ({
        sent: n * STEP * (1 - 1e-4),
        read: n * STEP + 40,
      })),
    );

    expect(most(arrivals, 'held')).toBeLessThan(7);
  });
});
