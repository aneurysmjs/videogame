import WebSocket from 'ws';
import {
  type ClientMessage,
  encodeMessage,
  type InputMessage,
  type PlayerInput,
  PROTOCOL_VERSION,
  readServerMessage,
  type ReportMessage,
  type ServerMessage,
  type Versions,
} from '@/modules/game/lib/online/protocol';
import { signTicket, type TicketClaims } from './tickets';

/**
 * A scripted client of the game server: a socket that speaks the protocol, for the tests with real
 * sockets, for trying the server alone (`pnpm server:client`), and for the load test. It reads the
 * server's messages with the site's own reader (`readServerMessage`), and walks a player about at
 * random, 60 inputs a second, as a page would send them.
 */

export interface ScriptedClientParams {
  /** The server's WebSocket address: `ws://127.0.0.1:4002/play`. */
  url: string;
  /** The page it says it comes from, or none, as a program that is not a browser. */
  origin?: string;
  /** The address the server is told it comes from, as nginx tells it (`X-Real-IP`). */
  address?: string;
  /**
   * The header that carries `address`: `X-Real-IP` unless given, as the server's
   * `CLIENT_IP_HEADER` names it. Through nginx, which writes `X-Real-IP` itself, the load test
   * names one nginx passes on as it is (`X-Load-Address`), and the server is told to read that.
   */
  addressHeader?: string;
  /**
   * Whether every message is read and kept (the tests'), or only the states' ticks counted
   * (the load test's, which reads thousands a second).
   */
  keep?: boolean;
}

export interface Closed {
  code: number;
  reason: string;
}

/** What one client counted of its states: how many, and how unevenly they came. */
export interface StateCounts {
  states: number;
  /** Ticks the states skipped over: states the server did not send, or that were lost. */
  missed: number;
  /** The longest wait between two states, in milliseconds. */
  longestGap: number;
  /** The newest state's tick. */
  tick: number;
}

export interface ScriptedClient {
  socket: WebSocket;
  /** Every message read, in order (with `keep`). */
  messages: ServerMessage[];
  /** Frames the site's reader refused: none from a working server. */
  unread: string[];
  counts: StateCounts;
  opened: Promise<void>;
  closed: Promise<Closed>;
  /** The next message, after the last one `next` gave, that `accept` takes. */
  next: (accept: (message: ServerMessage) => boolean, wait?: number) => Promise<ServerMessage>;
  send: (message: ClientMessage) => void;
  sendText: (text: string) => void;
  close: () => void;
}

