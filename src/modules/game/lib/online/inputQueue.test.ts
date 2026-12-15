import { describe, expect, it } from 'vitest';
import {
  EMPTY_QUEUE,
  INPUT_QUEUE,
  type InputQueue,
  type InputUse,
  queueInput,
  takeInput,
} from '@/modules/game/lib/online/inputQueue';
import type { PlayerInput } from '@/modules/game/lib/online/protocol';

/** Input `seq`: walking forward, unless `change` says otherwise. */
function input(seq: number, change: Partial<PlayerInput> = {}): PlayerInput {
  return { seq, forward: 1, strafe: 0, turn: 0, jump: false, yaw: 0.5, pointing: null, ...change };
}

/** `queue` with each of `inputs` arrived, in order. */
function arrive(queue: InputQueue, inputs: readonly PlayerInput[]): InputQueue {
  return inputs.reduce(queueInput, queue);
}

/** What one tick took. */
interface Tick {
  seq: number | null;
  jump: boolean;
  use: InputUse;
  waiting: number;
}

interface RunParams {
  /** The inputs arriving before each tick, by tick. */
  arrivals: readonly (readonly PlayerInput[])[];
  queue?: InputQueue;
}

interface Run {
  ticks: Tick[];
  queue: InputQueue;
}

/** Tick after tick: what arrived, then one input taken. */
function run({ arrivals, queue = EMPTY_QUEUE }: RunParams): Run {
  const ticks: Tick[] = [];
  let current = queue;
  for (const arrived of arrivals) {
    current = arrive(current, arrived);
    const taken = takeInput(current);
    current = taken.queue;
    ticks.push({
      seq: taken.input?.seq ?? null,
      jump: taken.input?.jump ?? false,
      use: taken.use,
      waiting: current.waiting.length,
    });
  }

  return { ticks, queue: current };
}

/** `count` inputs from `first` on. */
function inputs(first: number, count: number): PlayerInput[] {
  return Array.from({ length: count }, (_, at) => input(first + at));
}

