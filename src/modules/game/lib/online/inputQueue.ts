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
 *   oldest at once. The live matches' stalls lasted up to 1.7 s, and what is dropped from one
 *   pulls her page back: a snap, if she turned meanwhile.
 * - **After she stood still for want of inputs, it catches up**: two inputs a tick (`catchUp`),
 *   and no drain, until it has been back to its cushion for half a second (`drainAfter`). A
 *   connection that stalls for up to two seconds and then sends everything at once is played out
 *   a little fast, rather than thrown away and her page pulled back. What a stall held back can
 *   come in parts, a round trip apart, so one tick back to the cushion does not end it. Only the
 *   ticks she stood (`owed`) are made up, so from the moment her inputs stopped she never goes
 *   further than her speed allows.
 * - **A jump on a dropped input moves to the next one**, so no jump is lost that way.
 * - **Empty for a tick**, the last input is used again, without its jump (true only on the step
 *   the key went down). **Empty for 6 ticks** (`stillAfter`, 100 ms), she stands still: a tab in
 *   the background stops sending, and she would otherwise run into a wall for ever.
 * - **A `seq` that goes backwards**, or comes again, is ignored and counted.
 *
 * The plan's decisions 44 to 46 (the API repo's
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
  /** Ticks with nothing waiting, in a row, after which she stands still: 100 ms. */
  stillAfter: 6,
  /** Ticks in a row with something waiting after which the cushion is one smaller: 10 s. */
  calmFor: 600,
  /** The most inputs one tick uses while it catches up. */
  catchUp: 2,
} as const;

export interface InputQueue {
  /** Inputs waiting, oldest first. */
  waiting: readonly PlayerInput[];
  /** The newest `seq` taken in, or `null` before the first. */
  newest: number | null;
  /** The input the last tick used, as it used it, or `null` before the first. */
  last: PlayerInput | null;
  /** A jump from a dropped input, owed to the next input used. */
  owedJump: boolean;
  /** How many inputs it holds before it drains: from `floor` to `ceiling`. */
  cushion: number;
  /** Ticks in a row that ended with more than the cushion waiting. */
  crowded: number;
  /** Ticks in a row that found nothing waiting. */
  empty: number;
  /** Ticks in a row that found something waiting: at `calmFor`, the cushion shrinks. */
  calm: number;
  /** Ticks she stood still for want of an input, not made up yet: what catching up may use. */
  owed: number;
  /**
   * Ticks in a row, while she is owed, that used an input and left no more than the cushion
   * waiting. At `drainAfter`, what she is owed is forgotten.
   */
  backFor: number;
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
  owedJump: false,
  cushion: INPUT_QUEUE.floor,
  crowded: 0,
  empty: 0,
  calm: 0,
  owed: 0,
  backFor: 0,
  dropped: 0,
  stale: 0,
  caughtUp: 0,
};

/** `queue` with its oldest input dropped, its jump owed to the next. */
function dropOldest(queue: InputQueue): InputQueue {
  const [oldest, ...rest] = queue.waiting;

  return {
    ...queue,
    waiting: rest,
    owedJump: queue.owedJump || oldest.jump,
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

/** How a tick's input came: taken from the queue, the last one again, or none (stand still). */
export type InputUse = 'fresh' | 'repeat' | 'still';

export interface TakenInput {
  queue: InputQueue;
  /**
   * What the step uses, one after another: one input, or two while it catches up; none when no
   * input has ever come (she stands still).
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
  if (empty < INPUT_QUEUE.stillAfter) {
    return { queue: idle, inputs: [{ ...last, jump: false }], use: 'repeat' };
  }

  return {
    queue: { ...idle, owed: Math.min(INPUT_QUEUE.most, idle.owed + 1) },
    inputs: [{ ...last, forward: 0, strafe: 0, turn: 0, jump: false }],
    use: 'still',
  };
}

/** `queue` with its oldest input used: carrying a jump owed to it. */
function useNext(queue: InputQueue): { queue: InputQueue; input: PlayerInput } {
  const [next, ...rest] = queue.waiting;
  const input = queue.owedJump ? { ...next, jump: true } : next;

  return { queue: { ...queue, waiting: rest, last: input, owedJump: false, empty: 0 }, input };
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
  // Back to its cushion for half a second, she is caught up: what she stood is made up, or past
  // making up.
  const forgets = backFor >= INPUT_QUEUE.drainAfter;
  const calm = taken.calm + 1;
  const shrinks = calm >= INPUT_QUEUE.calmFor && taken.cushion > INPUT_QUEUE.floor;
  const settled: InputQueue = {
    ...taken,
    owed: forgets ? 0 : taken.owed,
    backFor: forgets ? 0 : backFor,
    cushion: shrinks ? taken.cushion - 1 : taken.cushion,
    calm: shrinks ? 0 : calm,
  };
  if (back || settled.owed > 0) {
    return { queue: { ...settled, crowded: 0 }, inputs, use: 'fresh' };
  }
  const crowded = settled.crowded + 1;

  return {
    queue:
      crowded > INPUT_QUEUE.drainAfter
        ? dropOldest({ ...settled, crowded })
        : { ...settled, crowded },
    inputs,
    use: 'fresh',
  };
}