/** A state's tick, read without parsing the whole state: the load test reads many. */
const STATE_TICK = /^\{"t":"state","tick":(\d+),/;

/** Open a socket to the server. */
export function connect({
  url,
  origin,
  address,
  addressHeader = 'X-Real-IP',
  keep = true,
}: ScriptedClientParams): ScriptedClient {
  const socket = new WebSocket(url, {
    origin,
    headers: address ? { [addressHeader]: address } : {},
    perMessageDeflate: false,
  });
  const messages: ServerMessage[] = [];
  const unread: string[] = [];
  const counts: StateCounts = { states: 0, missed: 0, longestGap: 0, tick: -1 };
  let lastStateAt = 0;
  let read = 0;
  let waiters: (() => void)[] = [];

  const wake = (): void => {
    const woken = waiters;
    waiters = [];
    woken.forEach((waiter) => waiter());
  };

  const countState = (tick: number): void => {
    const at = performance.now();
    if (counts.tick >= 0) {
      counts.missed += Math.max(0, tick - counts.tick - 1);
      counts.longestGap = Math.max(counts.longestGap, at - lastStateAt);
    }
    counts.states += 1;
    counts.tick = tick;
    lastStateAt = at;
  };

  socket.on('message', (data) => {
    const text = data.toString();
    const tick = STATE_TICK.exec(text);
    if (tick) {
      countState(Number(tick[1]));
      if (!keep) {
        return;
      }
    }
    const message = readServerMessage(text);
    if (!message.ok) {
      unread.push(text);
    } else if (keep || message.message.t !== 'state') {
      messages.push(message.message);
    }
    wake();
  });
  socket.on('error', () => {});

  const opened = new Promise<void>((resolve, reject) => {
    socket.once('open', () => resolve());
    socket.once('unexpected-response', (_, response) =>
      reject(new Error(`refused: ${response.statusCode}`)),
    );
    socket.once('error', reject);
  });
  opened.catch(() => {});
  const closed = new Promise<Closed>((resolve) => {
    socket.once('close', (code, reason) => {
      wake();
      resolve({ code, reason: reason.toString() });
    });
  });

  const next = async (
    accept: (message: ServerMessage) => boolean,
    wait = 5000,
  ): Promise<ServerMessage> => {
    const deadline = performance.now() + wait;
    for (;;) {
      while (read < messages.length) {
        const message = messages[read++];
        if (accept(message)) {
          return message;
        }
      }
      const left = deadline - performance.now();
      if (left <= 0 || socket.readyState === WebSocket.CLOSED) {
        throw new Error(`no such message in ${wait} ms (socket ${socket.readyState})`);
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, left);
        waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  };

  const sendText = (text: string): void => {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(text);
    }
  };

  return {
    socket,
    messages,
    unread,
    counts,
    opened,
    closed,
    next,
    send: (message) => sendText(encodeMessage(message)),
    sendText,
    close: () => socket.close(),
  };
}

export interface TicketForParams {
  secret: string;
  server: string;
  account: string;
  handle?: string | null;
  /** The room it joins, or `null` to make one. */
  room: string | null;
  /** Its own id: unique, unless a test reuses one. */
  id?: string;
  /** When it was made, in milliseconds since 1970: now unless given. */
  at?: number;
}

let ticketCount = 0;

/** A ticket as the API makes one, signed here: the scripted client plays without the API. */
export function ticketFor({
  secret,
  server,
  account,
  handle = null,
  room,
  id,
  at = Date.now(),
}: TicketForParams): string {
  const iat = Math.floor(at / 1000);
  ticketCount += 1;
  const claims: TicketClaims = {
    sub: account,
    handle,
    aud: server,
    room,
    iat,
    exp: iat + 60,
    jti: id ?? `${account}-${iat}-${ticketCount}-${Math.random().toString(36).slice(2)}`,
  };

  return signTicket(claims, secret);
}

export interface HelloParams {
  versions: Versions;
  ticket: string;
  /** The room to join, or `null` to make one on `level`. */
  room: string | null;
  level?: string;
}

/** The `hello` that makes a room (with `room: null`) or joins one. */
export function helloWith({ versions, ticket, room, level = 'yard' }: HelloParams): ClientMessage {
  return room === null
    ? { t: 'hello', v: PROTOCOL_VERSION, ...versions, ticket, room: null, level }
    : { t: 'hello', v: PROTOCOL_VERSION, ...versions, ticket, room };
}

/**
 * Input `seq`, standing still unless `change` says otherwise, sent now on this process's clock
 * unless `change` gives its `at`.
 */
export function inputAt(
  seq: number,
  change: Partial<Omit<InputMessage, 't' | 'seq'>> = {},
): ClientMessage {
  return {
    t: 'input',
    seq,
    forward: 0,
    strafe: 0,
    turn: 0,
    jump: false,
    yaw: 0,
    pointing: null,
    at: Math.round(performance.now()),
    ...change,
  };
}

/**
 * Report `seq` of a page: 5 s of a steady, visible page that sent no input and has heard nothing
 * yet, unless `change` says otherwise.
 */
export function reportAt(
  seq: number,
  change: Partial<Omit<ReportMessage, 't' | 'seq'>> = {},
): ClientMessage {
  return {
    t: 'report',
    seq,
    ms: 5000,
    frames: 300,
    frameMostMs: 17,
    stepsLost: 0,
    hiddenMs: 0,
    hides: 0,
    inputs: 0,
    moving: 0,
    menu: 0,
    rules: [0, 0],
    network: [0, 0],
    networkAt: null,
    snaps: 0,
    aheadMs: null,
    aheadMostMs: null,
    rttMs: null,
    rttMostMs: null,
    stateGapMostMs: 0,
    marks: 0,
    markMs: null,
    ...change,
  };
}

/** A small seeded random source (mulberry32): the same walk for the same seed. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** A walk at random: each call is the next step's input. */
export type Walk = () => PlayerInput;

/**
 * A player walking about at random: she keeps a direction for half a second to two seconds, then
 * picks another, turns now and then, and jumps about every two seconds. Angles are sent wrapped to
 * within a turn, as the site sends them.
 */
export function randomWalk(seed: number): Walk {
  const random = seededRandom(seed);
  const pick = (): -1 | 0 | 1 => (Math.floor(random() * 3) - 1) as -1 | 0 | 1;
  let seq = 0;
  let yaw = random() * 2 * Math.PI - Math.PI;
  let forward = pick();
  let strafe = pick();
  let turn: -1 | 0 | 1 = 0;
  let keep = 0;

  return () => {
    if (keep <= 0) {
      forward = pick();
      strafe = pick();
      turn = random() < 0.3 ? pick() : 0;
      keep = 30 + Math.floor(random() * 90);
    }
    keep -= 1;
    yaw += (random() - 0.5) * 0.05;
    yaw = yaw > Math.PI ? yaw - 2 * Math.PI : yaw <= -Math.PI ? yaw + 2 * Math.PI : yaw;
    seq += 1;

    return {
      seq,
      forward,
      strafe,
      turn,
      jump: random() < 1 / 120,
      yaw,
      pointing: random() < 0.5 ? null : yaw,
    };
  };
}

export interface DriveParams {
  /** Inputs a second for each client. */
  rate?: number;
  /** How often each client pings, in milliseconds. */
  pingEvery?: number;
}

/** A set of clients being driven: their inputs and pings sent on time. */
export interface Driver {
  add: (client: ScriptedClient, walk: Walk) => void;
  stop: () => void;
}

/**
 * Send each added client's inputs at `rate` a second, and a ping every `pingEvery`, from one timer
 * for them all. A client late to send (its process was busy) catches up with at most 8 inputs at
 * once, the most a server's queue keeps.
 */
export function drive({ rate = 60, pingEvery = 2000 }: DriveParams = {}): Driver {
  interface Driven {
    client: ScriptedClient;
    walk: Walk;
    since: number;
    sent: number;
    pinged: number;
  }
  const driven: Driven[] = [];
  const timer = setInterval(
    () => {
      const at = performance.now();
      for (const each of driven) {
        if (each.client.socket.readyState !== WebSocket.OPEN) {
          continue;
        }
        const due = Math.floor(((at - each.since) * rate) / 1000) - each.sent;
        for (let sent = 0; sent < Math.min(due, 8); sent++) {
          each.client.send({ t: 'input', ...each.walk(), at: Math.round(at) });
        }
        each.sent += due;
        if (at - each.pinged >= pingEvery) {
          each.pinged = at;
          each.client.send({ t: 'ping', at: Math.round(at) });
        }
      }
    },
    1000 / rate / 2,
  );

  return {
    add: (client, walk) => {
      const at = performance.now();
      driven.push({ client, walk, since: at, sent: 0, pinged: at });
    },
    stop: () => clearInterval(timer),
  };
}
