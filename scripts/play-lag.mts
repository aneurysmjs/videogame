// A slow network in front of the game server, on this machine: a relay that takes the page's
// connection, passes it on to the server, and holds every byte each way for half the round trip
// added, a little more at random, letting them go in the order they came, as TCP delivers. A
// stretch held longer holds everything behind it, which then comes in a burst. It relays bytes, not
// messages: the upgrade, its Origin and every frame go through as they are.
//
//   PORT=4012 pnpm server:start
//   pnpm server:lag [--profile steady|phone] [--delay <ms>] [--jitter <ms>] [--seed <n>]
//                   [--stall <ms> --stall-every <s> [--stall-way up|both]]
//                   [--listen <port>] [--to <port>]
//
// It listens on 4002, where the site and the API's PLAY_URL look for the game server, and passes
// each connection on to 4012 on this machine. `--profile steady` (the default) adds 150 ms of round
// trip; `--profile phone` 106 to 139 ms, with rough patches of 204 to 742 ms every 10 to 20 s, as
// the second player's ping showed in the plan's Phase 5. `--delay` and `--jitter` set the round
// trip and its spread in ms, over the profile's. `--stall` and `--stall-every` add a stall: every
// so many seconds of each connection, nothing goes through for so many ms, then everything at
// once, as the live matches showed after a lost packet. It holds the page's inputs alone, or with
// `--stall-way both` the server's states too. The lag model is `lib/onlineClient/lag.ts`, the one
// the prediction's tests play through, and `--seed` makes a run's randomness the same again.
//
// Each connection prints a line as it opens and as it closes; a rough patch prints as it begins
// and as it ends. A side that closes, or breaks, closes the other once what it sent before has
// gone through. Ctrl-C stops it, and the connections with it. It changes nothing on disk.

import { createConnection, createServer, type Socket } from 'node:net';
import { parseArgs } from 'node:util';
import {
  LAG_PROFILES,
  type LagProfile,
  type LagProfileName,
  oneWay,
  type Random,
  releaseTime,
  seededRandom,
  type Stalls,
  stallEnd,
  startWeather,
  type Weather,
  weatherAt,
} from '../src/modules/game/lib/onlineClient/lag.ts';

const USAGE =
  'Usage: pnpm server:lag [--profile steady|phone] [--delay <ms>] [--jitter <ms>] [--seed <n>] ' +
  '[--stall <ms> --stall-every <s> [--stall-way up|both]] [--listen <port>] [--to <port>]';

/** Where it listens: the game server's usual port, where the site and the API look for it. */
const LISTEN = 4002;

/** Where it passes each connection on: the game server, started with PORT=4012. */
const TO = 4012;

/** Only this machine: the relay is for testing here, never for others to reach. */
const HOST = '127.0.0.1';

/** Bytes waiting to go one way, and when they may. `null` bytes: the end, passed on in turn. */
interface Held {
  release: number;
  bytes: Uint8Array | string | null;
}

/** One direction of one connection. */
interface Way {
  /** Which way it goes: the page's inputs up, the server's states down. */
  going: 'up' | 'down';
  to: Socket;
  queue: Held[];
  /** When the last bytes queued go: nothing queued after them goes before. */
  last: number;
  timer: ReturnType<typeof setTimeout> | null;
}

/** One connection's link: its weather, shared both ways, its own randomness, and when it opened. */
interface Link {
  weather: Weather;
  random: Random;
  opened: number;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** A whole number of at least `least`, or the usage line. */
function numberOf(value: string | undefined, least: number): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const read = Number(value);
  if (!Number.isInteger(read) || read < least) {
    fail(USAGE);
  }

  return read;
}

function isProfileName(name: string): name is LagProfileName {
  return Object.hasOwn(LAG_PROFILES, name);
}

/** Write what is due on `way`, then wait for what comes next. */
function pump(way: Way): void {
  if (way.timer !== null) {
    return;
  }
  const now = performance.now();
  while (way.queue.length > 0 && way.queue[0].release <= now) {
    const { bytes } = way.queue.shift() as Held;
    if (way.to.destroyed) {
      // The other side is gone: what was on its way to it goes nowhere.
    } else if (bytes === null) {
      way.to.end();
    } else {
      way.to.write(bytes);
    }
  }
  if (way.queue.length > 0) {
    way.timer = setTimeout(
      () => {
        way.timer = null;
        pump(way);
      },
      Math.max(0, way.queue[0].release - now),
    );
  }
}

interface HoldParams {
  link: Link;
  profile: LagProfile;
  stalls: Stalls | null;
  /** The connection's number, for what it prints. */
  number: number;
}

