import { getRandomValues, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { monitorEventLoopDelay, performance, PerformanceObserver } from 'node:perf_hooks';
import type { Duplex } from 'node:stream';
import { type RawData, type WebSocket, WebSocketServer } from 'ws';
import type { RapierModule } from '@/modules/game/engine/physicsWorld';
import type { Loadout } from '@/modules/game/lib/content';
import type { InputUse } from '@/modules/game/lib/online/inputQueue';
import { asksAnything } from '@/modules/game/lib/online/playerInput';
import {
  CLOSE_CODES,
  type CloseReason,
  type ClientMessage,
  encodeMessage,
  type HelloMessage,
  type InputMessage,
  MAX_CLIENT_FRAME,
  type PlayerInput,
  readClientMessage,
  type ReportMessage,
  RESTARTING,
  type ResumeHello,
  sameVersions,
  type ServerMessage,
  type Versions,
} from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  dropSeat,
  leaveSeat,
  queueSeatInput,
  returnToSeat,
  type Room,
  type RoomStep,
  rosterOf,
  seatOf,
  type SeatTaken,
  stepRoom,
  type StepRoomParams,
  TICK_RATE,
  takeSeat,
  welcomeOf,
} from '@/modules/game/lib/online/room';
import { freshRoomCode } from '@/modules/game/lib/online/roomCodes';
import type { RoomSetup } from '@/modules/game/lib/online/roomSetup';
import { type Arrivals, inputArrived, NO_ARRIVALS } from './arrivals';
import type { PlayConfig } from './config';
import {
  EMPTY_FOLD,
  type Fold,
  inputRead,
  keptRecent,
  type MinuteFields,
  minuteFields,
  type RecentReport,
  recentFields,
  reportSkipped,
  reportTaken,
  rttTaken,
  stayFields,
  windowFields,
} from './figures';
import type { Log } from './log';
import {
  clearLooks,
  countLook,
  type LookFields,
  lookFields,
  type LookTally,
  newLookTally,
} from './looks';
import { startTickLoop } from './loop';
import {
  type Allowance,
  type BucketRule,
  createLateTicks,
  FLOOD,
  isLate,
  isShedding,
  join,
  type JoinRule,
  JOINS,
  type LateRule,
  LOOP_RESOLUTION,
  loopDelayMs,
  recordTick,
  REPORTS,
  SHED,
  take,
} from './rates';
import { ROOM_SEATS } from './setups';
import { checkTicket, type TicketClaims } from './tickets';
import { createRoomWorlds, type RoomWorlds } from './worlds';

/**
 * The game server: sockets, rooms and the one loop that ticks them all. Every rule of a room is
 * `lib/online/`'s (the room's step, the queue, the codes, the messages and their readers); this is
 * what holds them: the sockets and their limits, the tickets, the timers, the loop, the logs and
 * the health route. A room here is `lib/online/`'s plain data, with the sockets of its seats
 * beside it.
 *
 * - **One loop ticks every room**, each inside its own guard: a room whose step throws is closed
 *   alone with `room_failed`, and the others keep ticking.
 * - **A room's state is encoded once a tick**, and the same bytes go to every seat.
 * - **A room has a physics world for each seat** (`worlds.ts`), in WebAssembly's memory, which
 *   nothing collects: freed with the room, however it ends, and made again for a seat that is.
 * - **It sheds load before it falls behind**: while ticks run late it takes no new rooms
 *   (`server_full`), and matches already playing carry on.
 * - **Every buffer per connection has a ceiling**: a frame (2 KB), the input queue (2 s), what
 *   waits to be sent (1.5 MB, about 6 s of states: past it, states are skipped, and after 5 s of that, `too_slow`).
 * - **It stops cleanly**: `stop()` takes no new sockets and closes every one with 1012.
 * - **It writes what each seat's page saw** (the plan's Phase 8): a line for each `report` the page
 *   sends, beside the server's own figures for the same inputs (`arrivals.ts`, `figures.ts`); each
 *   seat's round trip, timed by the server's pings, in the minute's line; and a line for each seat
 *   as it ends. No line holds an account id, a handle, an address, a ticket, a token or the secret.
 *
 * The plan is `docs/engineering/two-player-online-multiplayer.md` in videogame-api.
 */

/** A tick's length, in milliseconds. */
const STEP_MS = 1000 / TICK_RATE;

/** How long things may take, in milliseconds: the plan's, unless a test shortens them. */
export interface Timing {
  /** A socket must say `hello` within this, or it is closed (`auth_timeout`). */
  hello: number;
  /** A dropped player's seat is kept this long for her return. */
  seatHold: number;
  /** A room with nobody connected is kept this long, then it is gone with its code. */
  emptyRoom: number;
  /** A player who asks for no movement is closed as `idle` after this, with another seat taken… */
  idleTogether: number;
  /** …and after this alone, so waiting for a friend is not cut short. */
  idleAlone: number;
  /** A room's longest life: then it closes (`room_closed`). */
  roomLife: number;
  /**
   * How often the server pings every socket: whether it is still there, and its round trip. The
   * browser answers a ping itself, so the round trip is the network's, never the page's.
   */
  ping: number;
  /** A socket silent this long (no message, no pong) has dropped. */
  silence: number;
  /** A client whose states are skipped this long is closed (`too_slow`). */
  slow: number;
  /** A socket being closed that has not closed in this long is cut. */
  closeGrace: number;
  /** How often the timers above are checked. */
  housekeeping: number;
  /** How often the server writes its load to the log. */
  report: number;
}

export const TIMING: Timing = {
  hello: 5_000,
  seatHold: 30_000,
  emptyRoom: 60_000,
  idleTogether: 10 * 60_000,
  idleAlone: 30 * 60_000,
  roomLife: 4 * 60 * 60_000,
  ping: 1_000,
  silence: 15_000,
  slow: 5_000,
  closeGrace: 1_000,
  housekeeping: 250,
  report: 60_000,
};

/** How much one server, one address and one connection may hold. */
export interface Limits {
  /** Sockets waiting for `hello` at once: past that, a new one is refused as it opens. */
  waiting: number;
  /** Open sockets from one address: two people behind one router can both play. */
  perAddress: number;
  /** Bytes waiting to be sent to one client, past which its states are skipped. */
  backlog: number;
  /** The most ticks run at once to catch up. */
  catchUp: number;
  flood: BucketRule;
  joins: JoinRule;
  shed: LateRule;
  reports: BucketRule;
}

