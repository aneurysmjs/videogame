import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/lib/apiClient';
import type { PlayTicket } from '@/modules/game/infra/play.types';
import {
  type ConnectionStatus,
  createPlayConnection,
  type PlayConnectionDeps,
  type PlayConnectionEvents,
  type PageVisibility,
  type SocketHandlers,
} from '@/modules/game/infra/playConnection';
import type { PlayDestination } from '@/modules/game/infra/playTickets';
import {
  CLOSE_CODES,
  type ClientMessage,
  encodeMessage,
  type InputMessage,
  type ReportMessage,
  RESTARTING,
  type RosterSeat,
  type ServerMessage,
  type StateMessage,
  type WelcomeMessage,
} from '@/modules/game/lib/online/protocol';
import { NOTHING_PRESSED } from '@/modules/game/lib/onlineClient/inputs';

/** A socket that stands in for the browser's: what it was opened to, and what was sent on it. */
interface FakeSocket {
  url: string;
  handlers: SocketHandlers;
  sent: ClientMessage[];
  closed: boolean;
}

const VERSIONS = { rules: 'rules1', content: 'content1' };
const URL_A = 'ws://localhost:4802/play';

const WELCOME: WelcomeMessage = {
  t: 'welcome',
  v: 3,
  room: 'L2345A',
  level: 'yard',
  seats: [{ name: 'ana', connected: true }, null],
  you: 0,
  tick: 100,
  tickRate: 60,
  sendRate: 60,
  returning: false,
  resume: 'resume-token',
};

const STATE: ServerMessage = {
  t: 'state',
  tick: 101,
  seats: [
    {
      connected: true,
      ack: null,
      player: {
        position: { x: 0, y: 0, z: 0 },
        velocity: { x: 0, y: 0, z: 0 },
        grounded: true,
        facing: 0,
        jumpBuffer: 0,
        airTime: 0,
        airJumps: 0,
      },
    },
    null,
  ],
};

let sockets: FakeSocket[];
let tickets: { destination: PlayDestination; signal?: AbortSignal }[];
let answer: () => Promise<PlayTicket>;
let statuses: ConnectionStatus['kind'][];
let endings: string[];
let page: EventTarget;
/** Whether the page is shown: a test hides it, then says so. */
let shown: EventTarget & { hidden: boolean };
/** When the test began, on the faked clock: the page's clock counts from it, as its own does. */
let clockStart: number;

function deps(): PlayConnectionDeps {
  return {
    openSocket: (url, handlers) => {
      const socket: FakeSocket = { url, handlers, sent: [], closed: false };
      sockets.push(socket);
      return {
        send: (text) => socket.sent.push(JSON.parse(text) as ClientMessage),
        close: () => {
          socket.closed = true;
        },
      };
    },
    requestTicket: ({ destination, signal }) => {
      tickets.push({ destination, signal });
      return answer();
    },
    versions: VERSIONS,
    now: () => Date.now() - clockStart,
    random: () => 0.5,
    page,
    document: shown as PageVisibility,
  };
}

function connect(destination: PlayDestination, events: PlayConnectionEvents = {}) {
  return createPlayConnection(
    {
      uid: 'u1',
      destination,
      events: {
        ...events,
        onStatus: (status) => {
          statuses.push(status.kind);
          if (status.kind === 'ended') {
            endings.push(status.ending);
          }
        },
      },
    },
    deps(),
  );
}

const last = (): FakeSocket => sockets[sockets.length - 1];

/** The server's side of the last socket: it opens, and says each of `messages`. */
function serverSays(...messages: ServerMessage[]) {
  for (const message of messages) {
    last().handlers.onText(encodeMessage(message));
  }
}

async function seated(destination: PlayDestination = { room: null, level: 'yard' }) {
  const connection = connect(destination);
  await vi.advanceTimersByTimeAsync(0);
  last().handlers.onOpen();
  serverSays(WELCOME);
  return connection;
}

