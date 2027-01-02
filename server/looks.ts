import type { Held, Look } from '@/modules/game/lib/online/lookBack';
import { TICK_RATE } from '@/modules/game/lib/online/room';

/**
 * How far back a seat's inputs asked to look, for the log: over a minute, and over a whole stay.
 * It is what says whether the half second the server allows (`LOOK_BACK.most`) is enough for the
 * links people really play on.
 *
 * Added to in place, 60 times a second for each seat, so that it makes no garbage.
 */
export interface LookTally {
  /** Inputs judged, and of them those made before the page had drawn a state. */
  inputs: number;
  unseeing: number;
  /** Inputs for which somebody was up where their player was looking back to. */
  withTarget: number;
  /** Inputs held within bounds, by why. */
  held: Record<Held, number>;
  /** The furthest back asked, in ms, or `null` for none. */
  most: number | null;
  /** How many asked each whole ms, the last for all from there on. */
  buckets: Uint32Array;
}

/** The last bucket: two seconds, four times what is allowed. */
const LAST_MS = 2000;

export function newLookTally(): LookTally {
  return {
    inputs: 0,
    unseeing: 0,
    withTarget: 0,
    held: { past: 0, back: 0, ahead: 0 },
    most: null,
    buckets: new Uint32Array(LAST_MS + 1),
  };
}

/** Empty `tally`, to count again. */
export function clearLooks(tally: LookTally): void {
  tally.inputs = 0;
  tally.unseeing = 0;
  tally.withTarget = 0;
  tally.held.past = 0;
  tally.held.back = 0;
  tally.held.ahead = 0;
  tally.most = null;
  tally.buckets.fill(0);
}

/** Add what one input was judged by. */
export function countLook(tally: LookTally, { asked, held, boxes }: Look): void {
  tally.inputs += 1;
  if (asked === null) {
    tally.unseeing += 1;
    return;
  }
  const ms = (asked * 1000) / TICK_RATE;
  tally.withTarget += Number(boxes.length > 0);
  tally.most = tally.most === null ? ms : Math.max(tally.most, ms);
  tally.buckets[Math.min(LAST_MS, Math.max(0, Math.round(ms)))] += 1;
  if (held) {
    tally.held[held] += 1;
  }
}

/** The ms that `share` of the inputs asked for at most, or `null` for none. */
function shareMs({ inputs, unseeing, buckets }: LookTally, share: number): number | null {
  const needed = Math.ceil((inputs - unseeing) * share);
  if (needed === 0) {
    return null;
  }
  let counted = 0;

  return buckets.findIndex((count) => {
    counted += count;
    return counted >= needed;
  });
}

/** A seat's looking back in a line. */
export interface LookFields {
  inputs: number;
  unseeing: number;
  withTarget: number;
  /** How far back they asked to look, in ms: the middle one, 95 in 100, and the furthest. */
  medianMs: number | null;
  p95Ms: number | null;
  mostMs: number | null;
  past: number;
  back: number;
  ahead: number;
}

export function lookFields(tally: LookTally): LookFields {
  return {
    inputs: tally.inputs,
    unseeing: tally.unseeing,
    withTarget: tally.withTarget,
    medianMs: shareMs(tally, 0.5),
    p95Ms: shareMs(tally, 0.95),
    mostMs: tally.most === null ? null : Math.round(tally.most),
    ...tally.held,
  };
}
