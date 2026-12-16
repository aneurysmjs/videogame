import { describe, expect, it } from 'vitest';
import { CLOSE_CODES, type CloseReason, RESTARTING } from '@/modules/game/lib/online/protocol';
import {
  afterClose,
  type Closed,
  causeOf,
  type Ending,
  offersOf,
  RECONNECT,
  retryDelay,
  type Session,
  startSession,
  ticketEnding,
  TOO_BIG,
  welcomed,
} from '@/modules/game/lib/onlineClient/session';

const DROP = 1006;
/** A session in room AB2345, seated at 1 s. */
const SEATED: Session = welcomed(startSession({ room: null, now: 0 }), {
  room: 'AB2345',
  resume: 'token',
});
const JOINING: Session = startSession({ room: 'AB2345', now: 0 });

function closed(change: Partial<Closed> = {}): Closed {
  return { code: DROP, error: null, hello: 'ticket', leaving: false, now: 1_000, ...change };
}

describe('the wait before trying again', () => {
  it('starts at half a second and doubles to 8 s, a quarter either way at random', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((tries) => retryDelay(tries, 0.5))).toEqual([
      500, 1000, 2000, 4000, 8000, 8000, 8000,
    ]);
    expect(retryDelay(0, 0)).toBe(375);
    expect(retryDelay(4, 0.999_999)).toBeCloseTo(10_000);
  });
});

describe('why a socket closed', () => {
  it('is the server reason for each of its codes', () => {
    for (const [reason, code] of Object.entries(CLOSE_CODES)) {
      expect(causeOf(closed({ code }))).toBe(reason);
    }
  });

  it('is the error sent before the close, when the close code was lost on the way', () => {
    expect(causeOf(closed({ code: DROP, error: 'replaced' }))).toBe('replaced');
  });

  it('is a restart (1012), a frame too big (1009), a leave, or else a drop', () => {
    expect(causeOf(closed({ code: RESTARTING }))).toBe('restarting');
    expect(causeOf(closed({ code: TOO_BIG }))).toBe('too_big');
    expect(causeOf(closed({ code: 1000, leaving: true }))).toBe('left');
    for (const code of [1000, 1001, 1005, 1006, 1011]) {
      expect(causeOf(closed({ code }))).toBe('dropped');
    }
  });
});

/** The ending after a close with `reason`, from a session seated in a room. */
function endingOf(reason: CloseReason, session = SEATED): Ending | null {
  const { next } = afterClose(session, closed({ code: CLOSE_CODES[reason] }), 0.5);
  return next.kind === 'end' ? next.ending : null;
}

describe('a close the server gave a reason for', () => {
  it('ends the session, saying why, for the reasons that never try again by themselves', () => {
    expect(endingOf('bad_message')).toBe('bug');
    expect(endingOf('version_mismatch')).toBe('new_version');
    for (const reason of [
      'room_full',
      'replaced',
      'idle',
      'flooding',
      'too_slow',
      'server_full',
      'room_closed',
      'room_failed',
    ] as const) {
      expect(endingOf(reason)).toBe(reason);
    }
  });

  it('ends on a restart (1012) and a frame too big (1009)', () => {
    expect(afterClose(SEATED, closed({ code: RESTARTING }), 0.5).next).toEqual({
      kind: 'end',
      ending: 'restarted',
    });
    expect(afterClose(SEATED, closed({ code: TOO_BIG }), 0.5).next).toEqual({
      kind: 'end',
      ending: 'bug',
    });
  });

  it('ends quietly once the player left', () => {
    expect(afterClose(SEATED, closed({ code: 1000, leaving: true }), 0.5).next).toEqual({
      kind: 'end',
      ending: 'left',
    });
  });

  it('says a code never joined was not found, and a room played in has gone', () => {
    expect(endingOf('room_not_found', JOINING)).toBe('room_not_found');
    expect(endingOf('room_not_found', SEATED)).toBe('room_gone');
    expect(
      afterClose(SEATED, closed({ code: CLOSE_CODES.room_not_found, hello: 'resume' }), 0.5).next,
    ).toEqual({ kind: 'end', ending: 'room_gone' });
  });

  it('tries a refused ticket once more with a new one, then asks to sign in again', () => {
    const first = afterClose(JOINING, closed({ code: CLOSE_CODES.unauthorized }), 0.5);
    expect(first.next).toEqual({ kind: 'retry', hello: 'ticket', delay: 0 });
    const second = afterClose(first.session, closed({ code: CLOSE_CODES.unauthorized }), 0.5);
    expect(second.next).toEqual({ kind: 'end', ending: 'sign_in' });
  });

  it('joins once with a new ticket when the seat returned to is no longer held', () => {
    const refused = closed({ code: CLOSE_CODES.unauthorized, hello: 'resume' });
    const first = afterClose(SEATED, refused, 0.5);
    expect(first.next).toEqual({ kind: 'retry', hello: 'ticket', delay: 0 });
    expect(afterClose(first.session, refused, 0.5).next).toEqual({ kind: 'end', ending: 'lost' });
  });

  it('tries again when the server heard no hello in time, as after a drop', () => {
    expect(afterClose(JOINING, closed({ code: CLOSE_CODES.auth_timeout }), 0.5).next).toEqual({
      kind: 'retry',
      hello: 'ticket',
      delay: 500,
    });
    expect(
      afterClose(SEATED, closed({ code: CLOSE_CODES.auth_timeout, hello: 'resume' }), 0.5).next,
    ).toEqual({ kind: 'retry', hello: 'resume', delay: 500 });
  });
});