beforeEach(() => {
  vi.useFakeTimers();
  clockStart = Date.now();
  sockets = [];
  tickets = [];
  statuses = [];
  endings = [];
  page = new EventTarget();
  shown = Object.assign(new EventTarget(), { hidden: false });
  answer = async () => ({ ticket: 'the-ticket', expires_at: '', url: URL_A });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('joining', () => {
  it('makes a room: a ticket for it, then a socket to the server it names, saying hello', async () => {
    const onWelcome = vi.fn<(welcome: WelcomeMessage) => void>();
    connect({ room: null, level: 'yard' }, { onWelcome });
    expect(statuses).toEqual(['connecting']);
    await vi.advanceTimersByTimeAsync(0);

    expect(tickets.map(({ destination }) => destination)).toEqual([{ room: null, level: 'yard' }]);
    expect(last().url).toBe(URL_A);
    expect(last().sent).toEqual([]);
    last().handlers.onOpen();
    expect(last().sent).toEqual([
      { t: 'hello', v: 3, ...VERSIONS, ticket: 'the-ticket', room: null, level: 'yard' },
    ]);

    serverSays(WELCOME);
    expect(onWelcome).toHaveBeenCalledWith(WELCOME);
    expect(statuses).toEqual(['connecting', 'playing']);
  });

  it('joins a room by its code, never putting the ticket in the address', async () => {
    await seated({ room: 'L2345A' });
    expect(last().sent[0]).toEqual({
      t: 'hello',
      v: 3,
      ...VERSIONS,
      ticket: 'the-ticket',
      room: 'L2345A',
    });
    expect(last().url).not.toContain('the-ticket');
  });

  it('says why when the API gives no ticket', async () => {
    answer = () => Promise.reject(apiError(503, { message: 'off' }));
    connect({ room: null, level: 'yard' });
    await vi.advanceTimersByTimeAsync(0);
    answer = () => Promise.reject(new TypeError('Failed to fetch'));
    connect({ room: 'L2345A' });
    await vi.advanceTimersByTimeAsync(0);

    expect(endings).toEqual(['switched_off', 'api_unreachable']);
    expect(sockets).toEqual([]);
  });
});

describe('in the room', () => {
  it('sends each input with the next seq, wrapped, and nothing before the welcome', async () => {
    const connection = connect({ room: null, level: 'yard' });
    await vi.advanceTimersByTimeAsync(0);
    last().handlers.onOpen();
    connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: null });
    serverSays(WELCOME);
    connection.send({ intent: { ...NOTHING_PRESSED, forward: 1 }, yaw: 7, pointing: null });
    connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: -7 });

    const inputs = last().sent.filter((message) => message.t === 'input');
    expect(inputs.map((input) => input.seq)).toEqual([1, 2]);
    expect(inputs[0]).toMatchObject({ forward: 1 });
    expect(inputs[0].yaw).toBeCloseTo(7 - 2 * Math.PI);
    expect(inputs[1].pointing).toBeCloseTo(-7 + 2 * Math.PI);
  });

  it('gives back what it sent, as the server reads it, and null for nothing sent', async () => {
    const connection = connect({ room: null, level: 'yard' });
    await vi.advanceTimersByTimeAsync(0);
    last().handlers.onOpen();
    const before = connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: null });
    serverSays(WELCOME);
    const sent = connection.send({ intent: NOTHING_PRESSED, yaw: 0.1 + 0.2, pointing: 1 / 3 });
    connection.leave();
    const after = connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: null });

    const {
      t: _input,
      at: _at,
      ...read
    } = last().sent.find(
      (message): message is InputMessage => message.t === 'input',
    ) as InputMessage;
    expect(before).toBeNull();
    expect(sent).toStrictEqual(read);
    expect(sent).toMatchObject({ seq: 1 });
    expect(after).toBeNull();
  });

  it('pings every 2 s, and the pong gives the round trip', async () => {
    const connection = await seated();
    await vi.advanceTimersByTimeAsync(2_000);
    const ping = last().sent.find((message) => message.t === 'ping');
    expect(ping).toBeDefined();
    await vi.advanceTimersByTimeAsync(40);
    serverSays({ t: 'pong', at: (ping as { at: number }).at });

    expect(connection.stats().roundTrip).toBe(40);
  });

  it('hands on states and rosters, and counts what came in', async () => {
    const onState = vi.fn<(state: StateMessage) => void>();
    const onRoster = vi.fn<(seats: (RosterSeat | null)[]) => void>();
    connect({ room: null, level: 'yard' }, { onState, onRoster });
    await vi.advanceTimersByTimeAsync(0);
    last().handlers.onOpen();
    serverSays(WELCOME, STATE, STATE, { t: 'roster', seats: [null, null] });

    expect(onState).toHaveBeenCalledTimes(2);
    expect(onRoster).toHaveBeenCalledWith([null, null]);
  });

  it('goes on past a frame it cannot read, and counts it', async () => {
    const connection = await seated();
    last().handlers.onText('{"t":"scores"}');
    last().handlers.onText('not json');
    serverSays(STATE);

    expect(connection.stats()).toMatchObject({ unread: 2, states: { count: 1 } });
    expect(endings).toEqual([]);
  });

  it('ends at a welcome of another protocol version, offering a reload', async () => {
    connect({ room: null, level: 'yard' });
    await vi.advanceTimersByTimeAsync(0);
    last().handlers.onText(JSON.stringify({ ...WELCOME, v: 1 }));

    expect(endings).toEqual(['new_version']);
    expect(last().closed).toBe(true);
  });
});