describe('the input queue', () => {
  it('uses one input a tick, in order', () => {
    const { ticks } = run({ arrivals: [inputs(1, 3), [], []] });

    expect(ticks.map((tick) => [tick.seq, tick.use])).toEqual([
      [1, 'fresh'],
      [2, 'fresh'],
      [3, 'fresh'],
    ]);
  });

  it('holds its cushion of two without dropping any', () => {
    const steady = Array.from({ length: 120 }, (_, at) =>
      at === 0 ? inputs(1, 3) : [input(at + 3)],
    );
    const { ticks, queue } = run({ arrivals: steady });

    expect(ticks.every((tick) => tick.waiting === INPUT_QUEUE.cushion)).toBe(true);
    expect(queue.dropped).toBe(0);
  });

  it('drains back to its cushion after half a second over it, one input a tick', () => {
    // Five waiting, then one more each tick: three over the cushion, for good without the rule.
    const arrivals = Array.from({ length: 60 }, (_, at) =>
      at === 0 ? inputs(1, 5) : [input(at + 5)],
    );
    const { ticks, queue } = run({ arrivals });
    const over = ticks.findIndex((tick) => tick.waiting <= INPUT_QUEUE.cushion);

    expect(ticks.slice(0, INPUT_QUEUE.drainAfter).every((tick) => tick.waiting === 4)).toBe(true);
    expect(over).toBe(INPUT_QUEUE.drainAfter + 1);
    expect(ticks.slice(over).every((tick) => tick.waiting === INPUT_QUEUE.cushion)).toBe(true);
    expect(queue.dropped).toBe(2);
  });

  it('keeps the newest 8 of a burst, and is back to its cushion within a second', () => {
    const arrivals = Array.from({ length: 60 }, (_, at) =>
      at === 0 ? inputs(1, 20) : [input(at + 20)],
    );
    const { ticks, queue } = run({ arrivals });

    expect(ticks[0].seq).toBe(13);
    expect(ticks.findIndex((tick) => tick.waiting <= INPUT_QUEUE.cushion)).toBeLessThan(60);
    expect(ticks.at(-1)?.waiting).toBe(INPUT_QUEUE.cushion);
    expect(queue.dropped).toBe(12 + 5);
  });

  it('never holds more than 8', () => {
    const queue = arrive(EMPTY_QUEUE, inputs(1, 1000));

    expect(queue.waiting.map((each) => each.seq)).toEqual([
      993, 994, 995, 996, 997, 998, 999, 1000,
    ]);
    expect(queue.dropped).toBe(992);
  });

  it('does not let a hiccup every few seconds add delay for the rest of the match', () => {
    // 10 minutes at 60 inputs a second, where every 3 s the network holds 10 back and lets them
    // all go on the 11th tick. Without the drain, each hiccup would leave the queue longer.
    let seq = 0;
    const arrivals = Array.from({ length: 60 * 600 }, (_, at) => {
      const phase = at % 180;
      if (phase >= 170) {
        return [];
      }
      const count = phase === 0 && at > 0 ? 11 : 1;
      const arrived = inputs(seq + 1, count);
      seq += count;
      return arrived;
    });
    const { ticks } = run({ arrivals });
    const lastMinute = ticks.slice(-60 * 60);
    const lag = (tick: Tick, at: number) => (tick.seq === null ? 0 : at - tick.seq);

    expect(Math.max(...ticks.map((tick) => tick.waiting))).toBeLessThanOrEqual(INPUT_QUEUE.most);
    // How far behind the newest input the one used is, as the match ends: no worse than early on.
    expect(
      Math.max(...lastMinute.map((tick, at) => lag(tick, ticks.length - 3600 + at))),
    ).toBeLessThanOrEqual(
      Math.max(...ticks.slice(180, 360).map((tick, at) => lag(tick, 180 + at))),
    );
    expect(lastMinute.filter((tick) => tick.use === 'fresh').length).toBeGreaterThan(3400);
  });

  it('carries a jump on a dropped input to the next one', () => {
    const burst = inputs(1, 9).map((each) => (each.seq === 1 ? { ...each, jump: true } : each));
    const capped = arrive(EMPTY_QUEUE, burst);
    const first = takeInput(capped);

    expect(capped.waiting[0].seq).toBe(2);
    expect(first.input).toMatchObject({ seq: 2, jump: true });
    expect(takeInput(first.queue).input).toMatchObject({ seq: 3, jump: false });

    // Dropped by the drain, after half a second crowded.
    const crowded: InputQueue = {
      ...EMPTY_QUEUE,
      waiting: [input(1), input(2, { jump: true }), input(3), input(4), input(5)],
      newest: 5,
      crowded: INPUT_QUEUE.drainAfter,
    };
    const drained = takeInput(crowded);

    expect(drained.input?.seq).toBe(1);
    expect(drained.queue.waiting.map((each) => each.seq)).toEqual([3, 4, 5]);
    expect(takeInput(drained.queue).input).toMatchObject({ seq: 3, jump: true });
  });

  it('uses the last input again for a tick with none, without its jump', () => {
    const { ticks } = run({ arrivals: [[input(1, { jump: true })], [], []] });

    expect(ticks.map((tick) => [tick.seq, tick.jump, tick.use])).toEqual([
      [1, true, 'fresh'],
      [1, false, 'repeat'],
      [1, false, 'repeat'],
    ]);
  });

  it('stands her still after 100 ms with no input, where she looks', () => {
    const quiet = Array.from({ length: 10 }, (_, at) =>
      at === 0 ? [input(1, { strafe: -1, turn: 1, yaw: 2 })] : [],
    );
    const ran = run({ arrivals: quiet });
    const still = takeInput(ran.queue);

    expect(ran.ticks.map((tick) => tick.use)).toEqual([
      'fresh',
      'repeat',
      'repeat',
      'repeat',
      'repeat',
      'repeat',
      'still',
      'still',
      'still',
      'still',
    ]);
    expect(INPUT_QUEUE.stillAfter / 60).toBeCloseTo(0.1);
    expect(still.input).toEqual({ ...input(1), forward: 0, strafe: 0, turn: 0, yaw: 2 });

    // And walks on as soon as inputs come again.
    expect(takeInput(queueInput(still.queue, input(2))).use).toBe('fresh');
  });

  it('stands her still before any input has come', () => {
    expect(takeInput(EMPTY_QUEUE)).toMatchObject({ input: null, use: 'still' });
  });

  it('ignores and counts an input whose seq goes backwards or comes again', () => {
    const queue = arrive(EMPTY_QUEUE, [input(5), input(6)]);
    const back = arrive(queue, [input(4), input(6), input(1)]);

    expect(back.waiting).toBe(queue.waiting);
    expect(back.stale).toBe(3);
    expect(arrive(back, [input(7)]).waiting.map((each) => each.seq)).toEqual([5, 6, 7]);
  });

  it('remembers the newest seq after the queue empties', () => {
    const { queue } = run({ arrivals: [[input(5)], [], [], [], [], [], [], []] });

    expect(queueInput(queue, input(5)).stale).toBe(1);
    expect(queueInput(queue, input(6)).waiting).toHaveLength(1);
  });
});
