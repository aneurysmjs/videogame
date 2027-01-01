import type { PlayTicket } from '@/modules/game/infra/play.types';
import { type PlayDestination, requestPlayTicket } from '@/modules/game/infra/playTickets';
import { PLAY_VERSIONS } from '@/modules/game/infra/playVersions';
import type { Loadout } from '@/modules/game/lib/content';
import { asksAnything } from '@/modules/game/lib/online/playerInput';
import {
  type CloseReason,
  encodeMessage,
  type HelloMessage,
  type PlayerInput,
  PROTOCOL_VERSION,
  readClientMessage,
  readServerMessage,
  type RosterSeat,
  type StateMessage,
  type Versions,
  type WelcomeMessage,
} from '@/modules/game/lib/online/protocol';
import { inputFor, type StepControls } from '@/modules/game/lib/onlineClient/inputs';
import {
  EMPTY_METER,
  type Meter,
  metered,
  type Rate,
  rateAt,
} from '@/modules/game/lib/onlineClient/meter';
import type { Correction } from '@/modules/game/lib/onlineClient/prediction';
import {
  corrected,
  type FrameNote,
  frameDrawn,
  inputSent,
  marked,
  pongHeard,
  REPORT_EVERY,
  REPORT_FLOOR,
  type ReportWindow,
  reportOf,
  socketOpened,
  startReport,
  stateRead,
  visibilityChanged,
} from '@/modules/game/lib/onlineClient/report';
import {
  afterClose,
  type Ending,
  type Hello,
  RECONNECT,
  type Session,
  startSession,
  ticketEnding,
  welcomed,
} from '@/modules/game/lib/onlineClient/session';

/**
 * The page's connection to an online match: a ticket from the API, a socket to the game server
 * the ticket names, the `hello`, and every message after it. When the socket closes it does what
 * the close means (`afterClose`, `lib/onlineClient/session.ts`): back to the seat with its token,
 * a new join with a new ticket, or an end the page shows. The ticket and the token go only in the
 * `hello`: never in the socket's address, nor in a log.
 *
 * It also tells the server what the page saw (`lib/onlineClient/report.ts`): each input says when it
 * was sent, and every 5 s, at each change of visibility and as it leaves, a `report` gives the
 * frames, the time hidden, the inputs, the corrections, "Ahead" and the round trip since the last.
 */

/** How often the page pings, to show the round trip: every 2 s. */
export const PING_EVERY = 2_000;

/** What the connection hears from its socket. */
export interface SocketHandlers {
  onOpen(): void;
  onText(text: string): void;
  onClose(code: number): void;
}

/** A socket, as the connection uses one. */
export interface PlaySocket {
  send(text: string): void;
  /** Close it (with 1000): from here on, its handlers are not called. */
  close(): void;
}

/** Open a socket to `url` that tells `handlers` what happens to it. */
export type OpenSocket = (url: string, handlers: SocketHandlers) => PlaySocket;

/** A browser's WebSocket, as a `PlaySocket`. */
export const openWebSocket: OpenSocket = (url, handlers) => {
  const socket = new WebSocket(url);
  socket.addEventListener('open', () => handlers.onOpen());
  socket.addEventListener('message', (event) => {
    if (typeof event.data === 'string') {
      handlers.onText(event.data);
    }
  });
  socket.addEventListener('close', (event) => handlers.onClose(event.code));

  return {
    send: (text) => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(text);
      }
    },
    close: () => socket.close(1000),
  };
};

/** Where a connection is. */
export type ConnectionStatus =
  /** Asking for a ticket and joining: a room not yet entered, or entered again with a new ticket. */
  | { kind: 'connecting' }
  /** In the room: states are coming. */
  | { kind: 'playing' }
  /** Dropped, and returning to the seat. */
  | { kind: 'reconnecting' }
  /** Over, and why: the page says so and offers what comes next. */
  | { kind: 'ended'; ending: Ending };

/** What the connection tells the page. Called from the socket's events: keep them cheap. */
export interface PlayConnectionEvents {
  /** Seated: the first time, and again on each return or new join. */
  onWelcome?(welcome: WelcomeMessage): void;
  onState?(state: StateMessage): void;
  /** Who sits where, as it changes. */
  onRoster?(seats: (RosterSeat | null)[]): void;
  onStatus?(status: ConnectionStatus): void;
}

