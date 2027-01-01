import { describe, expect, it } from 'vitest';
import { TEST_INPUT } from '@/modules/game/lib/fixtures';
import {
  EMPTY_QUEUE,
  INPUT_QUEUE,
  type InputQueue,
  type InputUse,
  queueInput,
  takeInput,
} from '@/modules/game/lib/online/inputQueue';
import { stillAs } from '@/modules/game/lib/online/playerInput';
import type { PlayerInput } from '@/modules/game/lib/online/protocol';

/** Input `seq`: walking forward, unless `change` says otherwise. */
function input(seq: number, change: Partial<PlayerInput> = {}): PlayerInput {
  return { ...TEST_INPUT, seq, forward: 1, yaw: 0.5, ...change };
}

/** `queue` with each of `inputs` arrived, in order. */
function arrive(queue: InputQueue, inputs: readonly PlayerInput[]): InputQueue {
  return inputs.reduce(queueInput, queue);
}

/** What one tick took. */
interface Tick {
  /** The last input it used. */
  seq: number | null;
  jump: boolean;
  use: InputUse;
  /** How many inputs it used: two while it catches up. */
  used: number;
  waiting: number;
  cushion: number;
  /** Inputs dropped so far. */
  dropped: number;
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
    const last = taken.inputs.at(-1);
    ticks.push({
      seq: last?.seq ?? null,
      jump: last?.jump ?? false,
      use: taken.use,
      used: taken.use === 'fresh' ? taken.inputs.length : 0,
      waiting: current.waiting.length,
      cushion: current.cushion,
      dropped: current.dropped,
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

  it('holds a cushion of two without dropping any, and keeps it while nothing comes late', () => {
    const steady = Array.from({ length: 120 }, (_, at) =>
      at === 0 ? inputs(1, 3) : [input(at + 3)],
    );
    const { ticks, queue } = run({ arrivals: steady });

    expect(ticks.every((tick) => tick.waiting === INPUT_QUEUE.floor)).toBe(true);
    expect(ticks.every((tick) => tick.cushion === INPUT_QUEUE.floor)).toBe(true);
    expect(queue.dropped).toBe(0);
  });

  it('drains back to its cushion after half a second over it, one input a tick', () => {
    // Five waiting, then one more each tick: three over the cushion, for good without the rule.
    const arrivals = Array.from({ length: 60 }, (_, at) =>
      at === 0 ? inputs(1, 5) : [input(at + 5)],
    );
    const { ticks, queue } = run({ arrivals });
    const over = ticks.findIndex((tick) => tick.waiting <= INPUT_QUEUE.floor);

    expect(ticks.slice(0, INPUT_QUEUE.drainAfter).every((tick) => tick.waiting === 4)).toBe(true);
    expect(over).toBe(INPUT_QUEUE.drainAfter + 1);
    expect(ticks.slice(over).every((tick) => tick.waiting === INPUT_QUEUE.floor)).toBe(true);
    expect(queue.dropped).toBe(2);
  });

  it('keeps the newest of a burst, and with no stall before it, uses one a tick', () => {
    // More inputs than ticks, as a page sending ahead would send them: nothing is owed to her.
    const burst = INPUT_QUEUE.most + 10;
    const arrivals = Array.from({ length: 300 }, (_, at) =>
      at === 0 ? inputs(1, burst) : [input(at + burst)],
    );
    const { ticks, queue } = run({ arrivals });
    const back = ticks.findIndex((tick) => tick.waiting <= INPUT_QUEUE.floor);

    expect(ticks[0].seq).toBe(11);
    expect(ticks.every((tick) => tick.used === 1)).toBe(true);
    expect(queue.caughtUp).toBe(0);
    // Drained one a tick once it has been crowded half a second.
    expect(back).toBe(INPUT_QUEUE.drainAfter + INPUT_QUEUE.most - 2 - INPUT_QUEUE.floor);
    expect(queue.dropped).toBe(10 + INPUT_QUEUE.most - 1 - INPUT_QUEUE.floor);
  });

  it('never holds more than two seconds', () => {
    const queue = arrive(EMPTY_QUEUE, inputs(1, 1000));

    expect(queue.waiting.map((each) => each.seq)).toEqual(inputs(881, 120).map((each) => each.seq));
    expect(INPUT_QUEUE.most / 60).toBe(2);
    expect(queue.dropped).toBe(880);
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
    // The cushion grows to its ceiling for such a link, within a minute, and stays there.
    expect(ticks[3600].cushion).toBe(INPUT_QUEUE.ceiling);
    // How far behind the newest input the one used is, as the match ends: no worse than once
    // the cushion has grown, in the second minute.
    expect(
      Math.max(...lastMinute.map((tick, at) => lag(tick, ticks.length - 3600 + at))),
    ).toBeLessThanOrEqual(
      Math.max(...ticks.slice(3600, 7200).map((tick, at) => lag(tick, 3600 + at))),
    );
    expect(lastMinute.filter((tick) => tick.use === 'fresh').length).toBeGreaterThan(3400);
  });

  it('carries a jump on a dropped input to the next one', () => {
    const burst = inputs(1, INPUT_QUEUE.most + 1).map((each) =>
      each.seq === 1 ? { ...each, jump: true } : each,
    );
    const capped = arrive(EMPTY_QUEUE, burst);
    const first = takeInput(capped);

    expect(capped.waiting[0].seq).toBe(2);
    expect(first.inputs).toMatchObject([{ seq: 2, jump: true }]);
    expect(takeInput(first.queue).inputs).toMatchObject([{ seq: 3, jump: false }]);

    // Dropped by the drain, after half a second crowded.
    const crowded: InputQueue = {
      ...EMPTY_QUEUE,
      waiting: [input(1), input(2, { jump: true }), input(3), input(4), input(5)],
      newest: 5,
      crowded: INPUT_QUEUE.drainAfter,
    };
    const drained = takeInput(crowded);

    expect(drained.inputs.map((each) => each.seq)).toEqual([1]);
    expect(drained.queue.waiting.map((each) => each.seq)).toEqual([3, 4, 5]);
    expect(takeInput(drained.queue).inputs).toMatchObject([{ seq: 3, jump: true }]);
  });

  it('carries a shot, a weapon key and the rest on dropped inputs to the next one', () => {
    const pressed = { held: true, pressed: true, released: false };
    const released = { held: false, pressed: false, released: true };
    const burst = inputs(1, INPUT_QUEUE.most + 3).map((each) => {
      const change: Record<number, Partial<PlayerInput>> = {
        1: { trigger: pressed, pick: 1 },
        2: { trigger: released, reload: true },
        3: { swap: true, detonate: true },
      };
      return { ...each, ...change[each.seq] };
    });
    const first = takeInput(arrive(EMPTY_QUEUE, burst));

    expect(first.inputs).toMatchObject([
      {
        seq: 4,
        trigger: { held: false, pressed: true, released: true },
        pick: null,
        swap: true,
        reload: true,
        detonate: true,
      },
    ]);
    expect(takeInput(first.queue).inputs).toEqual([burst[4]]);
  });

  it('waits for her inputs on a tick with none: nothing to step her by, and the tick owed', () => {
    const { ticks, queue } = run({ arrivals: [[input(1, { jump: true })], [], []] });

    expect(ticks.map((tick) => [tick.seq, tick.use, tick.used])).toEqual([
      [1, 'fresh', 1],
      [null, 'wait', 0],
      [null, 'wait', 0],
    ]);
    expect(takeInput(queue).inputs).toEqual([]);
    expect(queue.owed).toBe(2);
  });

  it('waits two seconds, as long as it holds, then stands her still, where she looks', () => {
    const quiet = Array.from({ length: INPUT_QUEUE.waitFor + 4 }, (_, at) =>
      at === 0 ? [input(1, { strafe: -1, turn: 1, yaw: 2 })] : [],
    );
    const ran = run({ arrivals: quiet });
    const still = takeInput(ran.queue);
    const uses = ran.ticks.map((tick) => tick.use);

    expect(uses.slice(1, INPUT_QUEUE.waitFor + 1).every((use) => use === 'wait')).toBe(true);
    expect(uses.slice(INPUT_QUEUE.waitFor + 1)).toEqual(['still', 'still', 'still']);
    expect(INPUT_QUEUE.waitFor).toBe(INPUT_QUEUE.most);
    expect(INPUT_QUEUE.waitFor / 60).toBe(2);
    expect(still.inputs).toEqual([stillAs(input(1, { yaw: 2 }))]);

    // And walks on as soon as inputs come again.
    expect(takeInput(queueInput(still.queue, input(2))).use).toBe('fresh');
  });

  it('stands her still before any input has come', () => {
    expect(takeInput(EMPTY_QUEUE)).toMatchObject({ inputs: [], use: 'still' });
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

interface LinkParams {
  ticks: number;
  /** How many ticks late the input sent on `tick` leaves: none unless given. */
  late?: (tick: number) => number;
  /** Inputs already waiting as the first tick runs. */
  lead?: number;
}

/**
 * A page sending one input a tick over a link that keeps their order, as TCP does: an input held
 * holds every one behind it, and they then come together. By tick, what arrived.
 */
function linked({ ticks, late = () => 0, lead = 0 }: LinkParams): PlayerInput[][] {
  const arrivals = Array.from({ length: ticks }, (): PlayerInput[] => []);
  let last = 0;
  for (let seq = 1; seq <= ticks + lead; seq++) {
    const sent = Math.max(0, seq - 1 - lead);
    const at = Math.max(last, sent + late(sent));
    last = at;
    if (at < ticks) {
      arrivals[at].push(input(seq));
    }
  }

  return arrivals;
}

/** Nothing gets through from `from` for `ticks` ticks; then all of it at once. */
function stallAt(from: number, ticks: number): (tick: number) => number {
  return (tick) => (tick >= from && tick < from + ticks ? from + ticks - tick : 0);
}

describe('the input queue’s cushion', () => {
  it('grows by one for each run of ticks with nothing waiting, and keeps the late inputs', () => {
    // Four hiccups, each a tick longer than the last: 1, 2, 3 and 4 ticks.
    const late = (tick: number) => {
      const hiccup = Math.floor(tick / 100);
      const into = tick - hiccup * 100;
      return hiccup >= 1 && hiccup <= 4 && into < hiccup ? hiccup - into : 0;
    };
    const { ticks, queue } = run({ arrivals: linked({ ticks: 600, late }) });

    expect(ticks.filter((tick) => tick.use === 'wait')).toHaveLength(4);
    expect([150, 250, 350, 450].map((at) => ticks[at].cushion)).toEqual([3, 4, 5, 6]);
    // What each hiccup left waiting is kept: it is the cushion now, and none is drained. The tick
    // she waited for each is kept owed, in the bank.
    expect(ticks.at(-1)?.waiting).toBe(4);
    expect(queue.dropped).toBe(0);
    expect(queue.banked).toBe(4);
  });

  it('never grows past 6', () => {
    const late = (tick: number) => (tick % 60 < 10 ? 10 - (tick % 60) : 0);
    const { ticks } = run({ arrivals: linked({ ticks: 3600, late }) });

    expect(Math.max(...ticks.map((tick) => tick.cushion))).toBe(INPUT_QUEUE.ceiling);
    expect(INPUT_QUEUE.ceiling / 60).toBeCloseTo(0.1);
  });

  it('shrinks by one each 10 s with nothing missing, back to 2, draining one input each time', () => {
    const grown: InputQueue = { ...EMPTY_QUEUE, cushion: INPUT_QUEUE.ceiling };
    const { ticks, queue } = run({
      arrivals: linked({ ticks: 60 * 50, lead: INPUT_QUEUE.ceiling }),
      queue: grown,
    });

    expect(INPUT_QUEUE.calmFor / 60).toBe(10);
    expect(ticks[598].cushion).toBe(6);
    expect(ticks[599].cushion).toBe(5);
    expect(ticks[60 * 40 - 1].cushion).toBe(INPUT_QUEUE.floor);
    expect(ticks.at(-1)?.cushion).toBe(INPUT_QUEUE.floor);
    expect(ticks.at(-1)?.waiting).toBe(INPUT_QUEUE.floor);
    expect(queue.dropped).toBe(INPUT_QUEUE.ceiling - INPUT_QUEUE.floor);
  });
});

describe('the input queue after a stall', () => {
  // 50 ticks with nothing through, then 50 inputs at once, on a queue of two.
  const stalled = () => run({ arrivals: linked({ ticks: 400, lead: 2, late: stallAt(120, 50) }) });

  it('makes up each tick she waited, two inputs a tick, and drops none of hers', () => {
    const { ticks, queue } = stalled();
    const waited = ticks.filter((tick) => tick.use === 'wait').length;
    const catching = ticks.filter((tick) => tick.used === 2);

    // The cushion's two went first; then she waited, unstepped, as long as the stall.
    expect(waited).toBe(50 - 2);
    expect(ticks.some((tick) => tick.use === 'still')).toBe(false);
    // Every tick she waited made up, but the one the cushion grew by: kept in it, and banked.
    expect(queue.caughtUp).toBe(waited - 1);
    expect(catching).toHaveLength(waited - 1);
    expect(queue.banked).toBe(1);
    expect(Math.max(...ticks.map((tick) => tick.used))).toBe(INPUT_QUEUE.catchUp);
    expect(queue.dropped).toBe(0);
    expect(ticks.at(-1)?.waiting).toBe(INPUT_QUEUE.floor + 1);
    // Every input sent was used, in order, or is waiting.
    expect(ticks.at(-1)?.seq).toBe(400 + 2 - INPUT_QUEUE.floor - 1);
  });

  it('owes her two seconds at most', () => {
    let queue = arrive(EMPTY_QUEUE, inputs(1, 3));
    for (let tick = 0; tick < 300; tick++) {
      queue = takeInput(queue).queue;
    }

    expect(queue.owed).toBe(INPUT_QUEUE.most);
  });

  it('banks six ticks at most of what she waited, once inputs come back without a flood', () => {
    // A tab hidden for 2 s: it sends nothing, then one a tick again.
    let queue = arrive(EMPTY_QUEUE, inputs(1, 1));
    for (let tick = 0; tick < 120; tick++) {
      queue = takeInput(queue).queue;
    }
    const owed = queue.owed;
    expect(owed).toBeGreaterThan(INPUT_QUEUE.bankMost);
    // Half a second of inputs one a tick, the queue never past its cushion.
    for (let seq = 2; seq < 2 + INPUT_QUEUE.drainAfter; seq++) {
      expect(queue.owed).toBe(owed);
      queue = takeInput(arrive(queue, inputs(seq, 1))).queue;
    }
    expect(queue.owed).toBe(0);
    expect(queue.banked).toBe(INPUT_QUEUE.bankMost);

    // A burst later is not caught up, but half a second crowded, the bank makes up six ticks
    // with inputs the drain would drop; then the drain drops the rest, one a tick.
    let seq = 2 + INPUT_QUEUE.drainAfter;
    const arrivals = Array.from({ length: 120 }, (_, at) => {
      const count = at === 0 ? 21 : 1;
      const arrived = inputs(seq, count);
      seq += count;
      return arrived;
    });
    const { ticks, queue: after } = run({ arrivals, queue });
    const paid = ticks.findIndex((tick) => tick.used === 2);

    expect(paid).toBe(INPUT_QUEUE.drainAfter);
    expect(ticks.filter((tick) => tick.used === 2)).toHaveLength(INPUT_QUEUE.bankMost);
    expect(ticks.slice(0, paid + INPUT_QUEUE.bankMost).every((tick) => tick.dropped === 0)).toBe(
      true,
    );
    expect(after.banked).toBe(0);
    // Of the 20 over the flow, the cushion keeps its own, the bank made up six, and the rest went.
    expect(after.waiting).toHaveLength(after.cushion);
    expect(after.dropped).toBe(20 - after.cushion - INPUT_QUEUE.bankMost);
  });

  it('makes up the stall when what it held back comes in parts, a round trip apart', () => {
    const whole = linked({ ticks: 400, lead: 2, late: stallAt(120, 50) });
    // The first input through on its own, and the rest five ticks later, with what was sent
    // meanwhile behind it, in order.
    const [first, ...rest] = whole[170];
    const parts = whole.map((arrived, tick) =>
      tick === 170
        ? [first]
        : tick > 170 && tick < 175
          ? []
          : tick === 175
            ? [...rest, ...whole.slice(171, 176).flat()]
            : arrived,
    );
    const together = run({ arrivals: whole });
    const { ticks, queue } = run({ arrivals: parts });
    const waited = ticks.filter((tick) => tick.use === 'wait').length;

    expect(waited).toBeGreaterThan(together.ticks.filter((tick) => tick.use === 'wait').length);
    // Made up, but one tick for each run of empty ticks, which grew the cushion to keep it: those
    // are banked. None of her inputs is dropped.
    expect(queue.cushion).toBe(INPUT_QUEUE.floor + 2);
    expect(queue.caughtUp).toBe(waited - 2);
    expect(queue.banked).toBe(2);
    expect(queue.dropped).toBe(0);
  });
});