export const LIMITS: Limits = {
  waiting: 50,
  perAddress: 4,
  backlog: 1_500_000,
  catchUp: 5,
  flood: FLOOD,
  joins: JOINS,
  shed: SHED,
  reports: REPORTS,
};

/** The path the WebSocket is opened at: what nginx's `location = /play` forwards. */
export const PLAY_PATH = '/play';

/** The health route's path, on the same port. */
export const HEALTH_PATH = '/health';

export interface PlayServerParams {
  config: PlayConfig;
  /** The `rules` and `content` versions a `hello` must carry: the build's. */
  versions: Versions;
  /** What a room is played on, by level (`roomSetups`). */
  setups: ReadonlyMap<string, RoomSetup>;
  /** The physics engine, started (`loadPhysics`): every room's worlds are made with it. */
  rapier: RapierModule;
  log: Log;
  timing?: Partial<Timing>;
  limits?: Partial<Limits>;
  /** The time in milliseconds since 1970, for when tickets end. */
  clock?: () => number;
  /** How a room is stepped: `stepRoom`, unless a test makes one fail. */
  step?: (room: Room, params: StepRoomParams) => RoomStep;
}

export interface ListenParams {
  /** The port: the config's unless given, and 0 for any free one. */
  port?: number;
  /** The address: every one unless given. */
  host?: string;
}

export interface PlayServer {
  /** Start listening; resolves with the port. */
  listen: (params?: ListenParams) => Promise<number>;
  /** Stop: no new sockets, every socket closed with 1012, and resolve once all are closed. */
  stop: () => Promise<void>;
  health: () => Health;
}

/** Counts since the server started: the load test reads them twice and takes the difference. */
export interface Totals {
  ticks: number;
  /** Ticks that ran more than a tick after their time. */
  late: number;
  /** Ticks dropped because the loop could not catch up. */
  dropped: number;
  /** States sent, and the bytes they held. */
  states: number;
  bytes: number;
  /** States not sent to a client whose backlog was full. */
  skipped: number;
  /** Inputs the queues dropped, and those ignored for a `seq` not new. */
  inputsDropped: number;
  inputsStale: number;
  /** Inputs used past one a tick, as a queue caught up after its player stood for want of them. */
  inputsCaughtUp: number;
  /**
   * Ticks a seat waited for its inputs, not stepped, and ticks it stood still for want of them,
   * past waiting (`lib/online/inputQueue.ts`).
   */
  waited: number;
  still: number;
  /** Players put back on their spawn by the step. */
  resets: number;
  /** Garbage collections, and the milliseconds they stopped the program for. */
  gcs: number;
  gcMs: number;
  /** Pages' reports taken, dropped for coming too often, and refused for their shape. */
  reports: number;
  reportsDropped: number;
  reportsRefused: number;
}

export interface Health {
  server: string;
  character: string;
  /** Whether it makes new rooms now: under its limit, and not shedding load. */
  takingRooms: boolean;
  /** Whether its ticks have run late lately, so it takes no new rooms. */
  shedding: boolean;
  rooms: number;
  maxRooms: number;
  /** Seats with someone in them, and those of them connected. */
  seats: number;
  players: number;
  sockets: number;
  /** Sockets waiting for `hello`. */
  waiting: number;
  /** How late the event loop has run since the last report, in milliseconds. */
  loopDelay: LoopDelay;
  /** The slowest tick's work since the last report, in milliseconds. */
  slowestTick: number;
  /** The longest garbage collection since the last report, in milliseconds. */
  longestGc: number;
  /**
   * Milliseconds until the next minute's report, which starts the loop delay and the slowest tick
   * again: the load test holds each step between two reports, so they cover the hold alone.
   */
  nextReportIn: number;
  totals: Totals;
  memory: MemoryReading;
}

export interface LoopDelay {
  p99: number;
  max: number;
}

export interface MemoryReading {
  /** The process's resident memory, and its heap in use, in bytes. */
  rss: number;
  heapUsed: number;
}

/** Where a connection's player sits. */
interface SeatRef {
  live: LiveRoom;
  index: number;
}

/** What happens to a seat when its connection closes: freed, kept for a return, or left alone. */
type SeatFate = 'leave' | 'drop' | 'keep';

interface Conn {
  id: number;
  socket: WebSocket;
  address: string;
  openedAt: number;
  /** When it last sent a message or answered a ping. */
  heardAt: number;
  /** The messages it may still send, or `null` before its first. */
  flood: Allowance | null;
  /** Whether its `hello` has been read: a second one is a broken client. */
  greeted: boolean;
  seat: SeatRef | null;
  /** When its states began to be skipped, or `null`. */
  slowSince: number | null;
  /** When the server began to close it, or `null`. */
  closingSince: number | null;
  /** Why it was closed: the server's reason, `left`, or what went wrong under it. */
  closedAs: string | null;
  /** When the ping not yet answered was sent, or `null`. */
  pingSentAt: number | null;
  /** The last round trip its pings measured, in ms, or `null` before the first. */
  rtt: number | null;
  /** How its inputs came: its page's clock against the server's. */
  arrivals: Arrivals;
  /** The reports it may still send, or `null` before its first. */
  reports: Allowance | null;
  /** Whether a report of its was refused already: the line says so once a connection. */
  refusedReport: boolean;
}

/** A room, and what the server keeps beside it for each seat. */
interface LiveRoom {
  room: Room;
  setup: RoomSetup;
  worlds: RoomWorlds;
  conns: (Conn | null)[];
  /** Each seat's `resume` token, fresh on each `welcome`; `null` once the seat is free. */
  resumes: (string | null)[];
  /** When each seat's player dropped, or `null`. */
  droppedAt: (number | null)[];
  /** Each seat's queue counts as last added to the totals. */
  counted: QueueCounts[];
  /** What each seat's queue did since the last minute's report. */
  minutes: SeatMinute[];
  /** What each seat's inputs and round trips did since its page's last report. */
  windows: Fold[];
  /** Each seat's stay so far, or `null` once it is free. */
  stays: (SeatStay | null)[];
  /** How far back each seat's inputs asked to look, since the last minute's report and in all. */
  looks: SeatLooks[];
  madeAt: number;
  /** Since when nobody has been connected, or `null`. */
  emptySince: number | null;
}