/** What the connection measured, for the readout in the corner. */
export interface NetStats {
  /** The last ping's round trip, in ms, or `null` before the first pong. */
  roundTrip: number | null;
  /** States in the last second, and their bytes. */
  states: Rate;
  /** Every message in the last second, and their bytes. */
  received: Rate;
  /** Ms since the last state, or `null` while none has come on this socket. */
  sinceState: number | null;
  /** Frames the page could not read, since it connected: none from a working server. */
  unread: number;
}

/** Whether the page is shown, and where it says when that changes (`visibilitychange`). */
export interface PageVisibility extends EventTarget {
  readonly hidden: boolean;
}

/** What the connection is made with: the browser's own, unless a test gives others. */
export interface PlayConnectionDeps {
  openSocket: OpenSocket;
  requestTicket: typeof requestPlayTicket;
  versions: Versions;
  /** Ms on a clock that only moves forward: the page's (`performance.now`). */
  now: () => number;
  random: () => number;
  /** Where `pagehide` is heard, to leave as the page goes; `null` for nowhere. */
  page: EventTarget | null;
  /** Whether the page is hidden, for the report; `null` for a page always shown. */
  document: PageVisibility | null;
}

export const BROWSER_DEPS: PlayConnectionDeps = {
  openSocket: openWebSocket,
  requestTicket: requestPlayTicket,
  versions: PLAY_VERSIONS,
  now: () => performance.now(),
  random: Math.random,
  page: typeof window === 'undefined' ? null : window,
  document: typeof document === 'undefined' ? null : document,
};

export interface PlayConnectionParams {
  /** The player who asked: tickets are made out to them alone. */
  uid: string;
  /** Make a room on a level, or join one by its code. */
  destination: PlayDestination;
  /** What she asks to play with: what she plays is in `welcome`, which says if it was refused. */
  loadout: Loadout;
  events?: PlayConnectionEvents;
}

export interface PlayConnection {
  /**
   * Send one step's input: dropped while the page is not in the room. What it sent, as the server
   * reads it, or `null` for nothing sent: what the page predicts her by.
   */
  send(controls: StepControls): PlayerInput | null;
  /** Leave the room: the seat is freed at once, and the session ends as `left`. */
  leave(): void;
  stats(): NetStats;
  /** A frame the page drew, and how far ahead her prediction was in it: for the report. */
  noteFrame(frame: FrameNote): void;
  /** A correction a state made of her: for the report, with when it came. */
  noteCorrection(correction: Correction): void;
  /** The player marked a glitch (key G): for the report, with when. */
  noteMark(): void;
  /** Leave, quietly: nothing is told to the page after it. */
  dispose(): void;
}

/** The status an API error answered with, or `null` for none (the network, an abort). */
function statusOf(failure: unknown): number | null {
  const status = (failure as { status?: unknown } | null)?.status;

  return typeof status === 'number' ? status : null;
}

const encoder = new TextEncoder();

/**
 * Join an online match: make a room or join one (`destination`), and stay in it until it ends.
 * Browser-only (WebSocket). Everything it starts is stopped by `dispose()`, which leaves the room.
 */