describe('a drop', () => {
  it('returns to the seat with its token, on the same server, with no ticket', async () => {
    const connection = await seated();
    last().handlers.onClose(1006);
    expect(statuses.at(-1)).toBe('reconnecting');

    await vi.advanceTimersByTimeAsync(500);
    expect(sockets).toHaveLength(2);
    expect(tickets).toHaveLength(1);
    last().handlers.onOpen();
    expect(last()).toMatchObject({ url: URL_A });
    expect(last().sent).toEqual([
      { t: 'hello', v: 3, ...VERSIONS, resume: 'resume-token', room: 'L2345A' },
    ]);
    serverSays({ ...WELCOME, returning: true, resume: 'next-token' });
    connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: null });

    expect(statuses.at(-1)).toBe('playing');
    expect(last().sent.at(-1)).toMatchObject({ t: 'input', seq: 1 });
  });

  it('is what 10 s without a state is taken for', async () => {
    await seated();
    serverSays(STATE);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(sockets).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(sockets[0].closed).toBe(true);
    expect(statuses.at(-1)).toBe('reconnecting');
  });

  it('joins once with a new ticket when the seat is gone, then gives up', async () => {
    await seated();
    last().handlers.onClose(1006);
    await vi.advanceTimersByTimeAsync(500);
    last().handlers.onOpen();
    serverSays({ t: 'error', code: 'unauthorized' });
    last().handlers.onClose(CLOSE_CODES.unauthorized);
    await vi.advanceTimersByTimeAsync(0);

    expect(tickets.map(({ destination }) => destination)).toEqual([
      { room: null, level: 'yard' },
      { room: 'L2345A' },
    ]);
    last().handlers.onClose(1006);
    expect(endings).toEqual(['lost']);
  });

  it('finds the room gone after the server crashed, and ends', async () => {
    await seated();
    last().handlers.onClose(1006);
    await vi.advanceTimersByTimeAsync(500);
    last().handlers.onOpen();
    serverSays({ t: 'error', code: 'room_not_found' });
    last().handlers.onClose(CLOSE_CODES.room_not_found);

    expect(endings).toEqual(['room_gone']);
  });
});

describe('a close the server gave a reason for', () => {
  it('ends at the reason, and never reconnects by itself', async () => {
    await seated();
    serverSays({ t: 'error', code: 'replaced' });
    last().handlers.onClose(1006);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(endings).toEqual(['replaced']);
    expect(sockets).toHaveLength(1);
  });

  it('ends when the server restarts', async () => {
    await seated();
    last().handlers.onClose(RESTARTING);
    expect(endings).toEqual(['restarted']);
  });

  it('tries a refused ticket once more, then asks to sign in', async () => {
    connect({ room: 'L2345A' });
    await vi.advanceTimersByTimeAsync(0);
    last().handlers.onClose(CLOSE_CODES.unauthorized);
    await vi.advanceTimersByTimeAsync(0);
    last().handlers.onClose(CLOSE_CODES.unauthorized);

    expect(tickets).toHaveLength(2);
    expect(endings).toEqual(['sign_in']);
  });
});