interface QueueCounts {
  dropped: number;
  stale: number;
  caughtUp: number;
}

const NOTHING_COUNTED: QueueCounts = { dropped: 0, stale: 0, caughtUp: 0 };

/**
 * One seat's queue over a minute, for the log (the plan's decision 48): the room's totals cannot
 * say whose link stalled.
 */
interface SeatMinute {
  /** Inputs dropped, and used past one a tick. */
  dropped: number;
  caughtUp: number;
  /** Ticks she waited for her inputs, not stepped, and ticks she stood for want of them. */
  waited: number;
  still: number;
  /** The longest run of ticks that found nothing waiting. */
  longestGap: number;
  /** The largest her cushion was. */
  cushionMost: number;
  /** Her page's reports, and how her inputs and the server's pings came. */
  fold: Fold;
}

const QUIET_MINUTE: SeatMinute = {
  dropped: 0,
  caughtUp: 0,
  waited: 0,
  still: 0,
  longestGap: 0,
  cushionMost: 0,
  fold: EMPTY_FOLD,
};

/**
 * One seat's stay, from its player taking it to it ending, for its end line (the plan's decision
 * 56): the same figures as a minute's, over the whole stay.
 */
interface SeatStay {
  /** When it was taken. */
  since: number;
  /** Sockets it was played on: one, and one more for each return. */
  connections: number;
  counts: SeatMinute;
  /** What the page's reports of the last ten minutes said, for an idle close. */
  recent: RecentReport[];
}

/** How far back a seat's inputs asked to look: in the minute, and in its stay. */
interface SeatLooks {
  minute: LookTally;
  stay: LookTally;
}

/** Why a seat ended: a close's reason, `left`, `lost`, or what ended its room. */
type SeatEnd = string;

/** A seat as the minute's report gives it. */
export interface SeatReport extends MinuteFields {
  room: string;
  seat: number;
  connected: boolean;
  dropped: number;
  caughtUp: number;
  waited: number;
  still: number;
  longestGapMs: number;
  /** Her cushion now, and the largest it was in the minute, in inputs. */
  cushion: number;
  cushionMost: number;
  /** How far back her inputs asked to look. */
  lookBack: LookFields;
}

/** Whether two tokens are the same, in a time that does not say how much of them matched. */
function sameToken(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);

  return left.length === right.length && timingSafeEqual(left, right);
}

/** A `resume` token: random, belonging to one seat, and dying with it. */
function freshToken(): string {
  return randomBytes(24).toString('base64url');
}

/** The input an `input` message carries, without its kind or when it was sent. */
function inputOf({ t: _input, at: _at, ...input }: InputMessage): PlayerInput {
  return input;
}

/** A message's frame as text. */
function textOf(data: RawData): string {
  if (Array.isArray(data)) {
    return Buffer.concat(data).toString('utf8');
  }

  return (Buffer.isBuffer(data) ? data : Buffer.from(data)).toString('utf8');
}

