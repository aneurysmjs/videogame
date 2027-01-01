import {
  type Presses,
  pressesOf,
  stillAs,
  withPresses,
} from '@/modules/game/lib/online/playerInput';
import type { PlayerInput } from '@/modules/game/lib/online/protocol';

/**
 * A seat's inputs, waiting for the server's ticks. Inputs arrive in bursts and the server ticks
 * evenly, so each seat keeps a short queue and the server takes one input a tick from it. Pure:
 * `queueInput` as an input arrives, `takeInput` once a tick.
 *
 * - **It holds a cushion of inputs** (`cushion`) that absorbs uneven arrivals, and each seat's
 *   grows to fit its player's link: from 2 (`floor`, 33 ms) up to 6 (`ceiling`, 100 ms). Each run
 *   of ticks that finds nothing waiting makes it one larger. That costs nothing then: the late
 *   inputs arrive on top, and are kept. Each 10 s (`calmFor`) with no such tick makes it one
 *   smaller again, so a steady player keeps the least. Every input held makes her that much later
 *   on everyone else's screen.
 * - **It drains back to its cushion.** Without a rule, each hiccup past the cushion would leave
 *   the queue one longer for the rest of the match, and every input that much later. So once it
 *   has held more than the cushion for half a second (`drainAfter`), the oldest is dropped, one a
 *   tick, until it is back.
 * - **It never holds more than two seconds** (`most`, 120 inputs): a burst past that loses its
 *   oldest at once. The live matches' stalls lasted up to 1.8 s, and what is dropped from one
 *   pulls her page back: a snap, if she turned meanwhile.
 * - **Empty, she waits for her inputs**: the tick does not step her at all, and she is owed it
 *   (`wait`). Stepping her with anything else, her last input again or none, would take her where
 *   her page never put her, and her page, stepping its inputs again from there, would pull her
 *   back: a step or so in the open, metres at a corner, a ledge or a jump. She waits as long as the
 *   queue holds (`waitFor`, two seconds). Past it she stands still: a tab in the background stops
 *   sending, and she would otherwise hang where she was for ever.
 * - **After she waited, it catches up**: two inputs a tick (`catchUp`), and no drain, until it
 *   has been back to its cushion for half a second (`drainAfter`). A connection that stalls for up
 *   to two seconds and then sends everything at once is played out a little fast, rather than
 *   thrown away and her page pulled back. What a stall held back can come in parts, a round trip
 *   apart, so one tick back to the cushion does not end it. Only the ticks she waited (`owed`) are
 *   made up, so from the moment her inputs stopped she never goes further than her speed allows.
 * - **What she was owed and never made up is banked**, six ticks at most (`bankMost`): when a run
 *   of empty ticks grows the cushion, the tick it grew by is one, kept waiting rather than made
 *   up. A crowded queue makes a banked tick up with the input the drain would drop, so she is
 *   stepped by every input her page made, in order, and her page has her where the server has.
 * - **What was pressed on a dropped input moves to the next one** (a jump, a click, a weapon's key,
 *   Q, R, F), so no press is lost that way.
 * - **A `seq` that goes backwards**, or comes again, is ignored and counted.
 *
 * The plan's decisions 44 to 46 and 63 (the API repo's
 * `docs/engineering/two-player-online-multiplayer.md`) set these rules and numbers.
 */
export const INPUT_QUEUE = {
  /** The least cushion, and every seat's first: two inputs, 33 ms. */
  floor: 2,
  /** The most it grows to: six inputs, 100 ms. */
  ceiling: 6,
  /** The most inputs waiting: two seconds. */
  most: 120,
  /** Ticks over the cushion, in a row, before the oldest is dropped: half a second. */
  drainAfter: 30,
  /** Ticks with nothing waiting, in a row, through which she waits unstepped: as long as it holds. */
  waitFor: 120,
  /** Ticks in a row with something waiting after which the cushion is one smaller: 10 s. */
  calmFor: 600,
  /** The most inputs one tick uses while it catches up. */
  catchUp: 2,
  /** The most ticks kept owed past catching up (`banked`): as many as the cushion grows by. */
  bankMost: 6,
} as const;

export interface InputQueue {
  /** Inputs waiting, oldest first. */
  waiting: readonly PlayerInput[];
  /** The newest `seq` taken in, or `null` before the first. */
  newest: number | null;
  /** The input the last tick used, as it used it, or `null` before the first. */
  last: PlayerInput | null;
  /** What was pressed on dropped inputs, owed to the next input used; `null`: nothing. */
  owedPresses: Presses | null;
  /** How many inputs it holds before it drains: from `floor` to `ceiling`. */
  cushion: number;
  /** Ticks in a row that ended with more than the cushion waiting. */
  crowded: number;
  /** Ticks in a row that found nothing waiting. */
  empty: number;
  /** Ticks in a row that found something waiting: at `calmFor`, the cushion shrinks. */
  calm: number;
  /** Ticks she waited, or stood, for want of an input, not made up yet: what catching up uses. */
  owed: number;
  /**
   * Ticks in a row, while she is owed, that used an input and left no more than the cushion
   * waiting. At `drainAfter`, what she is owed is forgotten.
   */
  backFor: number;
  /**
   * Ticks she was owed that catching up never made up: a crowded queue makes them up, one a tick,
   * rather than drop an input. `bankMost` at most.
   */
  banked: number;
  /** Inputs dropped, ever: for the server's log. */
  dropped: number;
  /** Inputs ignored for a `seq` that went backwards or came again, ever: for the server's log. */
  stale: number;
  /** Inputs used past one a tick, catching up, ever: for the server's log. */
  caughtUp: number;
}

