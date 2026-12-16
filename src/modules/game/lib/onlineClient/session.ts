import { CLOSE_CODES, type CloseReason, RESTARTING } from '@/modules/game/lib/online/protocol';

/**
 * A player's session in an online match, across every socket it takes: what the page does when
 * one closes. Pure: the connection (`infra/playConnection.ts`) opens the sockets, runs the timers
 * and asks for tickets, and asks this what each close means.
 *
 * - **A close the server gave a reason for** ends the session, with that reason's ending, but for
 *   the few that are worth one more try: a ticket refused (`unauthorized`) is tried once more with
 *   a new one, and a seat gone while returning to it is joined again, once, with a new ticket.
 * - **A drop** (no reason: the network, a refusal before the upgrade, a server that crashed)
 *   returns to the seat with the `resume` token, waiting longer each time with a little
 *   randomness, while the seat is held. Then it joins the room once more with a new ticket, at a
 *   spawn, and failing that says the connection is lost.
 * - **Before the first `welcome`** there is no seat to return to: a drop tries again with a new
 *   ticket, for as long as `reach`, then says the server cannot be reached.
 *
 * Every automatic path is bounded, so a page never sends `hello`s fast enough to be closed for
 * `flooding` (30 a minute from one address).
 */
export const RECONNECT = {
  /** How long the server keeps a dropped player's seat, in ms: the time to return to it. */
  seatHold: 30_000,
  /** The wait before the first try again, in ms; each try after doubles it. */
  firstDelay: 500,
  /** The longest wait between two tries, in ms. */
  longestDelay: 8_000,
  /** How much each wait is made longer or shorter at random: a quarter either way. */
  jitter: 0.25,
  /** How long the first join keeps trying to reach the server, in ms. */
  reach: 30_000,
  /** How long an open connection may go without a state before it counts as dropped, in ms. */
  silence: 10_000,
  /** How long without a state before the page shows the connection is struggling, in ms. */
  quiet: 1_000,
} as const;

/**
 * The wait before try `tries` (0 for the first) in ms: 0.5 s, doubling to at most 8 s, a quarter
 * longer or shorter at random. `random` is in [0, 1), as `Math.random` gives.
 */
export function retryDelay(tries: number, random: number): number {
  const base = Math.min(RECONNECT.longestDelay, RECONNECT.firstDelay * 2 ** tries);

  return base * (1 - RECONNECT.jitter + 2 * RECONNECT.jitter * random);
}

/** What a socket said first: a ticket (to make or join a room), or the token for a seat held. */
export type Hello = 'ticket' | 'resume';

/** How a session ends: what the page says, and what it offers next. */
export type Ending =
  /** The player left (Leave, or the page went). */
  | 'left'
  /** A bug: `bad_message`, a frame too big (1009), or an answer the page cannot read. */
  | 'bug'
  /** A ticket was refused twice: the player should sign in again. */
  | 'sign_in'
  /** The server runs another version of the game (`version_mismatch`): a reload fixes it. */
  | 'new_version'
  /** No room has the code joined. */
  | 'room_not_found'
  /** The room played in is gone: the server forgot it, or it emptied while she was away. */
  | 'room_gone'
  | 'room_full'
  /** The game was opened somewhere else, which plays now. Never reconnected by itself. */
  | 'replaced'
  | 'idle'
  | 'flooding'
  | 'too_slow'
  | 'server_full'
  /** The room reached its age limit. */
  | 'room_closed'
  /** The match hit an error on the server. */
  | 'room_failed'
  /** The server restarted (1012): every room went with it. */
  | 'restarted'
  /** Dropped, and neither the seat nor a new join could be had. */
  | 'lost'
  /** The first join never reached the server. */
  | 'unreachable'
  /** The API said online play is not switched on (503). */
  | 'switched_off'
  /** The API has no account for the player yet (403). */
  | 'no_account'
  /** The API refused the room's code or the level (400). */
  | 'refused_code'
  /** The API could not be reached for a ticket. */
  | 'api_unreachable';

/** A session as its sockets left it. */
export interface Session {
  /** The room's code: the one being joined, or the one a `welcome` gave. `null` to make one. */
  room: string | null;
  /** The token that returns to the seat, from the last `welcome`; `null` before the first. */
  resume: string | null;
  /** When the session began, in ms: the first join tries for `reach` from then. */
  startedAt: number;
  /** When the connection was lost, in ms: the seat is held for `seatHold` from then. */
  lostAt: number | null;
  /** Tries since the last `welcome`: each waits longer. */
  tries: number;
  /** Whether a ticket was refused (`unauthorized`) since the last `welcome`. */
  refused: boolean;
  /** Whether the one join with a new ticket, once the seat was gone, was made. */
  rejoined: boolean;
}

export interface StartSessionParams {
  /** The room to join, or `null` to make one. */
  room: string | null;
  now: number;
}

export function startSession({ room, now }: StartSessionParams): Session {
  return {
    room,
    resume: null,
    startedAt: now,
    lostAt: null,
    tries: 0,
    refused: false,
    rejoined: false,
  };
}

export interface WelcomedParams {
  room: string;
  resume: string;
}

/** `session` once a `welcome` seated it: connected, with a fresh token, and no tries owed. */
export function welcomed(session: Session, { room, resume }: WelcomedParams): Session {
  return { ...session, room, resume, lostAt: null, tries: 0, refused: false, rejoined: false };
}

/** What closed, as the page saw it. */
export interface Closed {
  /** The close event's code: 1006 for a drop, or the page giving up on a silent connection. */
  code: number;
  /** The `error` message the server sent before closing, if one came. */
  error: CloseReason | null;
  /** What the closed socket said first. */
  hello: Hello;
  /** The page had sent `leave`. */
  leaving: boolean;
  now: number;
}