/** An HTTP refusal written on a socket that asked to be upgraded, and the socket ended. */
function refuseUpgrade(socket: Duplex, status: string): void {
  socket.on('error', () => {});
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

function emptyTotals(): Totals {
  return {
    ticks: 0,
    late: 0,
    dropped: 0,
    states: 0,
    bytes: 0,
    skipped: 0,
    inputsDropped: 0,
    inputsStale: 0,
    inputsCaughtUp: 0,
    waited: 0,
    still: 0,
    resets: 0,
    gcs: 0,
    gcMs: 0,
    reports: 0,
    reportsDropped: 0,
    reportsRefused: 0,
  };
}

/** A minute's or a stay's counts with what the seat's queue counted since `settle` last did. */
interface QueueSince {
  dropped: number;
  caughtUp: number;
}

function withQueue(counts: SeatMinute, { dropped, caughtUp }: QueueSince): SeatMinute {
  return { ...counts, dropped: counts.dropped + dropped, caughtUp: counts.caughtUp + caughtUp };
}

/** What a tick did to one seat: the input it used, and its queue after. */
interface SeatTick {
  use: InputUse | null;
  queue: { empty: number; cushion: number };
}

function withTick(counts: SeatMinute, { use, queue }: SeatTick): SeatMinute {
  return {
    ...counts,
    waited: counts.waited + (use === 'wait' ? 1 : 0),
    still: counts.still + (use === 'still' ? 1 : 0),
    longestGap: Math.max(counts.longestGap, queue.empty),
    cushionMost: Math.max(counts.cushionMost, queue.cushion),
  };
}

/** A report's own figures for its line: everything but its kind. */
/** A report's own figures in its line: where a correction came, and the marks, only if any. */
type ReportFields = Omit<ReportMessage, 't' | 'networkAt' | 'marks' | 'markMs'> &
  Partial<Pick<ReportMessage, 'networkAt' | 'marks' | 'markMs'>>;

function reportFields({
  t: _report,
  networkAt,
  marks,
  markMs,
  ...fields
}: ReportMessage): ReportFields {
  return {
    ...fields,
    ...(networkAt === null ? {} : { networkAt }),
    ...(marks === 0 ? {} : { marks, markMs }),
  };
}

/** The game server, not yet listening. */
export function createPlayServer({
  config,
  versions,
  setups,
  rapier,
  log,
  timing: timingGiven = {},
  limits: limitsGiven = {},
  clock = Date.now,
  step = stepRoom,
}: PlayServerParams): PlayServer {
  const timing: Timing = { ...TIMING, ...timingGiven };
  const limits: Limits = { ...LIMITS, ...limitsGiven };
  const now = (): number => performance.now();

  const rooms = new Map<string, LiveRoom>();
  const conns = new Set<Conn>();
  const perAddress = new Map<string, number>();
  const joins = new Map<string, number[]>();
  /** Tickets taken, by their id, with when each ends: a ticket is used once. */
  const usedTickets = new Map<string, number>();
  const lateTicks = createLateTicks(limits.shed.ticks);
  const totals = emptyTotals();
  const loopDelay = monitorEventLoopDelay({ resolution: LOOP_RESOLUTION });
  // A collection stops the loop, ticks included: counted, to tell its pauses from the work's.
  let longestGc = 0;
  const collections = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      totals.gcs += 1;
      totals.gcMs += entry.duration;
      longestGc = Math.max(longestGc, entry.duration);
    }
  });
  let slowestTick = 0;
  let reported = emptyTotals();
  let reportedAt = 0;
  let nextConn = 1;
  let stopping = false;
  let stopped: Promise<void> | null = null;

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_CLIENT_FRAME,
    perMessageDeflate: false,
    clientTracking: false,
  });

  const waitingCount = (): number =>
    [...conns].filter((conn) => !conn.greeted && conn.closingSince === null).length;

  const takingRooms = (): boolean =>
    !stopping && rooms.size < config.maxRooms && !isShedding(lateTicks, limits.shed);

  const send = (conn: Conn, message: ServerMessage): void => {
    if (conn.closingSince === null) {
      conn.socket.send(encodeMessage(message));
    }
  };

  /** The roster to every connection of `live` but `except`. */
  const sendRoster = (live: LiveRoom, except: Conn | null = null): void => {
    const roster = rosterOf(live.room);
    for (const conn of live.conns) {
      if (conn && conn !== except) {
        send(conn, roster);
      }
    }
  };

  /** Add what seat `index`'s queue counted since last time to the totals. */
  const settle = (live: LiveRoom, index: number): void => {
    const queue = live.room.seats[index]?.queue;
    if (!queue) {
      return;
    }
    const counted = live.counted[index];
    // A queue that started again counts from nothing.
    const since = (now: number, then: number): number => now - (now >= then ? then : 0);
    const dropped = since(queue.dropped, counted.dropped);
    const caughtUp = since(queue.caughtUp, counted.caughtUp);
    totals.inputsDropped += dropped;
    totals.inputsStale += since(queue.stale, counted.stale);
    totals.inputsCaughtUp += caughtUp;
    countSeat(live, index, (counts) => withQueue(counts, { dropped, caughtUp }));
    live.counted[index] = {
      dropped: queue.dropped,
      stale: queue.stale,
      caughtUp: queue.caughtUp,
    };
  };

  /** Change seat `index`'s counts, the minute's and the stay's alike. */
  const countSeat = (
    live: LiveRoom,
    index: number,
    change: (counts: SeatMinute) => SeatMinute,
  ): void => {
    live.minutes[index] = change(live.minutes[index]);
    const stay = live.stays[index];
    if (stay) {
      live.stays[index] = { ...stay, counts: change(stay.counts) };
    }
  };

  /** Change seat `index`'s figures, in its page's report in progress, its minute and its stay. */
  const foldSeat = (live: LiveRoom, index: number, change: (fold: Fold) => Fold): void => {
    live.windows[index] = change(live.windows[index]);
    countSeat(live, index, (counts) => ({ ...counts, fold: change(counts.fold) }));
  };

  /** Seat `index`'s line as it ends, `why`: its whole stay (the plan's decision 56). */
  const endSeat = (live: LiveRoom, index: number, why: SeatEnd): void => {
    settle(live, index);
    const stay = live.stays[index];
    if (!stay) {
      return;
    }
    const at = now();
    const held = live.room.seats[index];
    const { counts } = stay;
    log('seat-ended', {
      room: live.room.code,
      seat: index,
      why,
      seatedS: Math.round((at - stay.since) / 1000),
      connections: stay.connections,
      dropped: counts.dropped,
      caughtUp: counts.caughtUp,
      waited: counts.waited,
      still: counts.still,
      longestGapMs: Math.round((counts.longestGap * 1000) / TICK_RATE),
      cushionMost: counts.cushionMost,
      sinceMoveS: held ? Math.round((live.room.tick - held.movedAt) / TICK_RATE) : null,
      ...stayFields(counts.fold),
      lookBack: lookFields(live.looks[index].stay),
      ...(why === 'idle' ? { lastTenMinutes: recentFields(stay.recent, at) } : {}),
    });
    live.stays[index] = null;
    clearLooks(live.looks[index].stay);
  };

  /** The line of every seat of `live` still held, as its room ends. */
  const endSeats = (live: LiveRoom, why: SeatEnd): void => {
    live.room.seats.forEach((held, index) => {
      if (held) {
        endSeat(live, index, why);
      }
    });
  };

  /** Free seat `index`, as its player left or did not come back in time: `why`, in its line. */
  const freeSeat = (live: LiveRoom, index: number, why: SeatEnd): void => {
    endSeat(live, index, why);
    live.room = leaveSeat(live.room, { seat: index, setup: live.setup });
    live.worlds.renew(index);
    live.conns[index] = null;
    live.resumes[index] = null;
    live.droppedAt[index] = null;
    live.counted[index] = NOTHING_COUNTED;
    live.minutes[index] = QUIET_MINUTE;
    live.windows[index] = EMPTY_FOLD;
    clearLooks(live.looks[index].minute);
  };

  /** Take `conn` out of its seat, which then goes as `fate` says. */
  const unseat = (conn: Conn, fate: SeatFate): void => {
    const ref = conn.seat;
    conn.seat = null;
    if (!ref || ref.live.conns[ref.index] !== conn) {
      return;
    }
    const { live, index } = ref;
    live.conns[index] = null;
    if (fate === 'keep' || rooms.get(live.room.code) !== live) {
      return;
    }
    if (fate === 'leave') {
      freeSeat(live, index, conn.closedAs ?? 'left');
    } else {
      settle(live, index);
      live.room = dropSeat(live.room, index);
      live.droppedAt[index] = now();
      live.counted[index] = NOTHING_COUNTED;
    }
    sendRoster(live);
  };

  interface CloseParams {
    code: number;
    reason: string;
    fate: SeatFate;
  }

  /** Begin closing `conn`, its seat going as `fate` says. */
  const closeConn = (conn: Conn, { code, reason, fate }: CloseParams): void => {
    if (conn.closingSince !== null) {
      return;
    }
    conn.closingSince = now();
    conn.closedAs = reason;
    unseat(conn, fate);
    conn.socket.close(code, reason);
  };

  /** Tell `conn` why, then close it with that reason's code. */
  const refuse = (conn: Conn, reason: CloseReason, fate: SeatFate): void => {
    send(conn, { t: 'error', code: reason });
    closeConn(conn, { code: CLOSE_CODES[reason], reason, fate });
  };

  /** Forget `live`: its code is free, and so is its physics worlds' memory. */
  const forget = (live: LiveRoom): void => {
    rooms.delete(live.room.code);
    live.worlds.free();
  };

  /** Close every connection of `live` with `reason`, and forget the room. */
  const closeRoom = (live: LiveRoom, reason: 'room_closed' | 'room_failed'): void => {
    forget(live);
    for (const conn of live.conns) {
      if (conn) {
        refuse(conn, reason, 'keep');
      }
    }
    endSeats(live, reason);
    log('room-gone', { room: live.room.code, why: reason });
  };

  /** The seat `account` holds on this server, if any: an account has one at most. */
  const seatHeldBy = (account: string): SeatRef | null => {
    for (const live of rooms.values()) {
      const index = seatOf(live.room, account);
      if (index !== null) {
        return { live, index };
      }
    }

    return null;
  };

  /** Free `account`'s seat, its connection told `replaced`: the account plays elsewhere now. */
  const vacate = (account: string): void => {
    const held = seatHeldBy(account);
    if (!held) {
      return;
    }
    const old = held.live.conns[held.index];
    if (old) {
      refuse(old, 'replaced', 'keep');
    }
    freeSeat(held.live, held.index, 'replaced');
    sendRoster(held.live);
  };

  /** `conn` seated in `live` at `index`: its `welcome`, a fresh `resume` token, and the roster. */
  const welcome = (
    conn: Conn,
    { live, index }: SeatRef,
    { returning, refused }: Pick<SeatTaken, 'returning' | 'refused'>,
  ): void => {
    const resume = freshToken();
    live.conns[index] = conn;
    live.resumes[index] = resume;
    live.droppedAt[index] = null;
    live.counted[index] = NOTHING_COUNTED;
    live.windows[index] = EMPTY_FOLD;
    const stay = live.stays[index];
    live.stays[index] =
      returning && stay
        ? { ...stay, connections: stay.connections + 1 }
        : { since: now(), connections: 1, counts: QUIET_MINUTE, recent: [] };
    conn.seat = { live, index };
    send(conn, welcomeOf(live.room, { seat: index, returning, refused, resume }));
    sendRoster(live, conn);
    log('seated', { conn: conn.id, room: live.room.code, seat: index, returning, refused });
  };

  interface SeatingParams {
    claims: TicketClaims;
    /** What her page asks to play with. */
    loadout: Loadout;
  }

  /** Seat `claims`' player in `live`: her own seat back, or a free one. */
  const seat = (conn: Conn, live: LiveRoom, { claims, loadout }: SeatingParams): void => {
    const held = seatOf(live.room, claims.sub);
    if (held !== null) {
      const old = live.conns[held];
      if (old) {
        refuse(old, 'replaced', 'keep');
      }
      settle(live, held);
    }
    const taken = takeSeat(live.room, {
      account: claims.sub,
      name: claims.handle,
      loadout,
      setup: live.setup,
    });
    if (!taken) {
      refuse(conn, 'room_full', 'keep');
      return;
    }
    live.room = taken.room;
    welcome(conn, { live, index: taken.seat }, taken);
  };

  const makeRoom = (conn: Conn, level: string, seating: SeatingParams): void => {
    const setup = setups.get(level);
    if (!setup) {
      // The page has the same content (its hash matched), so it never names a level the server
      // has not: a bug.
      refuse(conn, 'bad_message', 'keep');
      return;
    }
    const code = takingRooms()
      ? freshRoomCode({
          server: config.character,
          random: (count) => getRandomValues(new Uint8Array(count)),
          taken: (each) => rooms.has(each),
        })
      : null;
    if (code === null) {
      refuse(conn, 'server_full', 'keep');
      return;
    }
    vacate(seating.claims.sub);
    const live: LiveRoom = {
      room: createRoom({ code, setup, seats: ROOM_SEATS }),
      setup,
      worlds: createRoomWorlds(rapier, { setup, seats: ROOM_SEATS }),
      conns: Array.from({ length: ROOM_SEATS }, () => null),
      resumes: Array.from({ length: ROOM_SEATS }, () => null),
      droppedAt: Array.from({ length: ROOM_SEATS }, () => null),
      counted: Array.from({ length: ROOM_SEATS }, () => NOTHING_COUNTED),
      minutes: Array.from({ length: ROOM_SEATS }, () => QUIET_MINUTE),
      windows: Array.from({ length: ROOM_SEATS }, () => EMPTY_FOLD),
      stays: Array.from({ length: ROOM_SEATS }, () => null),
      looks: Array.from({ length: ROOM_SEATS }, () => ({
        minute: newLookTally(),
        stay: newLookTally(),
      })),
      madeAt: now(),
      emptySince: null,
    };
    rooms.set(code, live);
    log('room-made', { room: code, level });
    seat(conn, live, seating);
  };

  const joinRoom = (conn: Conn, code: string, seating: SeatingParams): void => {
    const { claims } = seating;
    const live = rooms.get(code);
    if (!live) {
      refuse(conn, 'room_not_found', 'keep');
      return;
    }
    if (seatOf(live.room, claims.sub) === null) {
      if (!live.room.seats.includes(null)) {
        refuse(conn, 'room_full', 'keep');
        return;
      }
      vacate(claims.sub);
    }
    seat(conn, live, seating);
  };

  const resume = (conn: Conn, hello: ResumeHello): void => {
    const live = rooms.get(hello.room);
    if (!live) {
      refuse(conn, 'room_not_found', 'keep');
      return;
    }
    const index = live.resumes.findIndex(
      (token) => token !== null && sameToken(token, hello.resume),
    );
    if (index < 0) {
      refuse(conn, 'unauthorized', 'keep');
      return;
    }
    const old = live.conns[index];
    if (old) {
      refuse(old, 'replaced', 'keep');
    }
    settle(live, index);
    live.room = returnToSeat(live.room, index);
    welcome(conn, { live, index }, { returning: true, refused: false });
  };

  const greet = (conn: Conn, hello: HelloMessage): void => {
    if (!sameVersions(hello, versions)) {
      refuse(conn, 'version_mismatch', 'keep');
      return;
    }
    const joined = join(joins.get(conn.address) ?? [], now(), limits.joins);
    joins.set(conn.address, joined.times);
    if (!joined.allowed) {
      refuse(conn, 'flooding', 'keep');
      return;
    }
    if ('resume' in hello) {
      resume(conn, hello);
      return;
    }
    const ticket = checkTicket(hello.ticket, {
      secret: config.secret,
      server: config.serverId,
      now: clock(),
    });
    if (!ticket.ok) {
      log('ticket-refused', { conn: conn.id, why: ticket.why });
      refuse(conn, 'unauthorized', 'keep');
      return;
    }
    const { claims } = ticket;
    const why =
      claims.room !== hello.room ? 'another_room' : usedTickets.has(claims.jti) ? 'used' : null;
    if (why) {
      log('ticket-refused', { conn: conn.id, why });
      refuse(conn, 'unauthorized', 'keep');
      return;
    }
    usedTickets.set(claims.jti, claims.exp);
    if (hello.room === null) {
      makeRoom(conn, hello.level, { claims, loadout: hello.loadout });
    } else {
      joinRoom(conn, hello.room, { claims, loadout: hello.loadout });
    }
  };

  const read = (conn: Conn, message: ClientMessage): void => {
    if (message.t === 'hello') {
      if (conn.greeted) {
        refuse(conn, 'bad_message', 'leave');
        return;
      }
      conn.greeted = true;
      greet(conn, message);
      return;
    }
    if (!conn.greeted) {
      refuse(conn, 'bad_message', 'keep');
      return;
    }
    if (message.t === 'input') {
      if (conn.seat) {
        const { live, index } = conn.seat;
        const input = inputOf(message);
        const arrival = inputArrived(conn.arrivals, { sent: message.at, read: conn.heardAt });
        conn.arrivals = arrival.arrivals;
        foldSeat(live, index, (fold) => inputRead(fold, { arrival, moving: asksAnything(input) }));
        live.room = queueSeatInput(live.room, { seat: index, input });
      }
    } else if (message.t === 'report') {
      takeReportOf(conn, message);
    } else if (message.t === 'ping') {
      send(conn, { t: 'pong', at: message.at });
    } else {
      conn.closedAs = 'left';
      closeConn(conn, { code: 1000, reason: 'left', fate: 'leave' });
    }
  };

  /**
   * A report from `conn`'s page: its line, with the server's own figures for the inputs it covers,
   * and added to its seat's minute and stay. Too soon after others, it is dropped and counted; from
   * a connection with no seat, ignored.
   */
  const takeReportOf = (conn: Conn, report: ReportMessage): void => {
    if (!conn.seat) {
      return;
    }
    const { live, index } = conn.seat;
    const allowed = take(conn.reports, conn.heardAt, limits.reports);
    conn.reports = allowed.allowance;
    if (!allowed.taken) {
      totals.reportsDropped += 1;
      foldSeat(live, index, (fold) => reportSkipped(fold, 'dropped'));
      return;
    }
    totals.reports += 1;
    log('report', {
      room: live.room.code,
      seat: index,
      ...reportFields(report),
      ...windowFields(live.windows[index]),
      serverRttMs: conn.rtt === null ? null : Math.round(conn.rtt),
    });
    foldSeat(live, index, (fold) => reportTaken(fold, report));
    live.windows[index] = EMPTY_FOLD;
    const stay = live.stays[index];
    if (stay) {
      live.stays[index] = {
        ...stay,
        recent: keptRecent(stay.recent, {
          at: conn.heardAt,
          inputs: report.inputs,
          moving: report.moving,
          menu: report.menu,
          hidden: report.hiddenMs,
        }),
      };
    }
  };

  /**
   * A report from `conn`'s page whose shape was wrong: counted, said once a connection with the
   * fields that broke it (never what they held), and the match goes on.
   */
  const refuseReport = (conn: Conn, fields: readonly string[]): void => {
    if (!conn.seat) {
      return;
    }
    const { live, index } = conn.seat;
    totals.reportsRefused += 1;
    foldSeat(live, index, (fold) => reportSkipped(fold, 'refused'));
    if (!conn.refusedReport) {
      conn.refusedReport = true;
      log('report-refused', { conn: conn.id, room: live.room.code, seat: index, fields });
    }
  };

  const opened = (socket: WebSocket, address: string): void => {
    const at = now();
    const conn: Conn = {
      id: nextConn++,
      socket,
      address,
      openedAt: at,
      heardAt: at,
      flood: null,
      greeted: false,
      seat: null,
      slowSince: null,
      closingSince: null,
      closedAs: null,
      pingSentAt: null,
      rtt: null,
      arrivals: NO_ARRIVALS,
      reports: null,
      refusedReport: false,
    };
    conns.add(conn);
    perAddress.set(address, (perAddress.get(address) ?? 0) + 1);
    log('open', { conn: conn.id });

    socket.on('message', (data, isBinary) => {
      if (conn.closingSince !== null) {
        return;
      }
      conn.heardAt = now();
      const sent = take(conn.flood, conn.heardAt, limits.flood);
      conn.flood = sent.allowance;
      if (!sent.taken) {
        refuse(conn, 'flooding', 'leave');
        return;
      }
      const message = isBinary ? null : readClientMessage(textOf(data));
      if (message?.ok === false && message.reason === 'bad_report' && conn.greeted) {
        refuseReport(conn, message.fields);
        return;
      }
      if (!message?.ok) {
        const reason = message?.reason === 'version_mismatch' ? 'version_mismatch' : 'bad_message';
        refuse(conn, reason, conn.greeted ? 'leave' : 'keep');
        return;
      }
      read(conn, message.message);
    });
    socket.on('pong', () => {
      conn.heardAt = now();
      if (conn.pingSentAt === null) {
        return;
      }
      const rtt = conn.heardAt - conn.pingSentAt;
      conn.pingSentAt = null;
      conn.rtt = rtt;
      if (conn.seat) {
        const { live, index } = conn.seat;
        foldSeat(live, index, (fold) => rttTaken(fold, rtt));
      }
    });
    socket.on('error', (error: Error & { code?: string }) => {
      // A frame past 2 KB, or one that breaks the protocol: ws closes the socket (1009, 1002).
      conn.closedAs ??= error.code ?? 'error';
    });
    socket.on('close', (code) => {
      conns.delete(conn);
      const left = (perAddress.get(address) ?? 1) - 1;
      if (left > 0) {
        perAddress.set(address, left);
      } else {
        perAddress.delete(address);
      }
      // Closed under the server (a drop, a crash, a frame too large): the seat is kept, unless
      // the client broke the protocol, which no real one does.
      unseat(conn, conn.closedAs === null ? 'drop' : 'leave');
      log('close', { conn: conn.id, code, reason: conn.closedAs ?? 'dropped' });
    });
  };

  const addressOf = (request: IncomingMessage): string => {
    const header = config.clientIpHeader && request.headers[config.clientIpHeader];
    const given = (Array.isArray(header) ? header[0] : header)?.trim();

    return given || request.socket.remoteAddress || 'unknown';
  };

  /** Why the socket that asks to be upgraded is refused, as an HTTP status, or `null`. */
  const upgradeRefusal = (request: IncomingMessage, address: string): string | null => {
    const path = (request.url ?? '').split('?')[0];
    if (path !== PLAY_PATH) {
      return '404 Not Found';
    }
    if (stopping) {
      return '503 Service Unavailable';
    }
    const origin = request.headers.origin;
    if (origin !== undefined && !config.origins.has(origin)) {
      return '403 Forbidden';
    }
    if (conns.size >= 2 * config.maxRooms + limits.waiting || waitingCount() >= limits.waiting) {
      return '503 Service Unavailable';
    }
    if ((perAddress.get(address) ?? 0) >= limits.perAddress) {
      return '429 Too Many Requests';
    }

    return null;
  };

  const seats = (): number =>
    [...rooms.values()].reduce(
      (sum, live) => sum + live.room.seats.filter((each) => each !== null).length,
      0,
    );

  const players = (): number =>
    [...rooms.values()].reduce(
      (sum, live) => sum + live.room.seats.filter((each) => each?.connected).length,
      0,
    );

  const health = (): Health => {
    const memory = process.memoryUsage();

    return {
      server: config.serverId,
      character: config.character,
      takingRooms: takingRooms(),
      shedding: isShedding(lateTicks, limits.shed),
      rooms: rooms.size,
      maxRooms: config.maxRooms,
      seats: seats(),
      players: players(),
      sockets: conns.size,
      waiting: waitingCount(),
      loopDelay: { p99: loopDelayMs(loopDelay.percentile(99)), max: loopDelayMs(loopDelay.max) },
      slowestTick,
      nextReportIn: Math.max(0, Math.round(timing.report - (now() - reportedAt))),
      totals: { ...totals },
      memory: { rss: memory.rss, heapUsed: memory.heapUsed },
      longestGc,
    };
  };

  const httpServer = createServer((request: IncomingMessage, response: ServerResponse) => {
    const path = (request.url ?? '').split('?')[0];
    if (request.method === 'GET' && path === HEALTH_PATH) {
      response.writeHead(stopping ? 503 : 200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(health()));
      return;
    }
    response.writeHead(path === PLAY_PATH ? 426 : 404, { 'content-type': 'text/plain' });
    response.end(path === PLAY_PATH ? 'Upgrade to a WebSocket.\n' : 'Not found.\n');
  });

  httpServer.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const address = addressOf(request);
    const refusal = upgradeRefusal(request, address);
    if (refusal) {
      refuseUpgrade(socket, refusal);
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => opened(ws, address));
  });

  const count = (use: InputUse | null): void => {
    if (use === 'wait') {
      totals.waited += 1;
    } else if (use === 'still') {
      totals.still += 1;
    }
  };

  /** One tick of one room, inside its guard. */
  const tickRoom = (live: LiveRoom): void => {
    let stepped: RoomStep;
    try {
      stepped = step(live.room, { setup: live.setup, bodies: live.worlds.bodies });
    } catch (error) {
      log('room-failed', {
        room: live.room.code,
        error: error instanceof Error ? error.message : String(error),
        inputs: live.room.seats.map((each) => each?.queue.last ?? null),
      });
      closeRoom(live, 'room_failed');
      return;
    }
    live.room = stepped.room;
    stepped.uses.forEach(count);
    live.room.seats.forEach((held, index) => {
      if (held) {
        const use = stepped.uses[index] ?? null;
        countSeat(live, index, (counts) => withTick(counts, { use, queue: held.queue }));
        for (const look of stepped.looks[index]) {
          countLook(live.looks[index].minute, look);
          countLook(live.looks[index].stay, look);
        }
      }
    });
    for (const event of stepped.events) {
      totals.resets += 1;
      live.worlds.renew(event.seat);
      log('reset', { room: live.room.code, ...event });
    }
    live.room.seats.forEach((_, index) => settle(live, index));
    const bytes = Buffer.from(stepped.state);
    for (const conn of live.conns) {
      if (!conn || conn.closingSince !== null) {
        continue;
      }
      if (conn.socket.bufferedAmount > limits.backlog) {
        totals.skipped += 1;
        conn.slowSince ??= now();
        continue;
      }
      conn.slowSince = null;
      conn.socket.send(bytes, { binary: false });
      totals.states += 1;
      totals.bytes += bytes.length;
    }
  };

  const tick = (lateness: number): void => {
    const began = now();
    const late = isLate(lateness, STEP_MS);
    totals.ticks += 1;
    totals.late += Number(late);
    recordTick(lateTicks, late);
    for (const live of rooms.values()) {
      if (live.room.seats.some((each) => each !== null)) {
        tickRoom(live);
      }
    }
    slowestTick = Math.max(slowestTick, now() - began);
  };

  const housekeep = (): void => {
    const at = now();
    for (const conn of conns) {
      if (conn.closingSince !== null) {
        if (at - conn.closingSince >= timing.closeGrace) {
          conn.socket.terminate();
        }
      } else if (!conn.greeted && at - conn.openedAt >= timing.hello) {
        refuse(conn, 'auth_timeout', 'keep');
      } else if (at - conn.heardAt >= timing.silence) {
        conn.closedAs = null;
        conn.socket.terminate();
      } else if (conn.slowSince !== null && at - conn.slowSince >= timing.slow) {
        refuse(conn, 'too_slow', 'drop');
      }
    }
    // Deleting the entry being visited is safe in a Map's iteration.
    for (const live of rooms.values()) {
      if (at - live.madeAt >= timing.roomLife) {
        closeRoom(live, 'room_closed');
        continue;
      }
      housekeepSeats(live, at);
      const connected = live.conns.some((conn) => conn !== null);
      live.emptySince = connected ? null : (live.emptySince ?? at);
      if (live.emptySince !== null && at - live.emptySince >= timing.emptyRoom) {
        forget(live);
        endSeats(live, 'room_empty');
        log('room-gone', { room: live.room.code, why: 'empty' });
      }
    }
    const seconds = clock() / 1000;
    for (const [id, exp] of usedTickets) {
      if (exp <= seconds) {
        usedTickets.delete(id);
      }
    }
    for (const [address, times] of joins) {
      if (times.every((time) => time <= at - limits.joins.window)) {
        joins.delete(address);
      }
    }
  };

  /** A room's seats: those dropped too long freed, and players idle too long closed. */
  const housekeepSeats = (live: LiveRoom, at: number): void => {
    let freed = false;
    live.droppedAt.forEach((dropped, index) => {
      if (dropped !== null && at - dropped >= timing.seatHold) {
        freeSeat(live, index, 'lost');
        freed = true;
      }
    });
    if (freed) {
      sendRoster(live);
    }
    const taken = live.room.seats.filter((each) => each !== null).length;
    live.room.seats.forEach((held, index) => {
      const conn = live.conns[index];
      if (!held || !conn) {
        return;
      }
      const idle = ((live.room.tick - held.movedAt) * 1000) / TICK_RATE;
      if (idle >= (taken > 1 ? timing.idleTogether : timing.idleAlone)) {
        refuse(conn, 'idle', 'leave');
      }
    });
  };

  /**
   * Ping every socket that has answered its last ping: one not yet answered is timed from when it
   * went, so a stall shows as one long round trip, not as many.
   */
  const pingAll = (): void => {
    for (const conn of conns) {
      if (conn.closingSince === null && conn.pingSentAt === null) {
        conn.pingSentAt = now();
        conn.socket.ping();
      }
    }
  };

  /** Every seat with someone in it, and what its queue did since the last report. */
  const seatReports = (): SeatReport[] =>
    [...rooms.values()].flatMap((live) =>
      live.room.seats.flatMap((seat, index) => {
        if (!seat) {
          return [];
        }
        const { longestGap, cushionMost, fold, ...counts } = live.minutes[index];
        return [
          {
            room: live.room.code,
            seat: index,
            connected: seat.connected,
            ...counts,
            longestGapMs: Math.round((longestGap * 1000) / TICK_RATE),
            cushion: seat.queue.cushion,
            cushionMost: Math.max(cushionMost, seat.queue.cushion),
            ...minuteFields(fold),
            lookBack: lookFields(live.looks[index].minute),
          },
        ];
      }),
    );

  const report = (): void => {
    const since = Object.fromEntries(
      Object.entries(totals).map(([key, value]) => [key, value - reported[key as keyof Totals]]),
    );
    const memory = process.memoryUsage();
    log('load', {
      rooms: rooms.size,
      seats: seats(),
      players: players(),
      sockets: conns.size,
      waiting: waitingCount(),
      takingRooms: takingRooms(),
      slowestTickMs: Number(slowestTick.toFixed(2)),
      longestGcMs: Number(longestGc.toFixed(2)),
      loopDelayP99Ms: Number(loopDelayMs(loopDelay.percentile(99)).toFixed(2)),
      loopDelayMaxMs: Number(loopDelayMs(loopDelay.max).toFixed(2)),
      rssMb: Number((memory.rss / 2 ** 20).toFixed(1)),
      heapMb: Number((memory.heapUsed / 2 ** 20).toFixed(1)),
      ...since,
      gcMs: Number((since.gcMs ?? 0).toFixed(1)),
      bySeat: seatReports(),
    });
    for (const live of rooms.values()) {
      live.minutes = live.minutes.map(() => QUIET_MINUTE);
      live.looks.forEach(({ minute }) => clearLooks(minute));
    }
    reported = { ...totals };
    reportedAt = now();
    slowestTick = 0;
    longestGc = 0;
    loopDelay.reset();
  };

  let loop: { stop: () => void } | null = null;
  const timers: ReturnType<typeof setInterval>[] = [];

  const listen = ({ port = config.port, host }: ListenParams = {}): Promise<number> =>
    new Promise((resolve, reject) => {
      httpServer.once('error', reject);
      httpServer.listen(port, host, () => {
        httpServer.off('error', reject);
        loopDelay.enable();
        collections.observe({ entryTypes: ['gc'] });
        loop = startTickLoop({
          step: STEP_MS,
          catchUp: limits.catchUp,
          now,
          tick,
          dropped: (ticks) => {
            totals.dropped += ticks;
            log('ticks-dropped', { ticks });
          },
        });
        reportedAt = now();
        timers.push(
          setInterval(housekeep, timing.housekeeping),
          setInterval(pingAll, timing.ping),
          setInterval(report, timing.report),
        );
        const { port: bound } = httpServer.address() as AddressInfo;
        log('listening', {
          port: bound,
          character: config.character,
          maxRooms: config.maxRooms,
          levels: [...setups.keys()],
          origins: [...config.origins],
          clientIpHeader: config.clientIpHeader,
          rules: versions.rules,
          content: versions.content,
        });
        resolve(bound);
      });
    });

  const stop = (): Promise<void> => {
    stopped ??= new Promise<void>((resolve) => {
      stopping = true;
      loop?.stop();
      timers.forEach(clearInterval);
      loopDelay.disable();
      collections.disconnect();
      log('stopping', { rooms: rooms.size, sockets: conns.size });
      for (const conn of conns) {
        closeConn(conn, { code: RESTARTING, reason: 'restarting', fate: 'keep' });
      }
      for (const live of rooms.values()) {
        endSeats(live, 'restarting');
        forget(live);
      }
      const finish = (): void => {
        clearInterval(waiting);
        for (const conn of conns) {
          conn.socket.terminate();
        }
        httpServer.close(() => {
          log('stopped');
          resolve();
        });
        httpServer.closeAllConnections();
      };
      const began = now();
      const waiting = setInterval(() => {
        if (conns.size === 0 || now() - began >= timing.closeGrace) {
          finish();
        }
      }, 10);
    });

    return stopped;
  };

  return { listen, stop, health };
}