/** Drops one after another, each `delay` after the last: the moves the session makes. */
function dropAfterDrop(first: Session, count: number): string[] {
  let session = first;
  let now = 1_000;
  let hello: Closed['hello'] = first.resume === null ? 'ticket' : 'resume';
  const moves: string[] = [];
  for (let index = 0; index < count; index++) {
    const { session: after, next } = afterClose(session, closed({ now, hello }), 0.5);
    session = after;
    if (next.kind === 'end') {
      moves.push(`end ${next.ending}`);
      break;
    }
    moves.push(`${next.hello} after ${next.delay}`);
    hello = next.hello;
    now += next.delay;
  }

  return moves;
}

describe('a drop', () => {
  it('returns to the seat while it is held, waiting longer each time, then joins once, then is lost', () => {
    expect(dropAfterDrop(SEATED, 12)).toEqual([
      'resume after 500',
      'resume after 1000',
      'resume after 2000',
      'resume after 4000',
      'resume after 8000',
      'resume after 8000',
      // At 24.5 s, another 8 s would be past the seat's 30 s, held from the drop at 1 s.
      'ticket after 0',
      'end lost',
    ]);
  });

  it('holds the seat from the first drop, not from each try', () => {
    const { session } = afterClose(SEATED, closed({ now: 5_000 }), 0.5);
    expect(session.lostAt).toBe(5_000);
    const again = afterClose(session, closed({ now: 9_000, hello: 'resume' }), 0.5);
    expect(again.session.lostAt).toBe(5_000);
  });

  it('starts over once a welcome seats the player again', () => {
    const dropped = afterClose(SEATED, closed(), 0.5).session;
    const back = welcomed(dropped, { room: 'AB2345', resume: 'new' });
    expect(back).toMatchObject({ lostAt: null, tries: 0, resume: 'new', rejoined: false });
  });

  it('before any seat, tries again with a new ticket for as long as it may, then gives up', () => {
    expect(dropAfterDrop(JOINING, 12)).toEqual([
      'ticket after 500',
      'ticket after 1000',
      'ticket after 2000',
      'ticket after 4000',
      'ticket after 8000',
      'ticket after 8000',
      'end unreachable',
    ]);
  });

  it('never sends hellos fast enough to be taken for flooding (30 a minute)', () => {
    const moves = [...dropAfterDrop(SEATED, 40), ...dropAfterDrop(JOINING, 40)];
    expect(moves.filter((move) => !move.startsWith('end')).length).toBeLessThan(30);
  });

  it('reads an error sent before a lost close code as that error, not a drop', () => {
    const next = afterClose(SEATED, closed({ code: DROP, error: 'replaced' }), 0.5).next;
    expect(next).toEqual({ kind: 'end', ending: 'replaced' });
  });

  it('waits out the seat by the clock, with the wait made longer or shorter at random', () => {
    const late = afterClose(
      { ...SEATED, lostAt: 0, tries: 3 },
      closed({ now: RECONNECT.seatHold - 2_000, hello: 'resume' }),
      0.5,
    );
    expect(late.next).toEqual({ kind: 'retry', hello: 'ticket', delay: 0 });
  });
});

describe('a ticket the API would not give', () => {
  it('says why, by the status the API answered', () => {
    expect([503, 403, 400, 401, 500, null].map(ticketEnding)).toEqual([
      'switched_off',
      'no_account',
      'refused_code',
      'sign_in',
      'api_unreachable',
      'api_unreachable',
    ]);
  });
});

describe('what the page offers after an ending', () => {
  it('rejoins a room lost, makes a new one for a room gone, and reloads for a new version', () => {
    expect(offersOf('lost')).toEqual(['rejoin']);
    expect(offersOf('idle')).toEqual(['rejoin']);
    expect(offersOf('too_slow')).toEqual(['rejoin']);
    expect(offersOf('room_not_found')).toEqual(['create']);
    expect(offersOf('restarted')).toEqual(['create']);
    expect(offersOf('room_closed')).toEqual(['create']);
    expect(offersOf('room_failed')).toEqual(['create']);
    expect(offersOf('new_version')).toEqual(['reload']);
  });

  it('never offers to reconnect a game opened elsewhere, nor after a bug or flooding', () => {
    for (const ending of ['replaced', 'bug', 'flooding', 'left'] as const) {
      expect(offersOf(ending)).toEqual([]);
    }
  });
});
