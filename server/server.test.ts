// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadPhysics, type RapierModule } from '@/modules/game/engine/physicsWorld';
import { levelOf, type Loadout } from '@/modules/game/lib/content';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import { defaultLoadout } from '@/modules/game/lib/loadout';
import {
  CLOSE_CODES,
  type ServerMessage,
  type StateMessage,
  type Versions,
  type WelcomeMessage,
} from '@/modules/game/lib/online/protocol';
import { stepRoom } from '@/modules/game/lib/online/room';
import { type RoomSetup, roomSetupOf } from '@/modules/game/lib/online/roomSetup';
import { clearLine } from '@/modules/game/lib/ray';
import { connect, helloWith, inputAt, reportAt, type ScriptedClient, ticketFor } from './client';
import type { PlayConfig } from './config';
import {
  createPlayServer,
  type Health,
  type Limits,
  type PlayServerParams,
  type Timing,
} from './server';
import EXAMPLE from './ticket-example.json';

/**
 * The game server with real sockets: a server on a free port, scripted clients that speak the
 * protocol, and tickets signed by the test. Timers the plan sets in seconds or minutes are
 * shortened here, so each case takes a moment.
 */

const SECRET = 'a-secret-of-thirty-two-bytes-for-tests';
const SERVER = 'test1';
const VERSIONS: Versions = { rules: '0123456789abcdef', content: 'fedcba9876543210' };
const LEVEL = 'test-level';
const SETUP: RoomSetup = roomSetupOf(TEST_CONTENT, LEVEL);
const FLOOR = levelOf(TEST_CONTENT, LEVEL);
/** What everyone asks to play with unless a test says otherwise: the test player's own. */
const LOADOUT = defaultLoadout(TEST_CONTENT.characters[0]);

let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

const CONFIG: PlayConfig = {
  secret: SECRET,
  serverId: SERVER,
  character: 'T',
  origins: new Set(['https://videogame.jero.dev']),
  port: 0,
  maxRooms: 10,
  clientIpHeader: 'x-real-ip',
};

interface Started {
  url: string;
  lines: Record<string, unknown>[];
  health: () => Promise<Health>;
  stop: () => Promise<void>;
}

interface StartParams {
  config?: Partial<PlayConfig>;
  timing?: Partial<Timing>;
  limits?: Partial<Limits>;
  setups?: PlayServerParams['setups'];
  clock?: () => number;
  step?: PlayServerParams['step'];
}

const running: Started[] = [];
const clients: ScriptedClient[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) {
    client.socket.terminate();
  }
  await Promise.all(running.splice(0).map((server) => server.stop()));
});

async function start({
  config = {},
  timing = {},
  limits = {},
  setups = new Map([[LEVEL, SETUP]]),
  clock,
  step,
}: StartParams = {}): Promise<Started> {
  const lines: Record<string, unknown>[] = [];
  const server = createPlayServer({
    config: { ...CONFIG, ...config },
    versions: VERSIONS,
    setups,
    rapier,
    log: (event, fields = {}) => lines.push({ event, ...fields }),
    timing: { housekeeping: 10, ...timing },
    // A shed rule no stall trips: on a starved CPU, late ticks would refuse a test's Create.
    // Shedding has its own test.
    limits: { shed: { ticks: 300, most: 300 }, ...limits },
    clock,
    step,
  });
  const port = await server.listen({ port: 0, host: '127.0.0.1' });
  const started: Started = {
    url: `ws://127.0.0.1:${port}/play`,
    lines,
    health: async () => (await fetch(`http://127.0.0.1:${port}/health`)).json() as Promise<Health>,
    stop: () => server.stop(),
  };
  running.push(started);

  return started;
}

interface OpenParams {
  address?: string;
  /** The header the address goes in: `X-Real-IP` unless given. */
  addressHeader?: string;
  origin?: string;
}

/** A client of `server`, open, from its own address unless given one. */
async function open(
  server: Started,
  { address, addressHeader, origin }: OpenParams = {},
): Promise<ScriptedClient> {
  const client = connect({
    url: server.url,
    address: address ?? `198.51.100.${clients.length + 1}`,
    addressHeader,
    origin,
  });
  clients.push(client);
  await client.opened;

  return client;
}

interface SayHelloParams {
  account: string;
  room: string | null;
  handle?: string | null;
  /** The room the ticket names, when not the one asked for. */
  ticketRoom?: string | null;
  ticket?: string;
  loadout?: Loadout;
}

function sayHello(
  client: ScriptedClient,
  { account, room, handle = null, ticketRoom, ticket, loadout = LOADOUT }: SayHelloParams,
): void {
  const signed =
    ticket ??
    ticketFor({
      secret: SECRET,
      server: SERVER,
      account,
      handle,
      room: ticketRoom === undefined ? room : ticketRoom,
    });
  client.send(helloWith({ versions: VERSIONS, ticket: signed, room, level: LEVEL, loadout }));
}

const isWelcome = (message: ServerMessage): message is WelcomeMessage => message.t === 'welcome';
const isState = (message: ServerMessage): message is StateMessage => message.t === 'state';

/** `client`'s player seated: its `welcome`. */
async function seated(client: ScriptedClient, params: SayHelloParams): Promise<WelcomeMessage> {
  sayHello(client, params);
  return (await client.next(isWelcome)) as WelcomeMessage;
}

/** Ana makes a room and Ben joins it, both welcomed: other accounts, with `also`. */
async function twoInARoom(server: Started, also = '') {
  const ana = await open(server);
  const anaWelcome = await seated(ana, { account: `ana${also}`, room: null, handle: 'Ana_G' });
  const ben = await open(server);
  const benWelcome = await seated(ben, { account: `ben${also}`, room: anaWelcome.room });

  return { ana, ben, room: anaWelcome.room, anaWelcome, benWelcome };
}

interface RefusedAs {
  code: number;
  error: string | undefined;
}

/** How the server closed `client`: the close code, and the `error` it sent first. */
async function refusedAs(client: ScriptedClient): Promise<RefusedAs> {
  const { code } = await client.closed;
  const error = client.messages.find((message) => message.t === 'error');

  return { code, error: error?.t === 'error' ? error.code : undefined };
}

/** The newest state `client` has had, after waiting for one more. */
async function newestState(client: ScriptedClient): Promise<StateMessage> {
  await client.next(isState);
  return client.messages.filter(isState).at(-1) as StateMessage;
}

