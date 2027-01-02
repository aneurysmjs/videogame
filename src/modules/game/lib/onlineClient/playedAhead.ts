import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import { length, sub } from '@/modules/game/lib/vec3';

/**
 * What her prediction has played already, so that the server's word of it, a round trip later, is not
 * played again. Pure, and the site's alone.
 *
 * Her page plays what an input causes as it first steps it (a shot, a reload, a charge going on the
 * wall), and keeps a note of each with that input. Each state tells what the server's step caused, and
 * which input it had used by then: an event she played within `PLAYED_AHEAD.inputs` of it is the
 * same one, and is dropped. One she did not play is played, late.
 */

export const PLAYED_AHEAD = {
  /** How many inputs apart her page and the server may have the same event. */
  inputs: 15,
  /**
   * And one of a charge's, told by where the charge is: it arms on the server's clock, not by her
   * inputs, so after a stall the two are further apart. A charge goes on and arms once, and the next
   * one in its place is seconds later.
   */
  placedInputs: 90,
  /** Metres two events of the world's are apart, at most, to be the same one. */
  place: 0.5,
} as const;

/** An event her page played, and the input that caused it. */
export interface PlayedEvent {
  seq: number;
  event: MatchEvent;
}

/** What she has played that the server has not told yet, oldest first. */
export type PlayedAhead = readonly PlayedEvent[];

export const NOTHING_PLAYED: PlayedAhead = [];

/** Whether `event` is the world's, told by where it was made: a charge going on, or arming. */
function isPlaced(event: MatchEvent): boolean {
  return event.kind === 'sound' && event.seat === null;
}

function windowOf(event: MatchEvent): number {
  return isPlaced(event) ? PLAYED_AHEAD.placedInputs : PLAYED_AHEAD.inputs;
}

/** Whether the two are one event, as her page and the server each have it. */
function isSame(a: MatchEvent, b: MatchEvent): boolean {
  if (a.kind !== 'sound' || b.kind !== 'sound') {
    return a.kind === b.kind;
  }

  return (
    a.name === b.name &&
    a.seat === b.seat &&
    (!isPlaced(a) || length(sub(a.at, b.at)) <= PLAYED_AHEAD.place)
  );
}

/** Where in `played` the event nearest `seq` is that is `event`: the older of two as near, or -1. */
function findPlayed(played: PlayedAhead, { seq, event }: PlayedEvent): number {
  let found = -1;
  let nearest = Infinity;
  played.forEach((each, index) => {
    const apart = Math.abs(each.seq - seq);
    if (apart < nearest && apart <= windowOf(event) && isSame(each.event, event)) {
      found = index;
      nearest = apart;
    }
  });

  return found;
}

export interface PlayParams {
  /** The input just stepped, and what it caused. */
  seq: number;
  events: readonly MatchEvent[];
}

export interface PlayedNow {
  played: PlayedAhead;
  /** What of `events` is to be played now. */
  events: readonly MatchEvent[];
}

/**
 * `played` with what an input caused, and what of it to play: all but a charge heard already, which
 * a state set back and which now goes on or arms again.
 */
export function playAhead(played: PlayedAhead, { seq, events }: PlayParams): PlayedNow {
  const fresh = events.filter(
    (event) => !isPlaced(event) || findPlayed(played, { seq, event }) === -1,
  );
  // A loop is said again each step: there is nothing to tell one from the next by.
  const noted = fresh.flatMap((event) => (event.kind === 'loop' ? [] : [{ seq, event }]));

  return { played: noted.length > 0 ? [...played, ...noted] : played, events: fresh };
}

export interface ToldParams {
  /** Her seat: its loops are her prediction's to say. */
  seat: number;
  /** The last of her inputs the server had used when it told these. */
  ack: number | null;
  /** What the server's step caused. */
  events: readonly MatchEvent[];
}

/**
 * `played` without what the server has now told, and what of `events` is still to be played: what
 * her page has not. What is too old to be told any more is let go.
 */
export function tellPlayed(played: PlayedAhead, { seat, ack, events }: ToldParams): PlayedNow {
  const left = [...played];
  const unheard = events.filter((event) => {
    if (event.kind === 'loop' && event.seat === seat) {
      return false;
    }
    const found = ack === null || !isHers(event, seat) ? -1 : findPlayed(left, { seq: ack, event });
    if (found === -1) {
      return true;
    }
    left.splice(found, 1);

    return false;
  });

  return {
    played: ack === null ? left : left.filter(({ seq, event }) => seq >= ack - windowOf(event)),
    events: unheard,
  };
}

/** Whether `event` may be one her page plays: her own, or one told by its place alone. */
function isHers(event: MatchEvent, seat: number): boolean {
  return isPlaced(event) || ('seat' in event && event.seat === seat);
}