export const EMPTY_QUEUE: InputQueue = {
  waiting: [],
  newest: null,
  last: null,
  owedPresses: null,
  cushion: INPUT_QUEUE.floor,
  crowded: 0,
  empty: 0,
  calm: 0,
  owed: 0,
  backFor: 0,
  banked: 0,
  dropped: 0,
  stale: 0,
  caughtUp: 0,
};

/** `queue` with its oldest input dropped, what was pressed on it owed to the next. */
function dropOldest(queue: InputQueue): InputQueue {
  const [oldest, ...rest] = queue.waiting;

  return {
    ...queue,
    waiting: rest,
    owedPresses: pressesOf(withPresses(oldest, queue.owedPresses)),
    dropped: queue.dropped + 1,
  };
}

/** `queue` with `input` arrived: at the back, or ignored if its `seq` is not new. */
export function queueInput(queue: InputQueue, input: PlayerInput): InputQueue {
  if (queue.newest !== null && input.seq <= queue.newest) {
    return { ...queue, stale: queue.stale + 1 };
  }
  const queued = { ...queue, waiting: [...queue.waiting, input], newest: input.seq };

  return queued.waiting.length > INPUT_QUEUE.most ? dropOldest(queued) : queued;
}

/**
 * How a tick's input came: taken from the queue, waited for (she is not stepped), or none (she
 * stands still).
 */
export type InputUse = 'fresh' | 'wait' | 'still';

export interface TakenInput {
  queue: InputQueue;
  /**
   * What the step uses, one after another: one input, or two while it catches up; none while she
   * waits (`wait`: the tick does not step her), or when no input has ever come (`still`: she
   * stands still).
   */
  inputs: readonly PlayerInput[];
  use: InputUse;
}

/** A tick that found nothing waiting. */
function takeNothing(queue: InputQueue): TakenInput {
  const empty = queue.empty + 1;
  const { last } = queue;
  // A run of empty ticks begins: her inputs come unevenly, and the cushion grows by one.
  const cushion =
    last !== null && empty === 1 ? Math.min(INPUT_QUEUE.ceiling, queue.cushion + 1) : queue.cushion;
  // Nothing came: more of what a stall held back may still be on its way.
  const idle = { ...queue, empty, cushion, crowded: 0, calm: 0, backFor: 0 };
  if (last === null) {
    return { queue: idle, inputs: [], use: 'still' };
  }
  // Waited or stood, the tick is hers: made up when her inputs come.
  const owing = { ...idle, owed: Math.min(INPUT_QUEUE.most, idle.owed + 1) };
  if (empty <= INPUT_QUEUE.waitFor) {
    return { queue: owing, inputs: [], use: 'wait' };
  }

  return {
    queue: owing,
    inputs: [stillAs(last)],
    use: 'still',
  };
}

/** `queue` with its oldest input used: carrying what was pressed before it and owed to it. */
function useNext(queue: InputQueue): { queue: InputQueue; input: PlayerInput } {
  const [next, ...rest] = queue.waiting;
  const input = withPresses(next, queue.owedPresses);

  return { queue: { ...queue, waiting: rest, last: input, owedPresses: null, empty: 0 }, input };
}

/** Whether it may use one more input this tick, to catch up. */
function catchesUp(queue: InputQueue, used: number): boolean {
  return used < INPUT_QUEUE.catchUp && queue.owed > 0 && queue.waiting.length > queue.cushion;
}

/** The inputs for this tick, and the queue after it. */
export function takeInput(queue: InputQueue): TakenInput {
  if (queue.waiting.length === 0) {
    return takeNothing(queue);
  }
  let used = useNext(queue);
  const inputs = [used.input];
  while (catchesUp(used.queue, inputs.length)) {
    const owing = used.queue;
    used = useNext({ ...owing, owed: owing.owed - 1, caughtUp: owing.caughtUp + 1 });
    inputs.push(used.input);
  }
  const taken = used.queue;
  const back = taken.waiting.length <= taken.cushion;
  const backFor = back && taken.owed > 0 ? taken.backFor + 1 : 0;
  // Back to its cushion for half a second, she is caught up: what she waited is made up, or kept
  // in the bank.
  const forgets = backFor >= INPUT_QUEUE.drainAfter;
  const calm = taken.calm + 1;
  const shrinks = calm >= INPUT_QUEUE.calmFor && taken.cushion > INPUT_QUEUE.floor;
  const settled: InputQueue = {
    ...taken,
    owed: forgets ? 0 : taken.owed,
    banked: forgets ? Math.min(INPUT_QUEUE.bankMost, taken.banked + taken.owed) : taken.banked,
    backFor: forgets ? 0 : backFor,
    cushion: shrinks ? taken.cushion - 1 : taken.cushion,
    calm: shrinks ? 0 : calm,
  };
  if (back || settled.owed > 0) {
    return { queue: { ...settled, crowded: 0 }, inputs, use: 'fresh' };
  }
  const crowded = settled.crowded + 1;
  if (crowded <= INPUT_QUEUE.drainAfter) {
    return { queue: { ...settled, crowded }, inputs, use: 'fresh' };
  }
  if (settled.banked > 0) {
    // A tick she waited and was never made up: made up now, with the input the drain would drop.
    const paid = useNext({
      ...settled,
      crowded,
      banked: settled.banked - 1,
      caughtUp: settled.caughtUp + 1,
    });

    return { queue: paid.queue, inputs: [...inputs, paid.input], use: 'fresh' };
  }

  return { queue: dropOldest({ ...settled, crowded }), inputs, use: 'fresh' };
}
