import type { Box, Vec3 } from '@/modules/game/lib/level';
import { nearerFirst, slide } from '@/modules/game/lib/online/slide';
import { playerBox } from '@/modules/game/lib/physics';

/**
 * Looking back: where the other players were at the moment a player saw when she made an input.
 * Her page draws them a little in the past and says which moment that was, with each input
 * (`PlayerInput.seen`); the room remembers where each player stood over the last ticks
 * (`History`), and works out from the two the box each filled on her screen.
 *
 * - **A moment is held, never refused** (`heldSeen`): no further back than half a second before
 *   the tick it is judged in, no newer than the last tick stepped, and never earlier than the last
 *   one used.
 * - **Where she was is worked out as she was drawn** (`slide`), between the two ticks either side.
 * - **Only whoever was up then, and is up now, can be hit.** A history starts again when its player
 *   does (she comes back, her seat is taken, her numbers break), so nobody is found where she was
 *   before.
 *
 * So far it is worked out and logged, and nobody is hurt by it. The plan is
 * `docs/engineering/combat-between-players.md` in videogame-api.
 */
export const LOOK_BACK = {
  /** The furthest back a moment may be, in ticks: 500 ms at 60 a second. */
  most: 30,
  /** Ticks of a player kept: those, and a little to spare. */
  keep: 32,
} as const;

/** Where a player was after one tick, and whether she was up. */
export interface Stood {
  position: Vec3;
  up: boolean;
}

/** Where a player has been, tick by tick: a tick each, none missing, up to the newest. */
export interface History {
  /** The newest's tick. */
  tick: number;
  /** Oldest first, `LOOK_BACK.keep` at most. */
  stood: readonly Stood[];
}

/** One who has just started, or started again: nowhere before now. */
export const NO_HISTORY: History = { tick: -1, stood: [] };

/** `history` with where she stands after `tick`, the one after its newest. */
export function remembered({ stood }: History, tick: number, now: Stood): History {
  const kept = stood.length >= LOOK_BACK.keep ? stood.slice(1 - LOOK_BACK.keep) : stood;

  return { tick, stood: [...kept, now] };
}

/** Where she was at `seen`, a tick and a part of one, or `null` if her history has no such time. */
export function stoodAt({ tick, stood }: History, seen: number): Stood | null {
  const at = seen - (tick - stood.length + 1);
  const from = stood[Math.floor(at)];
  const to = stood[Math.ceil(at)];
  if (!from || !to) {
    return null;
  }
  const share = at - Math.floor(at);

  return {
    position: slide(from.position, to.position, share).position,
    up: (nearerFirst(share) ? from : to).up,
  };
}

/**
 * Why a moment was not taken as it was sent: further back than is allowed (`past`), before one
 * already used (`back`), or newer than any tick there is (`ahead`).
 */
export type Held = 'past' | 'back' | 'ahead';

export interface HeldSeen {
  /** The moment judged at. */
  seen: number;
  held: Held | null;
}

export interface HeldSeenParams {
  /** The tick being stepped. */
  tick: number;
  /** The last moment used of the same player's, or `null` for none yet. */
  last: number | null;
}

/** `seen` within its bounds in `tick`: the moment it is judged at. */
export function heldSeen(seen: number, { tick, last }: HeldSeenParams): HeldSeen {
  const oldest = tick - LOOK_BACK.most;
  if (seen < oldest) {
    return { seen: Math.max(oldest, last ?? oldest), held: 'past' };
  }
  if (last !== null && seen < last) {
    return { seen: last, held: 'back' };
  }

  return seen > tick - 1 ? { seen: tick - 1, held: 'ahead' } : { seen, held: null };
}

/** Another player's box as she was drawn when an input was made. */
export interface SeenBox {
  seat: number;
  box: Box;
}

/** What one input used was judged by. */
export interface Look {
  /**
   * How far back it asked to look, in ticks, before it was held: from the moment her page drew to
   * the tick the input is used in. `null`: her page had drawn no state yet.
   */
  asked: number | null;
  held: Held | null;
  /** Everyone it could hit, where she saw them: nobody hit by it yet. */
  boxes: readonly SeenBox[];
}

/** Somebody who may be looked back at: who she is, where she has been, and whether she is up now. */
export interface Seeable {
  seat: number;
  history: History;
  up: boolean;
}

export interface LookBackParams extends HeldSeenParams {
  others: readonly Seeable[];
}

export interface LookedBack {
  look: Look;
  /** The last moment used, this one's. */
  last: number | null;
}

const UNSEEING: Look = { asked: null, held: null, boxes: [] };

/** What an input made at `seen` is judged by in `tick`. */
export function lookBack(seen: number | null, { tick, last, others }: LookBackParams): LookedBack {
  if (seen === null) {
    return { look: UNSEEING, last };
  }
  const at = heldSeen(seen, { tick, last });
  const boxes: SeenBox[] = [];
  for (const { seat, history, up } of others) {
    const stood = up ? stoodAt(history, at.seen) : null;
    if (stood?.up) {
      boxes.push({ seat, box: playerBox(stood.position) });
    }
  }

  return { look: { asked: tick - seen, held: at.held, boxes }, last: at.seen };
}