describe('the report', () => {
  const reports = (): ReportMessage[] =>
    last().sent.filter((message): message is ReportMessage => message.t === 'report');

  /** The page hidden, or shown again, as the browser tells it. */
  function hide(hidden: boolean) {
    shown.hidden = hidden;
    shown.dispatchEvent(new Event('visibilitychange'));
  }

  it('goes every 5 s once seated, and not before', async () => {
    connect({ room: null, level: 'yard' });
    await vi.advanceTimersByTimeAsync(0);
    last().handlers.onOpen();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(reports()).toEqual([]);

    serverSays(WELCOME);
    await vi.advanceTimersByTimeAsync(10_000);

    // Each says the last input it covers: none yet.
    expect(reports().map((report) => [report.seq, report.ms])).toEqual([
      [0, 10_000],
      [0, 5_000],
    ]);
  });

  it('says the inputs it sent, those asking to move, and those with the menu open', async () => {
    const connection = await seated();
    await vi.advanceTimersByTimeAsync(1_234);
    connection.send({ intent: { ...NOTHING_PRESSED, forward: 1 }, yaw: 0, pointing: null });
    connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: null, menu: true });
    connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: null });
    await vi.advanceTimersByTimeAsync(5_000 - 1_234);

    // Each input says when it went, on the page's clock.
    expect(
      last()
        .sent.filter((message): message is InputMessage => message.t === 'input')
        .map((input) => input.at),
    ).toEqual([1_234, 1_234, 1_234]);
    expect(reports()[0]).toMatchObject({ inputs: 3, moving: 1, menu: 1 });
  });

  it('says the frames, corrections, marks and round trip the page noted', async () => {
    const connection = await seated();
    connection.noteFrame({ at: 100, ahead: 50 });
    connection.noteFrame({ at: 117, ahead: 60 });
    connection.noteFrame({ at: 717, ahead: 40 });
    await vi.advanceTimersByTimeAsync(300);
    const position = { x: 13.6, y: 0, z: -8.44 };
    connection.noteCorrection({
      kind: 'network',
      size: 0.25,
      snapped: false,
      position,
      pending: 7,
    });
    connection.noteCorrection({ kind: 'rules', size: 3, snapped: true, position, pending: 0 });
    await vi.advanceTimersByTimeAsync(900);
    connection.noteMark();
    await vi.advanceTimersByTimeAsync(400);
    connection.noteMark();
    await vi.advanceTimersByTimeAsync(2_000 - 1_600);
    const ping = last().sent.find((message) => message.t === 'ping') as { at: number };
    await vi.advanceTimersByTimeAsync(40);
    serverSays({ t: 'pong', at: ping.at });
    await vi.advanceTimersByTimeAsync(5_000 - 2_040);

    expect(reports()[0]).toMatchObject({
      frames: 3,
      frameMostMs: 600,
      stepsLost: 21,
      aheadMs: 40,
      aheadMostMs: 60,
      network: [1, 25],
      networkAt: { ms: 300, x: 13.6, y: 0, z: -8.4, pending: 7 },
      rules: [1, 300],
      snaps: 1,
      rttMs: 40,
      rttMostMs: 40,
      marks: 2,
      markMs: 1_200,
    });
  });

  it('goes as the page is hidden or shown, and within a second of another, when the second is up', async () => {
    await seated();
    await vi.advanceTimersByTimeAsync(2_000);
    hide(true);
    await vi.advanceTimersByTimeAsync(500);
    hide(false);

    expect(reports()).toMatchObject([{ ms: 2_000, hides: 1, hiddenMs: 0 }]);

    await vi.advanceTimersByTimeAsync(499);

    expect(reports()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(1);

    // The page shown again, a second after the hide's report.
    expect(reports()).toMatchObject([
      { ms: 2_000, hides: 1 },
      { ms: 1_000, hides: 0, hiddenMs: 500 },
    ]);

    await vi.advanceTimersByTimeAsync(2_000);

    expect(reports().at(-1)).toMatchObject({ ms: 2_000, hiddenMs: 0 });
  });

  it('sends the changes within a second as one report, and never two within a second', async () => {
    await seated();
    await vi.advanceTimersByTimeAsync(2_000);
    hide(true);
    for (const hidden of [false, true, false]) {
      await vi.advanceTimersByTimeAsync(200);
      hide(hidden);
    }
    await vi.advanceTimersByTimeAsync(400);

    // Shown at 2.2 s, hidden at 2.4 s, shown at 2.6 s: 0.4 s hidden after the first report.
    expect(reports()).toMatchObject([
      { ms: 2_000, hides: 1, hiddenMs: 0 },
      { ms: 1_000, hides: 1, hiddenMs: 400 },
    ]);
  });

  it('does not keep a report at a change of visibility from the interval’s, nor send it twice', async () => {
    await seated();
    await vi.advanceTimersByTimeAsync(4_500);
    hide(true);
    await vi.advanceTimersByTimeAsync(200);
    hide(false);
    await vi.advanceTimersByTimeAsync(2_000);

    // The hide's at 4.5 s; the interval's at 5 s waits, and goes with the show's at 5.5 s.
    expect(reports()).toMatchObject([
      { ms: 4_500, hides: 1 },
      { ms: 1_000, hides: 0, hiddenMs: 200 },
    ]);
  });

  it('goes as she leaves, before the leave, even right after another', async () => {
    const connection = await seated();
    await vi.advanceTimersByTimeAsync(5_000);
    await vi.advanceTimersByTimeAsync(200);
    connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: null });
    connection.leave();

    expect(last().sent.slice(-2)).toEqual([
      expect.objectContaining({ t: 'report', seq: 1, ms: 200, inputs: 1 }),
      { t: 'leave' },
    ]);
  });

  it('names the last input of its own socket, and stops with the connection', async () => {
    const connection = await seated();
    connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: null });
    connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: null });
    await vi.advanceTimersByTimeAsync(5_000);

    expect(reports().map((report) => report.seq)).toEqual([2]);

    last().handlers.onClose(1006);
    await vi.advanceTimersByTimeAsync(5_000);
    last().handlers.onOpen();
    serverSays({ ...WELCOME, returning: true });
    connection.send({ intent: NOTHING_PRESSED, yaw: 0, pointing: null });
    await vi.advanceTimersByTimeAsync(5_000);

    // The new socket's inputs count from 1 again, and so does what its report names.
    expect(reports().map((report) => report.seq)).toEqual([1]);

    connection.dispose();
    const sent = last().sent.length;
    await vi.advanceTimersByTimeAsync(60_000);

    expect(last().sent).toHaveLength(sent);
  });
});

describe('leaving', () => {
  it('tells the server, so the seat is freed at once', async () => {
    const connection = await seated();
    connection.leave();

    expect(last().sent.at(-1)).toEqual({ t: 'leave' });
    expect(last().closed).toBe(true);
    expect(endings).toEqual(['left']);
  });

  it('happens as the page goes', async () => {
    await seated();
    page.dispatchEvent(new Event('pagehide'));

    expect(last().sent.at(-1)).toEqual({ t: 'leave' });
    expect(endings).toEqual(['left']);
  });

  it('on dispose, leaves and says nothing more, even with a ticket on its way', async () => {
    const connection = connect({ room: null, level: 'yard' });
    connection.dispose();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(tickets[0].signal?.aborted).toBe(true);
    expect(sockets).toEqual([]);
    expect(statuses).toEqual(['connecting']);
  });

  it('on dispose while seated, sends leave and stops every timer', async () => {
    const connection = await seated();
    connection.dispose();
    const sent = last().sent.length;
    await vi.advanceTimersByTimeAsync(60_000);

    expect(last().sent.at(-1)).toEqual({ t: 'leave' });
    expect(last().sent).toHaveLength(sent);
    expect(statuses).toEqual(['connecting', 'playing']);
  });
});