export function createPlayConnection(
  { uid, destination, loadout, events = {} }: PlayConnectionParams,
  deps: PlayConnectionDeps = BROWSER_DEPS,
): PlayConnection {
  const { now } = deps;
  /** Who hears what happens: the page, until `dispose()`. */
  let heard: PlayConnectionEvents = events;
  let session: Session = startSession({ room: destination.room, now: now() });
  /** Bumped by each socket and each end: what an older one does after it is ignored. */
  let generation = 0;
  let socket: PlaySocket | null = null;
  /** The game server's address, from the last ticket: a return goes to the same one. */
  let url: string | null = null;
  /** What the socket said first, whether it was welcomed, and the `error` it was sent. */
  let hello: Hello = 'ticket';
  let seated = false;
  let error: CloseReason | null = null;
  let leaving = false;
  let ended = false;
  /** The last input's `seq` on this socket: each socket counts from 1. */
  let seq = 0;
  let asking: AbortController | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let reportTimer: ReturnType<typeof setInterval> | undefined;
  /** A report at a change of visibility, waiting for the floor to pass. */
  let soonTimer: ReturnType<typeof setTimeout> | undefined;
  let report: ReportWindow = startReport({ at: now(), hidden: deps.document?.hidden ?? false });
  /** When the last report went, on the page's clock, or `null` before the first. */
  let reportedAt: number | null = null;
  let roundTrip: number | null = null;
  let lastStateAt: number | null = null;
  let states: Meter = EMPTY_METER;
  let received: Meter = EMPTY_METER;
  let unread = 0;

  const tell = (status: ConnectionStatus): void => heard.onStatus?.(status);

  /** Stop the socket in use and its timers, without a word: its events are ignored from now. */
  function drop() {
    generation += 1;
    clearTimeout(retryTimer);
    clearTimeout(silenceTimer);
    clearInterval(pingTimer);
    clearInterval(reportTimer);
    clearTimeout(soonTimer);
    soonTimer = undefined;
    asking?.abort();
    asking = null;
    socket?.close();
    socket = null;
    seated = false;
    lastStateAt = null;
  }

  function end(ending: Ending) {
    drop();
    ended = true;
    deps.page?.removeEventListener('pagehide', leave);
    deps.document?.removeEventListener('visibilitychange', onVisibility);
    tell({ kind: 'ended', ending });
  }

  /**
   * Tell the server what the page saw since the last report: not twice within `REPORT_FLOOR`
   * (`onVisibility` waits it out), unless it is the `last`, as she leaves.
   */
  function sendReport(last = false) {
    const at = now();
    const soon = reportedAt !== null && at - reportedAt < REPORT_FLOOR;
    if (!seated || socket === null || (soon && !last)) {
      return;
    }
    const made = reportOf(report, at);
    report = made.window;
    reportedAt = at;
    socket.send(encodeMessage(made.message));
  }

  /**
   * Hidden or shown: a report then, so the time hidden starts or ends one. Within `REPORT_FLOOR`
   * of the last, it goes when the floor is up, with every change made meanwhile: the server hears
   * of a hide within a second, and never gets more than one report a second to drop.
   */
  function onVisibility() {
    const at = now();
    report = visibilityChanged(report, { at, hidden: deps.document?.hidden ?? false });
    if (reportedAt === null || at - reportedAt >= REPORT_FLOOR) {
      sendReport();
      return;
    }
    if (soonTimer === undefined) {
      const mine = generation;
      soonTimer = setTimeout(
        () => {
          soonTimer = undefined;
          if (mine === generation) {
            sendReport();
          }
        },
        reportedAt + REPORT_FLOOR - at,
      );
    }
  }

  /** The socket closed with `code`: what the session does next. */
  function closed(code: number) {
    const facts = { code, error, hello, leaving, now: now() };
    drop();
    const after = afterClose(session, facts, deps.random());
    session = after.session;
    const { next } = after;
    if (next.kind === 'end') {
      end(next.ending);
      return;
    }
    tell({ kind: next.hello === 'resume' ? 'reconnecting' : 'connecting' });
    retryTimer = setTimeout(() => connect(next.hello), next.delay);
  }

  /** No state for `RECONNECT.silence` (or no welcome): taken as a drop, not waited out. */
  function watch(mine: number) {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      if (mine === generation) {
        closed(1006);
      }
    }, RECONNECT.silence);
  }

  function read(text: string) {
    const at = now();
    const bytes = encoder.encode(text).byteLength;
    received = metered(received, { at, bytes });
    const parsed = readServerMessage(text);
    if (!parsed.ok) {
      if (parsed.reason === 'version_mismatch') {
        end('new_version');
      } else {
        // A frame the page cannot read changes nothing: it is counted for the readout, and the
        // match goes on. A server that sends one has a bug, which its own log shows.
        unread += 1;
      }
      return;
    }
    const { message } = parsed;
    switch (message.t) {
      case 'welcome':
        session = welcomed(session, { room: message.room, resume: message.resume });
        report = socketOpened(report);
        seated = true;
        watch(generation);
        tell({ kind: 'playing' });
        heard.onWelcome?.(message);
        break;
      case 'state':
        lastStateAt = at;
        report = stateRead(report, at);
        states = metered(states, { at, bytes });
        watch(generation);
        heard.onState?.(message);
        break;
      case 'roster':
        heard.onRoster?.(message.seats);
        break;
      case 'pong':
        roundTrip = Math.max(0, at - message.at);
        report = pongHeard(report, roundTrip);
        break;
      case 'error':
        error = message.code;
        break;
    }
  }

  function open(address: string, first: HelloMessage) {
    const mine = generation;
    error = null;
    seq = 0;
    watch(mine);
    socket = deps.openSocket(address, {
      onOpen: () => {
        if (mine === generation) {
          socket?.send(encodeMessage(first));
        }
      },
      onText: (text) => {
        if (mine === generation) {
          read(text);
        }
      },
      onClose: (code) => {
        if (mine === generation) {
          closed(code);
        }
      },
    });
    pingTimer = setInterval(() => {
      if (mine === generation && seated) {
        socket?.send(encodeMessage({ t: 'ping', at: Math.round(now()) }));
      }
    }, PING_EVERY);
    reportTimer = setInterval(() => {
      if (mine === generation) {
        sendReport();
      }
    }, REPORT_EVERY);
  }

  /** A new socket that says `kind` first: with a new ticket, or the seat's token. */
  function connect(kind: Hello) {
    drop();
    hello = kind;
    const base = { t: 'hello' as const, v: PROTOCOL_VERSION, ...deps.versions };
    const { room, resume } = session;
    if (kind === 'resume' && room !== null && resume !== null && url !== null) {
      open(url, { ...base, resume, room });
      return;
    }
    const mine = generation;
    const controller = new AbortController();
    asking = controller;
    const going: PlayDestination = room === null ? destination : { room };
    deps.requestTicket({ uid, destination: going, signal: controller.signal }).then(
      (ticket: PlayTicket) => {
        if (mine !== generation) {
          return;
        }
        asking = null;
        url = ticket.url;
        open(
          ticket.url,
          going.room === null
            ? { ...base, ticket: ticket.ticket, loadout, room: null, level: going.level }
            : { ...base, ticket: ticket.ticket, loadout, room: going.room },
        );
      },
      (failure: unknown) => {
        if (mine !== generation) {
          return;
        }
        // In a match already, a new join that cannot be had loses the connection; before one,
        // the API's answer says why.
        end(session.resume === null ? ticketEnding(statusOf(failure)) : 'lost');
      },
    );
  }

  /** Leave: tell the server, so the seat is freed at once, and end. */
  function leave() {
    if (ended) {
      return;
    }
    leaving = true;
    if (seated) {
      sendReport(true);
      socket?.send(encodeMessage({ t: 'leave' }));
    }
    end('left');
  }

  deps.page?.addEventListener('pagehide', leave);
  deps.document?.addEventListener('visibilitychange', onVisibility);
  tell({ kind: 'connecting' });
  connect('ticket');

  return {
    send(controls) {
      if (!seated || ended || socket === null) {
        return null;
      }
      seq += 1;
      const text = encodeMessage({ t: 'input', ...inputFor(seq, controls), at: Math.round(now()) });
      socket.send(text);
      // Read back from the text, as the server reads it: the page predicts her from the very
      // digits the server will step her with.
      const read = readClientMessage(text);
      if (!read.ok || read.message.t !== 'input') {
        return null;
      }
      const { t: _input, at: _at, ...sent } = read.message;
      report = inputSent(report, {
        seq,
        moving: asksAnything(sent),
        menu: controls.menu === true,
      });

      return sent;
    },

    leave,

    stats() {
      const at = now();
      return {
        roundTrip,
        states: rateAt(states, at),
        received: rateAt(received, at),
        sinceState: lastStateAt === null ? null : at - lastStateAt,
        unread,
      };
    },

    noteFrame(frame) {
      report = frameDrawn(report, frame);
    },

    noteCorrection(correction) {
      report = corrected(report, { correction, at: now() });
    },

    noteMark() {
      report = marked(report, now());
    },

    dispose() {
      heard = {};
      leave();
    },
  };
}
