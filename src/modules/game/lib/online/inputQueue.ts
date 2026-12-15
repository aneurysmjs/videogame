import type { PlayerInput } from '@/modules/game/lib/online/protocol';

/**
 * A seat's inputs, waiting for the server's ticks. Inputs arrive in bursts and the server ticks
 * evenly, so each seat keeps a short queue and the server takes one input a tick from it. Pure:
 * `queueInput` as an input arrives, `takeInput` once a tick.
 *
 * - **It holds one or two** (`cushion`): that small cushion absorbs uneven arrivals.
 * - **It drains back to that.** Without a rule, each hiccup would leave the queue one longer for
 *   the rest of the match, and every input that much later. So once it has held more than the
 *   cushion for half a second (`drainAfter`), the oldest is dropped, one a tick, until it is back.
 * - **It never holds more than 8** (`most`, 133 ms): a burst past that loses its oldest at once.
 * - **A jump on a dropped input moves to the next one**, so no jump is lost that way.
 * - **Empty for a tick**, the last input is used again, without its jump (true only on the step
 *   the key went down). **Empty for 6 ticks** (`stillAfter`, 100 ms), she stands still: a tab in
 *   the background stops sending, and she would otherwise run into a wall for ever.
 * - **A `seq` that goes backwards**, or comes again, is ignored and counted.
 */
export const INPUT_QUEUE = {
  cushion: 2,
  most: 8,
  /** Ticks over the cushion, in a row, before the oldest is dropped: half a second. */
  drainAfter: 30,
  /** Ticks with nothing waiting, in a row, after which she stands still: 100 ms. */
  stillAfter: 6,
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
  /** Ticks in a row that ended with more than the cushion waiting. */
  crowded: number;
  /** Ticks in a row that found nothing waiting. */
  empty: number;
  /** Inputs dropped, ever: for the server's log. */
  dropped: number;
  /** Inputs ignored for a `seq` that went backwards or came again, ever: for the server's log. */
  stale: number;
}

export const EMPTY_QUEUE: InputQueue = {
  waiting: [],
  newest: null,
  last: null,
  owedJump: false,
  crowded: 0,
  empty: 0,
  dropped: 0,
  stale: 0,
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
  /** What the step uses, or `null` when no input has ever come (she stands still). */
  input: PlayerInput | null;
  use: InputUse;
}

/** The input for this tick, and the queue after it. */
export function takeInput(queue: InputQueue): TakenInput {
  const [next, ...rest] = queue.waiting;
  if (next === undefined) {
    const empty = queue.empty + 1;
    const { last } = queue;
    const idle = { ...queue, empty, crowded: 0 };
    if (last === null) {
      return { queue: idle, input: null, use: 'still' };
    }
    if (empty < INPUT_QUEUE.stillAfter) {
      return { queue: idle, input: { ...last, jump: false }, use: 'repeat' };
    }

    return {
      queue: idle,
      input: { ...last, forward: 0, strafe: 0, turn: 0, jump: false },
      use: 'still',
    };
  }

  const input = queue.owedJump ? { ...next, jump: true } : next;
  const taken: InputQueue = {
    ...queue,
    waiting: rest,
    last: input,
    owedJump: false,
    empty: 0,
  };
  if (rest.length <= INPUT_QUEUE.cushion) {
    return { queue: { ...taken, crowded: 0 }, input, use: 'fresh' };
  }
  const crowded = taken.crowded + 1;

  return {
    queue:
      crowded > INPUT_QUEUE.drainAfter ? dropOldest({ ...taken, crowded }) : { ...taken, crowded },
    input,
    use: 'fresh',
  };
}