/** Queue `bytes` on `way`, to go after this link's hold. */
function hold(
  way: Way,
  bytes: Uint8Array | string | null,
  { link, profile, stalls, number }: HoldParams,
): void {
  const now = performance.now();
  const stalled = stalls !== null && (way.going === 'up' || stalls.both);
  const at = stalled ? link.opened + stallEnd(now - link.opened, stalls) : now;
  const was = link.weather.rough;
  link.weather = weatherAt(link.weather, { profile, at, random: link.random });
  if (link.weather.rough !== was) {
    console.log(
      `connection ${number}: ${link.weather.rough ? 'a rough patch begins' : 'the rough patch ends'}`,
    );
  }
  const release = releaseTime(way.last, {
    at,
    hold: oneWay(link.weather, { profile, random: link.random }),
  });
  way.last = release;
  way.queue.push({ release, bytes });
  pump(way);
}

function wayTo(to: Socket, going: Way['going']): Way {
  return { going, to, queue: [], last: 0, timer: null };
}

const OPTIONS = {
  profile: { type: 'string' },
  delay: { type: 'string' },
  jitter: { type: 'string' },
  seed: { type: 'string' },
  stall: { type: 'string' },
  'stall-every': { type: 'string' },
  'stall-way': { type: 'string' },
  listen: { type: 'string' },
  to: { type: 'string' },
} as const;

function readArgs() {
  try {
    return parseArgs({ options: OPTIONS, strict: true }).values;
  } catch {
    return fail(USAGE);
  }
}

const values = readArgs();

const name = values.profile ?? 'steady';
if (!isProfileName(name)) {
  fail(USAGE);
}
const base = LAG_PROFILES[name];
const profile: LagProfile = {
  ...base,
  delay: numberOf(values.delay, 0) ?? base.delay,
  jitter: numberOf(values.jitter, 0) ?? base.jitter,
};
const seed = numberOf(values.seed, 0) ?? 1;
const stallFor = numberOf(values.stall, 1);
const stallEvery = numberOf(values['stall-every'], 1);
const stallWay = values['stall-way'] ?? 'up';
if ((stallFor === undefined) !== (stallEvery === undefined) || !['up', 'both'].includes(stallWay)) {
  fail(USAGE);
}
const stalls: Stalls | null =
  stallFor !== undefined && stallEvery !== undefined
    ? { lasting: stallFor, every: stallEvery * 1_000, both: stallWay === 'both' }
    : null;
if (stalls && stalls.lasting >= stalls.every) {
  fail('A stall must be shorter than the time between two.');
}
const listen = numberOf(values.listen, 1) ?? LISTEN;
const to = numberOf(values.to, 1) ?? TO;
let opened = 0;

const relay = createServer((page) => {
  opened += 1;
  const number = opened;
  const random = seededRandom(seed + number);
  const openedAt = performance.now();
  const link: Link = {
    weather: startWeather({ profile, at: openedAt, random }),
    random,
    opened: openedAt,
  };
  const server = createConnection({ host: HOST, port: to });
  const up = wayTo(server, 'up');
  const down = wayTo(page, 'down');
  const params = { link, profile, stalls, number };
  page.setNoDelay(true);
  server.setNoDelay(true);
  console.log(`connection ${number} opened`);

  page.on('data', (bytes) => hold(up, bytes, params));
  server.on('data', (bytes) => hold(down, bytes, params));
  // A side that ends, or breaks, ends the other in turn: what it sent before is still on its
  // way, and arrives first, as it would over a network.
  page.on('end', () => hold(up, null, params));
  server.on('end', () => hold(down, null, params));
  page.on('error', () => hold(up, null, params));
  server.on('error', (error) => {
    console.error(`connection ${number}: the game server on ${to}: ${error.message}`);
    hold(down, null, params);
  });
  let closing = 0;
  const closed = () => {
    closing += 1;
    if (closing === 2) {
      console.log(`connection ${number} closed`);
    }
  };
  page.on('close', closed);
  server.on('close', closed);
});

relay.on('error', (error) => fail(`The relay cannot listen on ${listen}: ${error.message}`));
relay.listen(listen, HOST, () => {
  const rough = profile.rough
    ? `, rough patches of ${profile.rough.roundTrip.join(' to ')} ms`
    : '';
  const stalling = stalls
    ? `, a stall of ${stalls.lasting} ms every ${stalls.every / 1_000} s` +
      ` (${stalls.both ? 'both ways' : 'inputs only'})`
    : '';
  console.log(
    `${HOST}:${listen} → ${HOST}:${to}, ${profile.delay} ms of round trip added` +
      ` (+ up to ${profile.jitter} ms)${rough}${stalling}; seed ${seed}`,
  );
});

process.on('SIGINT', () => {
  relay.close();
  process.exit(0);
});