/** Why a socket closed, as its code and the `error` before it say. */
export type CloseCause = CloseReason | 'left' | 'restarting' | 'too_big' | 'dropped';

const REASONS = new Map<number, CloseReason>(
  Object.entries(CLOSE_CODES).map(([reason, code]) => [code, reason as CloseReason]),
);

/** A frame over 2 KB, closed by the server's socket before it is read: WebSocket's "too big". */
export const TOO_BIG = 1009;

/**
 * Why a socket closed. The `error` before the close says it when one came, since a close code can
 * be lost on the way (1006); then the code; anything else is a drop.
 */
export function causeOf({ code, error, leaving }: Closed): CloseCause {
  if (leaving) {
    return 'left';
  }
  if (error !== null) {
    return error;
  }
  if (code === RESTARTING) {
    return 'restarting';
  }
  if (code === TOO_BIG) {
    return 'too_big';
  }

  return REASONS.get(code) ?? 'dropped';
}

/** What the page does next: try again after `delay` ms, saying `hello` first, or end. */
export type Next = Retry | End;

export interface Retry {
  kind: 'retry';
  hello: Hello;
  delay: number;
}

export interface End {
  kind: 'end';
  ending: Ending;
}

/** What a session does after a close, and the session it leaves. */
export interface AfterClose {
  session: Session;
  next: Next;
}

const end = (session: Session, ending: Ending): AfterClose => ({
  session,
  next: { kind: 'end', ending },
});

/** The one join with a new ticket once the seat is gone, or the end when it was made. */
function rejoin(session: Session): AfterClose {
  return session.rejoined
    ? end(session, 'lost')
    : {
        session: { ...session, rejoined: true },
        next: { kind: 'retry', hello: 'ticket', delay: 0 },
      };
}

/** After a drop: back to the seat while it is held, then one new join; before a seat, again. */
function afterDrop(session: Session, closed: Closed, random: number): AfterClose {
  const delay = retryDelay(session.tries, random);
  const tried = { ...session, tries: session.tries + 1 };
  if (session.resume === null) {
    return closed.now + delay < session.startedAt + RECONNECT.reach
      ? { session: tried, next: { kind: 'retry', hello: 'ticket', delay } }
      : end(session, 'unreachable');
  }
  if (closed.hello === 'ticket' && session.rejoined) {
    // The new join, made once the seat was gone, dropped too.
    return end(session, 'lost');
  }
  const lostAt = session.lostAt ?? closed.now;
  if (closed.now + delay < lostAt + RECONNECT.seatHold) {
    return { session: { ...tried, lostAt }, next: { kind: 'retry', hello: 'resume', delay } };
  }

  return rejoin({ ...session, lostAt });
}

/**
 * What a session does after a socket closed (`closed`), with `random` in [0, 1) for the wait.
 * Every close code has its rule; the plan's table "Why the server closed" is the reference.
 */
export function afterClose(session: Session, closed: Closed, random: number): AfterClose {
  const cause = causeOf(closed);
  switch (cause) {
    case 'dropped':
    case 'auth_timeout':
      // The server heard no `hello` in time: as a drop, the same `hello` again.
      return afterDrop(session, closed, random);
    case 'unauthorized':
      if (closed.hello === 'resume') {
        // The token is no longer the seat's: it was given up, so join again, once.
        return rejoin(session);
      }
      return session.refused
        ? end(session, 'sign_in')
        : {
            session: { ...session, refused: true },
            next: { kind: 'retry', hello: 'ticket', delay: 0 },
          };
    case 'room_not_found':
      // A room this session was in has gone; a code never joined was mistyped.
      return end(session, session.resume === null ? 'room_not_found' : 'room_gone');
    case 'left':
      return end(session, 'left');
    case 'restarting':
      return end(session, 'restarted');
    case 'too_big':
    case 'bad_message':
      return end(session, 'bug');
    case 'version_mismatch':
      return end(session, 'new_version');
    case 'room_full':
    case 'replaced':
    case 'idle':
    case 'flooding':
    case 'too_slow':
    case 'server_full':
    case 'room_closed':
    case 'room_failed':
      return end(session, cause);
  }
}

/** How a ticket request failed: the API's answer's status, or `null` when it gave none. */
export function ticketEnding(status: number | null): Ending {
  switch (status) {
    case 503:
      return 'switched_off';
    case 403:
      return 'no_account';
    case 400:
      return 'refused_code';
    case 401:
      return 'sign_in';
    default:
      return 'api_unreachable';
  }
}

/**
 * What the page offers after an ending, besides going back to the lobby: to join the room again
 * (`rejoin`), to try the same again (`try_again`), to make a new room (`create`), or to reload the
 * page (`reload`). None after leaving, or where trying again cannot help.
 */
export type Offer = 'rejoin' | 'try_again' | 'create' | 'reload';

const OFFERS: Record<Ending, readonly Offer[]> = {
  left: [],
  bug: [],
  sign_in: [],
  new_version: ['reload'],
  room_not_found: ['create'],
  room_gone: ['create'],
  room_full: ['create'],
  replaced: [],
  idle: ['rejoin'],
  flooding: [],
  too_slow: ['rejoin'],
  server_full: ['try_again'],
  room_closed: ['create'],
  room_failed: ['create'],
  restarted: ['create'],
  lost: ['rejoin'],
  unreachable: ['try_again'],
  switched_off: [],
  no_account: ['reload'],
  refused_code: [],
  api_unreachable: ['try_again'],
};

export function offersOf(ending: Ending): readonly Offer[] {
  return OFFERS[ending];
}