/**
 * The way to run from `from` with nothing in front for 4 m, as an input's `yaw`: a room starts its
 * players out of each other's sight, often with a wall close by, and somewhere else each time.
 */
function openWay(from: Vec3 | undefined): number {
  const ways = Array.from({ length: 16 }, (_, at) => (at * Math.PI) / 8);
  const way = ways.find((yaw) => {
    const ahead = { x: -Math.sin(yaw), z: -Math.cos(yaw) };

    return [-0.6, 0, 0.6].every((side) => {
      const at = (along: number, y: number) => ({
        x: (from?.x ?? 0) + ahead.x * along - ahead.z * side,
        y: (from?.y ?? 0) + y,
        z: (from?.z ?? 0) + ahead.z * along + ahead.x * side,
      });
      const end = at(4, 0);

      return (
        Math.max(Math.abs(end.x), Math.abs(end.z)) < FLOOR.halfExtent &&
        [0.1, 1, 1.7].every((y) => clearLine(at(0, y), at(4, y), FLOOR.blocks))
      );
    });
  });
  if (way === undefined) {
    throw new Error('No way is open from where she starts.');
  }

  return way;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Line = Record<string, unknown>;

/** The first line of `server`'s log that `matches`, waited for. */
async function lineOf(server: Started, matches: (line: Line) => boolean, ms = 2000): Promise<Line> {
  for (let waited = 0; waited <= ms; waited += 20) {
    const line = server.lines.find(matches);
    if (line) {
      return line;
    }
    await pause(20);
  }
  throw new Error(`no such line in ${ms} ms`);
}

/** Every `seat-ended` line `server` has logged. */
const seatsEnded = (server: Started): Line[] =>
  server.lines.filter((line) => line.event === 'seat-ended');

describe('two players', () => {
  it('meet by a room code, each welcomed with the roster, a resume token and the rates', async () => {
    const server = await start();
    const { ana, ben, room, anaWelcome, benWelcome } = await twoInARoom(server);

    expect(room).toMatch(/^T[2-9A-HJ-NP-Z]{5}$/);
    expect(anaWelcome).toMatchObject({
      v: 5,
      level: LEVEL,
      you: 0,
      seats: [{ name: 'Ana_G', connected: true, loadout: LOADOUT }, null],
      tickRate: 60,
      sendRate: 60,
      returning: false,
    });
    expect(benWelcome).toMatchObject({
      you: 1,
      seats: [
        { name: 'Ana_G', connected: true, loadout: LOADOUT },
        { name: null, connected: true, loadout: LOADOUT },
      ],
      returning: false,
    });
    expect(anaWelcome.resume).not.toBe(benWelcome.resume);
    const roster = await ana.next((message) => message.t === 'roster');
    expect(roster).toEqual({
      t: 'roster',
      seats: [
        { name: 'Ana_G', connected: true, loadout: LOADOUT },
        { name: null, connected: true, loadout: LOADOUT },
      ],
    });
    expect(ben.unread).toEqual([]);
  });

  it('each see the other move, by the server’s rules, one state a tick', async () => {
    const server = await start();
    const { ana, ben } = await twoInARoom(server);
    const before = await newestState(ben);
    const yaw = openWay(before.seats[0]?.player.position);
    for (let seq = 1; seq <= 30; seq++) {
      ana.send(inputAt(seq, { forward: 1, yaw }));
      await pause(1000 / 60);
    }
    await pause(100);
    const after = await newestState(ben);
    const start0 = before.seats[0]?.player.position;
    const end0 = after.seats[0]?.player.position;

    expect(start0 && end0 && Math.hypot(end0.x - start0.x, end0.z - start0.z)).toBeGreaterThan(1);
    expect(after.seats[0]?.ack).toBe(30);
    expect(after.seats[1]?.ack).toBeNull();
    expect(after.seats[1]?.player.position).toEqual(before.seats[1]?.player.position);
    // Every tick's state, to both: none skipped on a quiet machine.
    const ticks = ben.messages.filter(isState).map((state) => state.tick);
    expect(ticks.every((tick, at) => at === 0 || tick === ticks[at - 1] + 1)).toBe(true);
    expect(ana.unread).toEqual([]);
    expect(ben.unread).toEqual([]);
  });

  it('answer a ping with its time', async () => {
    const server = await start();
    const { ana } = await twoInARoom(server);
    ana.send({ t: 'ping', at: 1234.5 });

    expect(await ana.next((message) => message.t === 'pong')).toEqual({ t: 'pong', at: 1234.5 });
  });

  it('turn a third away: room_full', async () => {
    const server = await start();
    const { room } = await twoInARoom(server);
    const cy = await open(server);
    sayHello(cy, { account: 'cy', room });

    expect(await refusedAs(cy)).toEqual({ code: CLOSE_CODES.room_full, error: 'room_full' });
  });

  it('leaving frees the seat at once, and the other is told', async () => {
    const server = await start();
    const { ana, ben } = await twoInARoom(server);
    await ana.next((message) => message.t === 'roster');
    ben.send({ t: 'leave' });

    expect((await ben.closed).code).toBe(1000);
    expect(await ana.next((message) => message.t === 'roster')).toEqual({
      t: 'roster',
      seats: [{ name: 'Ana_G', connected: true, loadout: LOADOUT }, null],
    });
  });
});

describe('a loadout', () => {
  it('she may not have is refused: her character’s own, told in her welcome and to the others', async () => {
    const server = await start();
    const ana = await open(server);
    const lie: Loadout = { ...LOADOUT, weapons: ['no-such-weapon'] };
    const welcome = await seated(ana, { account: 'ana', room: null, loadout: lie });
    const ben = await open(server);
    const other = await seated(ben, { account: 'ben', room: welcome.room });

    expect(welcome).toMatchObject({ loadoutRefused: true, seats: [{ loadout: LOADOUT }, null] });
    expect(other).toMatchObject({ loadoutRefused: false });
    expect(other.seats[0]).toMatchObject({ loadout: LOADOUT });
  });
});

describe('dropping and returning', () => {
  it('a dropped player is shown reconnecting, and returns to her seat where she stood', async () => {
    const server = await start();
    const { ana, ben, room, benWelcome } = await twoInARoom(server);
    for (let seq = 1; seq <= 20; seq++) {
      ben.send(inputAt(seq, { strafe: 1 }));
      await pause(1000 / 60);
    }
    await pause(200);
    ben.socket.terminate();

    const dropped = await ana.next(
      (message) => message.t === 'roster' && message.seats[1]?.connected === false,
    );
    // Waiting for his inputs, the server held him mid-stride; dropped, he slows to a stop.
    await pause(200);
    const where = (await newestState(ana)).seats[1]?.player.position;
    expect(dropped).toEqual({
      t: 'roster',
      seats: [
        { name: 'Ana_G', connected: true, loadout: LOADOUT },
        { name: null, connected: false, loadout: LOADOUT },
      ],
    });
    expect((await newestState(ana)).seats[1]).toMatchObject({ connected: false });

    const back = await open(server, { address: '198.51.100.2' });
    back.send({ t: 'hello', v: 5, ...VERSIONS, resume: benWelcome.resume, room });
    const welcome = (await back.next(isWelcome)) as WelcomeMessage;

    expect(welcome).toMatchObject({ you: 1, returning: true });
    expect(welcome.resume).not.toBe(benWelcome.resume);
    expect((await newestState(back)).seats[1]?.player.position).toEqual(where);
    expect(
      await ana.next((message) => message.t === 'roster' && message.seats[1]?.connected === true),
    ).toBeTruthy();
  });

  it('a seat not returned to in time is freed, and its token dies with it', async () => {
    const server = await start({ timing: { seatHold: 150 } });
    const { ana, ben, room, benWelcome } = await twoInARoom(server);
    ben.socket.terminate();
    await ana.next((message) => message.t === 'roster' && message.seats[1] === null, 2000);
    const late = await open(server);
    late.send({ t: 'hello', v: 5, ...VERSIONS, resume: benWelcome.resume, room });

    expect(await refusedAs(late)).toEqual({
      code: CLOSE_CODES.unauthorized,
      error: 'unauthorized',
    });
  });

  it('a room nobody is connected to is gone after its wait, and its code with it', async () => {
    const server = await start({ timing: { emptyRoom: 150 } });
    const { ana, ben, room } = await twoInARoom(server);
    ana.send({ t: 'leave' });
    ben.send({ t: 'leave' });
    await Promise.all([ana.closed, ben.closed]);
    await pause(300);
    const cy = await open(server);
    sayHello(cy, { account: 'cy', room });

    expect(await refusedAs(cy)).toEqual({
      code: CLOSE_CODES.room_not_found,
      error: 'room_not_found',
    });
    expect(server.lines).toContainEqual({ event: 'room-gone', room, why: 'empty' });
  });

  it('a socket that goes silent is taken for a drop', async () => {
    const server = await start({ timing: { ping: 30, silence: 200 } });
    const { ana, ben } = await twoInARoom(server);
    // Its socket reads nothing more, so it answers no ping.
    (ben.socket as unknown as { _socket: { pause: () => void } })._socket.pause();

    expect(
      await ana.next(
        (message) => message.t === 'roster' && message.seats[1]?.connected === false,
        2000,
      ),
    ).toBeTruthy();
  });
});

describe('one account', () => {
  it('a second tab takes the seat back, and the first is told it was replaced', async () => {
    const server = await start();
    const { ana, room } = await twoInARoom(server);
    const tab = await open(server, { address: '198.51.100.9' });
    const welcome = await seated(tab, { account: 'ana', room, handle: 'Ana_G' });

    expect(welcome).toMatchObject({ you: 0, returning: true });
    expect(await refusedAs(ana)).toEqual({ code: CLOSE_CODES.replaced, error: 'replaced' });
  });

  it('making a room elsewhere frees the seat she held', async () => {
    const server = await start();
    const { ana, ben } = await twoInARoom(server);
    const tab = await open(server);
    const welcome = await seated(tab, { account: 'ben', room: null });

    expect(welcome.you).toBe(0);
    expect(await refusedAs(ben)).toEqual({ code: CLOSE_CODES.replaced, error: 'replaced' });
    expect(
      await ana.next((message) => message.t === 'roster' && message.seats[1] === null),
    ).toBeTruthy();
  });
});

describe('tickets', () => {
  /** A ticket's `hello`, and how the server answered it. */
  async function answered(server: Started, params: SayHelloParams): Promise<RefusedAs> {
    const client = await open(server);
    sayHello(client, params);
    return refusedAs(client);
  }

  const UNAUTHORIZED = { code: CLOSE_CODES.unauthorized, error: 'unauthorized' };

  it('a ticket that is not one, or is forged, is unauthorized', async () => {
    const server = await start();
    const forged = ticketFor({
      secret: `${SECRET}-other`,
      server: SERVER,
      account: 'ana',
      room: null,
    });

    expect(await answered(server, { account: 'ana', room: null, ticket: 'not.a.ticket' })).toEqual(
      UNAUTHORIZED,
    );
    expect(await answered(server, { account: 'ana', room: null, ticket: forged })).toEqual(
      UNAUTHORIZED,
    );
    expect(server.lines.filter((line) => line.event === 'ticket-refused')).toEqual([
      { event: 'ticket-refused', conn: 1, why: 'malformed' },
      { event: 'ticket-refused', conn: 2, why: 'signature' },
    ]);
  });

  it('an expired ticket is unauthorized', async () => {
    const server = await start();
    const ticket = ticketFor({
      secret: SECRET,
      server: SERVER,
      account: 'ana',
      room: null,
      at: Date.now() - 61_000,
    });

    expect(await answered(server, { account: 'ana', room: null, ticket })).toEqual(UNAUTHORIZED);
  });

  it('a ticket for another server, or for another room, is unauthorized', async () => {
    const server = await start();
    const { room } = await twoInARoom(server);
    const elsewhere = ticketFor({ secret: SECRET, server: 'nyc2', account: 'cy', room: null });

    expect(await answered(server, { account: 'cy', room: null, ticket: elsewhere })).toEqual(
      UNAUTHORIZED,
    );
    expect(await answered(server, { account: 'cy', room, ticketRoom: 'T22222' })).toEqual(
      UNAUTHORIZED,
    );
    // A ticket that makes a room does not join one, nor the other way round.
    expect(await answered(server, { account: 'cy', room, ticketRoom: null })).toEqual(UNAUTHORIZED);
    expect(await answered(server, { account: 'cy', room: null, ticketRoom: room })).toEqual(
      UNAUTHORIZED,
    );
  });

  it('a ticket is used once', async () => {
    const server = await start();
    const ticket = ticketFor({ secret: SECRET, server: SERVER, account: 'ana', room: null });
    const first = await open(server);
    sayHello(first, { account: 'ana', room: null, ticket });
    await first.next(isWelcome);

    expect(await answered(server, { account: 'ana', room: null, ticket })).toEqual(UNAUTHORIZED);
    expect(server.lines).toContainEqual({ event: 'ticket-refused', conn: 2, why: 'used' });
  });

  it('the API’s fixed example is taken, on the server and at the time it names', async () => {
    const [, maker] = EXAMPLE.tickets;
    const server = await start({
      config: { secret: EXAMPLE.secret, serverId: EXAMPLE.server_id },
      clock: () => EXAMPLE.now * 1000 + 30_000,
    });
    const client = await open(server);
    client.send(helloWith({ versions: VERSIONS, ticket: maker.token, room: null, level: LEVEL }));

    expect(await client.next(isWelcome)).toMatchObject({
      you: 0,
      seats: [{ name: null, connected: true, loadout: LOADOUT }, null],
    });
  });

  it('no ticket or token reaches the log', async () => {
    const server = await start();
    const { benWelcome } = await twoInARoom(server);
    const log = JSON.stringify(server.lines);

    expect(log).not.toContain('eyJ');
    expect(log).not.toContain(benWelcome.resume);
    expect(log).not.toContain(SECRET);
  });
});

describe('what a client sends', () => {
  it('a message that is not JSON, or not one of the five, is bad_message, and so is any before hello', async () => {
    const server = await start();
    const texts = [
      'not json',
      '{"t":"shout"}',
      JSON.stringify(inputAt(1)),
      JSON.stringify(reportAt(1)),
      JSON.stringify({ ...reportAt(1), frames: -1 }),
    ];
    for (const text of texts) {
      const client = await open(server);
      client.sendText(text);
      expect(await refusedAs(client), text).toEqual({
        code: CLOSE_CODES.bad_message,
        error: 'bad_message',
      });
    }
  });

  it('a second hello is bad_message', async () => {
    const server = await start();
    const { ana } = await twoInARoom(server);
    sayHello(ana, { account: 'ana', room: null });

    expect(await refusedAs(ana)).toEqual({ code: CLOSE_CODES.bad_message, error: 'bad_message' });
  });

  it('another version of the protocol, the rules or the content is version_mismatch', async () => {
    const server = await start();
    const ticket = ticketFor({ secret: SECRET, server: SERVER, account: 'ana', room: null });
    const hellos = [
      { t: 'hello', v: 1, anything: true },
      { ...helloWith({ versions: VERSIONS, ticket, room: null, level: LEVEL }), rules: 'aaaa' },
      { ...helloWith({ versions: VERSIONS, ticket, room: null, level: LEVEL }), content: 'bbbb' },
    ];
    for (const hello of hellos) {
      const client = await open(server);
      client.sendText(JSON.stringify(hello));
      expect(await refusedAs(client)).toEqual({
        code: CLOSE_CODES.version_mismatch,
        error: 'version_mismatch',
      });
    }
  });

  it('a code no room has is room_not_found, a typed one with a character no code uses too', async () => {
    const server = await start();
    for (const room of ['T22222', 'K7QF3M', 'T0O1I0']) {
      const client = await open(server);
      sayHello(client, { account: 'cy', room });
      expect(await refusedAs(client)).toEqual({
        code: CLOSE_CODES.room_not_found,
        error: 'room_not_found',
      });
    }
  });

  it('a level the server has no setup for is bad_message', async () => {
    const server = await start();
    const client = await open(server);
    const ticket = ticketFor({ secret: SECRET, server: SERVER, account: 'ana', room: null });
    client.send(helloWith({ versions: VERSIONS, ticket, room: null, level: 'no-such-level' }));

    expect(await refusedAs(client)).toEqual({
      code: CLOSE_CODES.bad_message,
      error: 'bad_message',
    });
  });

  it('a frame over 2 KB is closed by the socket itself, before it is read', async () => {
    const server = await start();
    const { ana } = await twoInARoom(server);
    ana.sendText(JSON.stringify({ t: 'ping', at: 1, pad: 'x'.repeat(2100) }));

    expect((await ana.closed).code).toBe(1009);
  });

  it('a flood is flooding: past twice the input rate, once what was saved is spent', async () => {
    const server = await start({ limits: { flood: { every: 5, burst: 20 } } });
    const { ana } = await twoInARoom(server);
    let seq = 0;
    const flood = setInterval(() => {
      for (let sent = 0; sent < 4; sent++) {
        ana.send(inputAt((seq += 1)));
      }
    }, 10);
    const refused = await refusedAs(ana);
    clearInterval(flood);

    expect(refused).toEqual({ code: CLOSE_CODES.flooding, error: 'flooding' });
  });

  it('a stall’s backlog is not flooding, let go in two parts a second apart', async () => {
    const server = await start();
    const { ana, ben } = await twoInARoom(server);
    let seq = 0;
    // Over 120 in each of two seconds in a row, which the rule before this one closed.
    for (let part = 0; part < 2; part++) {
      if (part > 0) {
        await pause(1000);
      }
      for (let sent = 0; sent < 200; sent++) {
        ana.send(inputAt((seq += 1), { forward: 1 }));
      }
    }
    const used = await ben.next(
      (message) => isState(message) && message.seats[0]?.ack === 400,
      4000,
    );

    expect(used).toBeDefined();
  }, 10_000);

  it('inputs in bursts move her no faster, and the newest is used', async () => {
    const server = await start();
    const { ana, ben } = await twoInARoom(server);
    const before = await newestState(ben);
    const yaw = openWay(before.seats[0]?.player.position);
    let seq = 0;
    const send = (count: number) => {
      for (let sent = 0; sent < count; sent++) {
        ana.send(inputAt((seq += 1), { forward: 1, yaw }));
      }
    };
    // A bad connection: inputs held back, then let go at once, for 0.9 s. The first burst is more
    // than she uses in half a second, so her queue drains what is over however late the rest come.
    send(40);
    for (let burst = 0; burst < 3; burst++) {
      await pause(300);
      send(20);
    }
    await ben.next((message) => isState(message) && message.seats[0]?.ack === 100, 3000);
    // Her 20th input, before anything ahead of her can stop her.
    const twentieth = ben.messages
      .filter(isState)
      .find((state) => (state.seats[0]?.ack ?? 0) >= 20) as StateMessage;
    const from = before.seats[0]?.player.position;
    const to = twentieth.seats[0]?.player.position;
    const seconds = (twentieth.tick - before.tick) / 60;
    const health = await server.health();

    expect(from && to && Math.hypot(to.x - from.x, to.z - from.z)).toBeLessThanOrEqual(
      SETUP.tuning.characters[LOADOUT.character].speed * seconds + 0.01,
    );
    // Two inputs a tick only to make up a tick she waited: on a starved CPU a burst can land late,
    // and she waits for it.
    expect(health.totals.inputsCaughtUp).toBeLessThanOrEqual(health.totals.waited);
    expect(health.totals.inputsDropped).toBeGreaterThan(0);
  });

  it('reports each seat’s queue in its minute line', async () => {
    const server = await start({ timing: { report: 2000 } });
    const { ana, room } = await twoInARoom(server);
    let seq = 0;
    // Ana's page sends 15 inputs at once every 400 ms; Ben's sends nothing.
    for (let burst = 0; burst < 3; burst++) {
      await pause(400);
      for (let sent = 0; sent < 15; sent++) {
        ana.send(inputAt((seq += 1), { forward: 1 }));
      }
    }
    let load: Record<string, unknown> | undefined;
    for (let waited = 0; !load && waited < 3000; waited += 50) {
      await pause(50);
      load = server.lines.find((line) => line.event === 'load');
    }

    expect(load?.bySeat).toEqual([
      expect.objectContaining({
        room,
        seat: 0,
        connected: true,
        dropped: expect.any(Number),
        caughtUp: expect.any(Number),
        waited: expect.any(Number),
        still: expect.any(Number),
        longestGapMs: expect.any(Number),
        cushion: expect.any(Number),
        cushionMost: expect.any(Number),
        upHeldMostMs: expect.any(Number),
        sendGapMostMs: expect.any(Number),
      }),
      expect.objectContaining({
        room,
        seat: 1,
        connected: true,
        dropped: 0,
        caughtUp: 0,
        waited: 0,
        still: expect.any(Number),
        // No input has come from his page: the whole time is one gap.
        longestGapMs: expect.any(Number),
        cushion: 2,
        cushionMost: 2,
        // His socket answered the server's pings, as a browser's does by itself.
        rttLeastMs: expect.any(Number),
        rttMedianMs: expect.any(Number),
        // Nor any report.
        frameMostMs: 0,
        hiddenMs: 0,
        network: [0, 0],
        rules: [0, 0],
        snaps: 0,
        reports: 0,
        reportsDropped: 0,
        reportsRefused: 0,
      }),
    ]);
    // Each seat's entry has the queue's figures, the server's round trip and the page's headline.
    for (const entry of (load?.bySeat ?? []) as Record<string, unknown>[]) {
      expect(Object.keys(entry).sort()).toEqual(
        [
          'room',
          'seat',
          'connected',
          'dropped',
          'caughtUp',
          'waited',
          'still',
          'longestGapMs',
          'lookBack',
          'cushion',
          'cushionMost',
          'rttLeastMs',
          'rttMedianMs',
          'rttMostMs',
          'upHeldMostMs',
          'sendGapMostMs',
          'frameMostMs',
          'hiddenMs',
          'network',
          'rules',
          'snaps',
          'marks',
          'reports',
          'reportsDropped',
          'reportsRefused',
        ].sort(),
      );
    }
    const [anas] = (load?.bySeat ?? []) as {
      caughtUp: number;
      longestGapMs: number;
      cushionMost: number;
    }[];
    // Her page sent nothing for about 150 ms after using each burst: a gap, and caught up after.
    expect(anas.longestGapMs).toBeGreaterThan(100);
    expect(anas.caughtUp).toBeGreaterThan(0);
    expect(anas.cushionMost).toBeGreaterThan(2);
  });
});

describe('what a page reports', () => {
  it('is a line, beside the server’s own figures for the inputs it covers and its round trip', async () => {
    const server = await start({ timing: { ping: 20 } });
    const { ana, room } = await twoInARoom(server);
    for (let seq = 1; seq <= 10; seq++) {
      ana.send(inputAt(seq, { forward: seq <= 6 ? 1 : 0 }));
      await pause(1000 / 60);
    }
    await pause(100);
    ana.send(reportAt(1, { inputs: 10, moving: 6, aheadMs: 50, rttMs: 3 }));
    const line = await lineOf(server, (each) => each.event === 'report');

    expect(line).toEqual({
      event: 'report',
      room,
      seat: 0,
      // No correction of the network's to place, and no mark: neither is written.
      ...Object.fromEntries(
        Object.entries(reportAt(1, { inputs: 10, moving: 6, aheadMs: 50, rttMs: 3 })).filter(
          ([key]) => !['t', 'networkAt', 'marks', 'markMs'].includes(key),
        ),
      ),
      received: 10,
      receivedMoving: 6,
      upHeldMostMs: expect.any(Number),
      sendGapMostMs: expect.any(Number),
      arrivalGapMostMs: expect.any(Number),
      serverRttMostMs: expect.any(Number),
      serverRttMs: expect.any(Number),
    });

    // The next report covers only what came after this one.
    ana.send(inputAt(11));
    await pause(50);
    ana.send(reportAt(2, { inputs: 1 }));

    expect(await lineOf(server, (each) => each.event === 'report' && each.seq === 2)).toMatchObject(
      { received: 1, receivedMoving: 0 },
    );

    // Where the largest of the network's corrections came, and a glitch marked: both written.
    const networkAt = { ms: 2310, x: -13.3, y: 0, z: -13.4, pending: 21 };
    await pause(1000);
    ana.send(reportAt(3, { network: [1, 40], networkAt, marks: 2, markMs: 1200 }));

    expect(await lineOf(server, (each) => each.event === 'report' && each.seq === 3)).toMatchObject(
      { network: [1, 40], networkAt, marks: 2, markMs: 1200 },
    );
  });

  it('times a stall as one long round trip, not as many short ones', async () => {
    const server = await start({ timing: { ping: 20 } });
    const { ana } = await twoInARoom(server);
    await pause(100);
    const socket = (ana.socket as unknown as { _socket: { pause: () => void; resume: () => void } })
      ._socket;
    // Her socket reads nothing for 300 ms: the pings wait, and are answered when it reads again.
    socket.pause();
    await pause(300);
    socket.resume();
    await pause(100);
    ana.send(reportAt(1));
    const line = await lineOf(server, (each) => each.event === 'report');

    expect(line.serverRttMostMs).toBeGreaterThanOrEqual(250);
    expect(line.serverRttMs).toBeLessThan(250);
  });

  it('takes about one a second: of five at once, three, the rest dropped and counted', async () => {
    const server = await start({ timing: { report: 300 } });
    const { ana, room } = await twoInARoom(server);
    for (let seq = 1; seq <= 5; seq++) {
      ana.send(reportAt(seq));
    }
    const load = await lineOf(
      server,
      (each) => each.event === 'load' && (each.bySeat as Line[])[0]?.reportsDropped === 2,
    );

    expect(server.lines.filter((each) => each.event === 'report').map((each) => each.seq)).toEqual([
      1, 2, 3,
    ]);
    expect((load.bySeat as Line[])[0]).toMatchObject({
      room,
      seat: 0,
      reports: 3,
      reportsDropped: 2,
    });
    expect((await server.health()).totals).toMatchObject({ reports: 3, reportsDropped: 2 });
    expect(ana.socket.readyState).toBe(ana.socket.OPEN);
  });

  it('of the wrong shape, is dropped and counted, said once with the fields that broke it, and the match goes on', async () => {
    const server = await start();
    const { ana, room } = await twoInARoom(server);
    ana.sendText(JSON.stringify({ ...reportAt(1), frames: -1, userAgent: 'Secret Browser 9' }));
    ana.sendText(JSON.stringify({ ...reportAt(2), hiddenMs: 'long' }));
    ana.send(reportAt(3));

    expect((await lineOf(server, (each) => each.event === 'report')).seq).toBe(3);
    const refused = server.lines.filter((each) => each.event === 'report-refused');
    expect(refused).toEqual([
      {
        event: 'report-refused',
        conn: expect.any(Number),
        room,
        seat: 0,
        fields: expect.any(Array),
      },
    ]);
    expect([...(refused[0].fields as string[])].sort()).toEqual(['frames', 'userAgent']);
    expect(JSON.stringify(server.lines)).not.toContain('Secret Browser');
    expect((await server.health()).totals).toMatchObject({ reports: 1, reportsRefused: 2 });
    expect(ana.socket.readyState).toBe(ana.socket.OPEN);
    expect(await newestState(ana)).toBeTruthy();
  });

  it('names no account, handle, address or token in any line', async () => {
    const server = await start({ timing: { ping: 20, report: 200 } });
    const { ana, ben, anaWelcome, benWelcome } = await twoInARoom(server, '-acct-7f3a');
    for (let seq = 1; seq <= 10; seq++) {
      ana.send(inputAt(seq, { forward: 1 }));
      ben.send(inputAt(seq));
      await pause(1000 / 60);
    }
    ana.send(reportAt(1, { inputs: 10, moving: 10 }));
    ben.sendText(JSON.stringify({ ...reportAt(1), handle: 'Ana_G' }));
    await lineOf(server, (each) => each.event === 'load');
    ben.send({ t: 'leave' });
    await ben.closed;
    await server.stop();
    const log = JSON.stringify(server.lines);

    expect(server.lines.map((line) => line.event)).toEqual(
      expect.arrayContaining(['report', 'report-refused', 'load', 'seat-ended']),
    );
    expect(log).not.toContain('acct-7f3a');
    expect(log).not.toContain('Ana_G');
    expect(log).not.toContain('198.51.100.');
    expect(log).not.toContain(anaWelcome.resume);
    expect(log).not.toContain(benWelcome.resume);
    expect(log).not.toContain('eyJ');
    expect(log).not.toContain(SECRET);
  });
});

describe('each seat’s end', () => {
  /** Every figure a seat's end line has, but the ten minutes an idle one adds. */
  const ENDED_FIELDS = [
    'event',
    'room',
    'seat',
    'why',
    'seatedS',
    'connections',
    'dropped',
    'caughtUp',
    'waited',
    'still',
    'longestGapMs',
    'lookBack',
    'cushionMost',
    'sinceMoveS',
    'rttLeastMs',
    'rttMedianMs',
    'rttMostMs',
    'upHeldMostMs',
    'sendGapMostMs',
    'frameMostMs',
    'hiddenMs',
    'network',
    'rules',
    'snaps',
    'marks',
    'reports',
    'reportsDropped',
    'reportsRefused',
    'received',
    'moving',
    'arrivalGapMostMs',
    'pageInputs',
    'pageMoving',
    'menu',
    'stepsLost',
    'hides',
    'aheadMostMs',
    'pageRttMostMs',
    'stateGapMostMs',
  ].sort();

  it('is one line of its whole stay, as its player leaves', async () => {
    const server = await start({ timing: { ping: 20 } });
    const { ben, room } = await twoInARoom(server);
    for (let seq = 1; seq <= 10; seq++) {
      ben.send(inputAt(seq, { forward: 1 }));
      await pause(1000 / 60);
    }
    ben.send(reportAt(1, { inputs: 10, moving: 10, frameMostMs: 34, network: [2, 5.5] }));
    await lineOf(server, (each) => each.event === 'report');
    ben.send(reportAt(2, { frameMostMs: 21, network: [1, 9] }));
    await lineOf(server, (each) => each.event === 'report' && each.seq === 2);
    ben.send({ t: 'leave' });
    await ben.closed;
    const ended = await lineOf(server, (each) => each.event === 'seat-ended');

    expect(ended).toMatchObject({
      room,
      seat: 1,
      why: 'left',
      seatedS: expect.any(Number),
      connections: 1,
      received: 10,
      moving: 10,
      pageInputs: 10,
      pageMoving: 10,
      reports: 2,
      frameMostMs: 34,
      network: [3, 9],
      rttLeastMs: expect.any(Number),
      // Sent before any state was drawn.
      lookBack: { inputs: expect.any(Number), unseeing: expect.any(Number), medianMs: null },
    });
    expect(Object.keys(ended).sort()).toEqual(ENDED_FIELDS);
    // Ana plays on: hers has no line yet.
    expect(seatsEnded(server)).toHaveLength(1);
  });

  it('says how far back its inputs asked to look, and how many were held', async () => {
    const server = await start();
    const { ana, ben } = await twoInARoom(server);
    const state = await ben.next((message) => message.t === 'state');
    const tick = state.t === 'state' ? state.tick : 0;
    // One that drew the newest state, one no tick has come to, and one from before the first.
    ben.send(inputAt(1, { seen: tick }));
    ben.send(inputAt(2, { seen: tick + 10_000 }));
    ben.send(inputAt(3, { seen: 0 }));
    await ben.next((message) => message.t === 'state' && (message.seats[1]?.ack ?? 0) >= 3);
    ben.send({ t: 'leave' });
    await ben.closed;
    const ended = await lineOf(server, (each) => each.event === 'seat-ended');

    expect(ended.lookBack).toMatchObject({
      inputs: 3,
      unseeing: 0,
      medianMs: expect.any(Number),
      p95Ms: expect.any(Number),
      mostMs: expect.any(Number),
      ahead: 1,
    });
    const { past, back } = ended.lookBack as { past: number; back: number };
    expect(past + back).toBe(1);
    ana.close();
  });

  it('closed as idle, says what its page reported of the keys in the ten minutes before', async () => {
    const server = await start({ timing: { idleAlone: 400, idleTogether: 400 } });
    const { ana, ben } = await twoInARoom(server);
    let seq = 0;
    const moving = setInterval(() => ben.send(inputAt((seq += 1), { turn: 1 })), 1000 / 60);
    // Her page sent inputs, none asking to move, with the menu open for some.
    ana.send(reportAt(1, { inputs: 20, moving: 0, menu: 12, hiddenMs: 0 }));
    const refused = await refusedAs(ana);
    clearInterval(moving);
    const ended = await lineOf(server, (each) => each.event === 'seat-ended');

    expect(refused.error).toBe('idle');
    expect(ended).toMatchObject({
      seat: 0,
      why: 'idle',
      lastTenMinutes: { reports: 1, inputs: 20, moving: 0, menu: 12, hiddenMs: 0 },
    });
    expect(Object.keys(ended).sort()).toEqual([...ENDED_FIELDS, 'lastTenMinutes'].sort());
  });

  it('not returned to in time, is lost', async () => {
    const server = await start({ timing: { seatHold: 150 } });
    const { ben, room } = await twoInARoom(server);
    ben.socket.terminate();

    expect(await lineOf(server, (each) => each.event === 'seat-ended')).toMatchObject({
      room,
      seat: 1,
      why: 'lost',
      connections: 1,
    });
  });

  it('taken back by a second tab, goes on as one stay; given up for a room elsewhere, is replaced', async () => {
    const server = await start();
    const { ana, ben, room } = await twoInARoom(server);
    const tab = await open(server, { address: '198.51.100.9' });
    await seated(tab, { account: 'ana', room, handle: 'Ana_G' });
    await refusedAs(ana);

    expect(seatsEnded(server)).toEqual([]);

    const elsewhere = await open(server);
    await seated(elsewhere, { account: 'ben', room: null });
    await refusedAs(ben);
    tab.send({ t: 'leave' });
    await tab.closed;
    await lineOf(server, (each) => each.event === 'seat-ended' && each.seat === 0);

    expect(seatsEnded(server)).toEqual([
      expect.objectContaining({ room, seat: 1, why: 'replaced', connections: 1 }),
      expect.objectContaining({ room, seat: 0, why: 'left', connections: 2 }),
    ]);
  });

  it('as its room closes, ends with it: room_closed, or the room gone with nobody connected', async () => {
    const closing = await start({ timing: { roomLife: 200 } });
    const closed = await twoInARoom(closing);
    await Promise.all([closed.ana.closed, closed.ben.closed]);

    expect(seatsEnded(closing)).toEqual([
      expect.objectContaining({ room: closed.room, seat: 0, why: 'room_closed' }),
      expect.objectContaining({ room: closed.room, seat: 1, why: 'room_closed' }),
    ]);

    const emptying = await start({ timing: { emptyRoom: 150 } });
    const emptied = await twoInARoom(emptying);
    emptied.ana.socket.terminate();
    emptied.ben.socket.terminate();
    await lineOf(emptying, (each) => each.event === 'room-gone');

    expect(seatsEnded(emptying)).toEqual([
      expect.objectContaining({ room: emptied.room, seat: 0, why: 'room_empty' }),
      expect.objectContaining({ room: emptied.room, seat: 1, why: 'room_empty' }),
    ]);
  });

  it('as the server stops, ends before it does: restarting', async () => {
    const server = await start();
    const { room } = await twoInARoom(server);
    await server.stop();
    const events = server.lines.map((line) => line.event);

    expect(seatsEnded(server)).toEqual([
      expect.objectContaining({ room, seat: 0, why: 'restarting' }),
      expect.objectContaining({ room, seat: 1, why: 'restarting' }),
    ]);
    expect(events.indexOf('seat-ended')).toBeLessThan(events.indexOf('stopped'));
  });
});

describe('the limits', () => {
  it('a socket that never says hello is closed: auth_timeout', async () => {
    const server = await start({ timing: { hello: 100 } });
    const client = await open(server);

    expect(await refusedAs(client)).toEqual({
      code: CLOSE_CODES.auth_timeout,
      error: 'auth_timeout',
    });
  });

  it('past the sockets waiting for hello, a new one is refused as it opens', async () => {
    const server = await start({ limits: { waiting: 3 } });
    for (let at = 0; at < 3; at++) {
      await open(server);
    }

    await expect(open(server)).rejects.toThrow('refused: 503');
  });

  it('past 4 sockets from one address, a new one is refused as it opens', async () => {
    const server = await start();
    for (let at = 0; at < 4; at++) {
      await open(server, { address: '203.0.113.7' });
    }

    await expect(open(server, { address: '203.0.113.7' })).rejects.toThrow('refused: 429');
    await expect(open(server, { address: '203.0.113.8' })).resolves.toBeTruthy();
  });

  it('counts an address by the header CLIENT_IP_HEADER names, and by no other', async () => {
    // The load test through nginx: nginx writes X-Real-IP itself, so the server is told to read a
    // header nginx passes on as it is, which each pair of the clients fills with its own address.
    const server = await start({ config: { clientIpHeader: 'x-load-address' } });
    for (let at = 0; at < 4; at++) {
      await open(server, { address: '203.0.113.7', addressHeader: 'X-Load-Address' });
    }

    await expect(
      open(server, { address: '203.0.113.7', addressHeader: 'X-Load-Address' }),
    ).rejects.toThrow('refused: 429');
    await expect(
      open(server, { address: '203.0.113.8', addressHeader: 'X-Load-Address' }),
    ).resolves.toBeTruthy();
    // X-Real-IP is not the header it reads now: a fifth socket naming another address in it comes
    // from the socket's own (127.0.0.1), of which there are none yet.
    await expect(open(server, { address: '203.0.113.7' })).resolves.toBeTruthy();
  });

  it('past the joins one address may make in a minute, a hello is flooding', async () => {
    const server = await start({ limits: { joins: { window: 60_000, most: 2 } } });
    for (let at = 0; at < 2; at++) {
      const client = await open(server, { address: '203.0.113.7' });
      sayHello(client, { account: `p${at}`, room: 'T22222' });
      await client.closed;
    }
    const third = await open(server, { address: '203.0.113.7' });
    sayHello(third, { account: 'p3', room: null });

    expect(await refusedAs(third)).toEqual({ code: CLOSE_CODES.flooding, error: 'flooding' });
  });

  it('every room taken is server_full on Create, and a join still gets in', async () => {
    const server = await start({ config: { maxRooms: 1 } });
    const ana = await open(server);
    const { room } = await seated(ana, { account: 'ana', room: null });
    const cy = await open(server);
    sayHello(cy, { account: 'cy', room: null });

    expect(await refusedAs(cy)).toEqual({ code: CLOSE_CODES.server_full, error: 'server_full' });
    const ben = await open(server);
    expect(await seated(ben, { account: 'ben', room })).toMatchObject({ you: 1 });
    expect((await server.health()).takingRooms).toBe(false);
  });

  it('shedding load, it is server_full on Create, and its health route says so', async () => {
    // Shedding from its first tick: more than none of its last 300 late.
    const server = await start({ limits: { shed: { ticks: 300, most: -1 } } });
    const ana = await open(server);
    sayHello(ana, { account: 'ana', room: null });

    expect(await refusedAs(ana)).toEqual({ code: CLOSE_CODES.server_full, error: 'server_full' });
    expect(await server.health()).toMatchObject({ shedding: true, takingRooms: false });
  });

  it('a page on another site is refused before the upgrade; a program with no Origin is let in', async () => {
    const server = await start();

    await expect(open(server, { origin: 'https://elsewhere.example.com' })).rejects.toThrow(
      'refused: 403',
    );
    await expect(open(server, { origin: 'https://videogame.jero.dev' })).resolves.toBeTruthy();
    await expect(open(server)).resolves.toBeTruthy();
  });

  it('a player who asks for no movement is closed as idle, and one who moves is not', async () => {
    const server = await start({ timing: { idleAlone: 300, idleTogether: 300 } });
    const { ana, ben } = await twoInARoom(server);
    let seq = 0;
    const moving = setInterval(() => ben.send(inputAt((seq += 1), { turn: 1 })), 1000 / 60);
    const refused = await refusedAs(ana);
    clearInterval(moving);

    expect(refused).toEqual({ code: CLOSE_CODES.idle, error: 'idle' });
    expect(ben.socket.readyState).toBe(ben.socket.OPEN);
  });

  it('a room past its longest life is closed: room_closed', async () => {
    const server = await start({ timing: { roomLife: 200 } });
    const { ana, ben } = await twoInARoom(server);

    expect(await refusedAs(ana)).toEqual({ code: CLOSE_CODES.room_closed, error: 'room_closed' });
    expect(await refusedAs(ben)).toEqual({ code: CLOSE_CODES.room_closed, error: 'room_closed' });
  });

  it('a client whose backlog is past the limit has its states skipped, then is too_slow', async () => {
    // A backlog every send is past: on a loopback, the kernel's buffers at both ends hold more
    // than 15 s of states before the server's own backlog grows, so a client that stops reading
    // is taken for a silent one first. This checks what the server does once it is past.
    const server = await start({ limits: { backlog: -1 }, timing: { slow: 200 } });
    const { ana, ben } = await twoInARoom(server);

    expect(await refusedAs(ana)).toEqual({ code: CLOSE_CODES.too_slow, error: 'too_slow' });
    expect(await refusedAs(ben)).toEqual({ code: CLOSE_CODES.too_slow, error: 'too_slow' });
    expect(ana.messages.filter(isState)).toEqual([]);
    const health = await server.health();
    expect(health.totals.skipped).toBeGreaterThan(0);
    expect(health.totals.states).toBe(0);
    // Her seat is kept for her return, as a drop's is.
    expect(health.seats).toBe(2);
  });
});

describe('a room that fails', () => {
  it('is closed alone with room_failed, and the other rooms do not miss a tick', async () => {
    let failing: string | null = null;
    const server = await start({
      step: (room, setup) => {
        if (room.code === failing) {
          throw new Error('the step broke');
        }
        return stepRoom(room, setup);
      },
    });
    const first = await twoInARoom(server);
    const second = await twoInARoom(server, '2');
    await newestState(second.ana);
    failing = first.room;

    expect(await refusedAs(first.ana)).toEqual({
      code: CLOSE_CODES.room_failed,
      error: 'room_failed',
    });
    expect(await refusedAs(first.ben)).toEqual({
      code: CLOSE_CODES.room_failed,
      error: 'room_failed',
    });
    await pause(200);
    const ticks = second.ana.messages.filter(isState).map((state) => state.tick);
    expect(ticks.every((tick, at) => at === 0 || tick === ticks[at - 1] + 1)).toBe(true);
    expect(ticks.at(-1)).toBeGreaterThan(ticks[0] + 10);
    expect(server.lines).toContainEqual(
      expect.objectContaining({
        event: 'room-failed',
        room: first.room,
        error: 'the step broke',
        inputs: [null, null],
      }),
    );
  });
});

describe('health and stopping', () => {
  it('the health route says the load, and whether it takes new rooms', async () => {
    const server = await start();
    await twoInARoom(server);
    await pause(100);
    const health = await server.health();

    expect(health).toMatchObject({
      server: SERVER,
      character: 'T',
      takingRooms: true,
      shedding: false,
      rooms: 1,
      maxRooms: 10,
      seats: 2,
      players: 2,
      sockets: 2,
      waiting: 0,
    });
    expect(health.totals.ticks).toBeGreaterThan(0);
    expect(health.totals.states).toBeGreaterThan(0);
  });

  it('stopping closes every socket with 1012 and takes no new one', async () => {
    const server = await start();
    const { ana, ben } = await twoInARoom(server);
    const waiting = await open(server);
    const stopped = server.stop();

    expect((await ana.closed).code).toBe(1012);
    expect((await ben.closed).code).toBe(1012);
    expect((await waiting.closed).code).toBe(1012);
    await stopped;
    await expect(open(server)).rejects.toThrow('ECONNREFUSED');
  });
});
