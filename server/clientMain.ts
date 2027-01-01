import { monitorEventLoopDelay } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { CONTENT } from '@/modules/game/infra/content';
import type { ServerMessage, Versions, WelcomeMessage } from '@/modules/game/lib/online/protocol';
import { botLoadouts, randomWalk } from './bots';
import { connect, drive, type Driver, helloWith, type ScriptedClient, ticketFor } from './client';
import { LOOP_RESOLUTION, loopDelayMs } from './rates';
import type { Health } from './server';

/**
 * The scripted client's command line: the bundle `pnpm server:build` writes as
 * `dist/play/client.mjs`. It signs its own tickets with the server's secret, so it needs no API.
 *
 *   pnpm server:client [--url ws://127.0.0.1:4002/play] [--seconds 10] [--origin <page>]
 *     Two players: one makes a room on yard, the other joins it by its code, and both walk and
 *     fire at random, a line a second saying where each stands. For trying the server alone.
 *
 *   node dist/play/client.mjs load --url <ws> --health <http> --steps 25,50 --hold 60 --workers 4
 *       [--origin <page>] [--address-header X-Load-Address]
 *     The load test's clients (scripts/play-load.mts runs them in a container of their own, or on
 *     a runner against the droplet): rooms of two filled step by step, each pair from an address
 *     of its own, in `--address-header` (X-Real-IP unless given), every player walking and
 *     firing at random;
 *     after each step has settled, the server's counts over the hold, a JSON line a step.
 *     With `--stall 8`, the first player of each room reads nothing for the hold's first 8 s: what
 *     the server keeps for them to read is then in its memory's peak.
 *
 *   node dist/play/client.mjs slow --url <ws> [--origin <page>] [--after 10] [--seconds 600]
 *     A player who stops reading: two players walk, and after `--after` seconds Ana stops reading
 *     her socket and goes on sending her inputs. A line a second, as Ben sees her, until her seat
 *     is gone or `--seconds` pass. It shows what closes a client that cannot keep up, through
 *     whatever stands between (nginx, on the droplet): the server's `too_slow`, or a timeout.
 *
 * All three read PLAY_TICKET_SECRET and PLAY_SERVER_ID, as the server does.
 */

/** The versions this build was made with: the server's own, from the same build. */
declare const __PLAY_VERSIONS__: Versions;

interface Settings {
  url: string;
  secret: string;
  server: string;
  versions: Versions;
  /** The page every socket says it comes from, or none. */
  origin?: string;
  /** The header each pair's address goes in: `X-Real-IP` unless given. */
  addressHeader?: string;
}

interface SettingsFromParams {
  url: string;
  origin?: string;
  addressHeader?: string;
}

function settingsFrom({ url, origin, addressHeader }: SettingsFromParams): Settings {
  const secret = process.env.PLAY_TICKET_SECRET?.trim() ?? '';
  const server = process.env.PLAY_SERVER_ID?.trim() ?? '';
  if (!secret || !server) {
    process.stderr.write('Set PLAY_TICKET_SECRET and PLAY_SERVER_ID, as the server has them.\n');
    process.exit(1);
  }

  return { url, secret, server, versions: __PLAY_VERSIONS__, origin, addressHeader };
}

/** What the bots carry, turn by turn: between them, every weapon and every drone. */
const LOADOUTS = botLoadouts(CONTENT);

const isWelcome = (message: ServerMessage): message is WelcomeMessage => message.t === 'welcome';
const isEnding = (message: ServerMessage): boolean => message.t === 'error';

interface PairParams {
  settings: Settings;
  /** The pair's number: its accounts, its address and its walks come from it. */
  pair: number;
  level?: string;
  keep: boolean;
}

export interface Pair {
  ana: ScriptedClient;
  ben: ScriptedClient;
  room: string;
}

/** Ana makes a room, and Ben joins it by its code, both from the pair's own address, both armed. */
async function openPair({ settings, pair, level = 'yard', keep }: PairParams): Promise<Pair> {
  const address = `10.${(pair >> 16) & 255}.${(pair >> 8) & 255}.${pair & 255}`;
  const { url, secret, server, versions, origin, addressHeader } = settings;
  const seat = async (
    account: string,
    { room, plays }: { room: string | null; plays: number },
  ): Promise<[ScriptedClient, string]> => {
    const loadout = LOADOUTS[plays % LOADOUTS.length];
    const client = connect({ url, origin, address, addressHeader, keep });
    await client.opened;
    const ticket = ticketFor({ secret, server, account, handle: account, room });
    client.send(helloWith({ versions, ticket, room, level, loadout }));
    const answer = await client.next((message) => isWelcome(message) || isEnding(message), 10_000);
    if (!isWelcome(answer)) {
      client.close();
      throw new Error(`${account} was refused: ${JSON.stringify(answer)}`);
    }

    return [client, answer.room];
  };
  const [ana, room] = await seat(`pair${pair}-ana`, { room: null, plays: pair * 2 });
  const [ben] = await seat(`pair${pair}-ben`, { room, plays: pair * 2 + 1 });

  return { ana, ben, room };
}

const round = (value: number, places = 1): number => Number(value.toFixed(places));

/** `pnpm server:client`: two players in one room, a line a second. */
async function tryIt(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: {
      url: { type: 'string', default: 'ws://127.0.0.1:4002/play' },
      seconds: { type: 'string', default: '10' },
      origin: { type: 'string' },
      level: { type: 'string', default: 'yard' },
    },
  });
  const settings = settingsFrom({ url: values.url, origin: values.origin });
  const { ana, ben, room } = await openPair({
    settings,
    pair: 1,
    level: values.level,
    keep: true,
  });
  process.stdout.write(`Room ${room} on ${values.level}: pair1-ana made it, pair1-ben joined.\n`);
  const driver = drive();
  driver.add(ana, randomWalk(1));
  driver.add(ben, randomWalk(2));
  // Until they leave, a close is the server's: say so and stop, rather than print a frozen match.
  let ended: string | null = null;
  for (const [name, client] of [
    ['ana', ana],
    ['ben', ben],
  ] as const) {
    client.closed.then(({ code, reason }) => {
      ended ??= `The server closed ${name}'s socket: ${code}${reason ? ` (${reason})` : ''}.`;
    });
  }
  const seconds = Number(values.seconds);
  for (let second = 1; second <= seconds; second++) {
    await sleep(1000);
    if (ended) {
      driver.stop();
      process.stdout.write(`${ended}\n`);
      process.exitCode = 1;
      return;
    }
    const state = [...ana.messages].reverse().find((message) => message.t === 'state');
    const where =
      state?.t === 'state'
        ? state.seats
            .map((seat, index) =>
              seat
                ? `seat ${index} at (${round(seat.player.position.x)}, ${round(seat.player.position.z)})${seat.player.grounded ? '' : ' in the air'}`
                : `seat ${index} free`,
            )
            .join(', ')
        : 'no state yet';
    process.stdout.write(
      `${second} s: tick ${ana.counts.tick}, ${where}; ${ana.counts.states} states to ana, ${ben.counts.states} to ben\n`,
    );
  }
  driver.stop();
  for (const client of [ana, ben]) {
    client.send({ t: 'leave' });
  }
  await Promise.all([ana.closed, ben.closed]);
  const refused = ana.unread.length + ben.unread.length;
  process.stdout.write(
    `Both left. ${refused} frame(s) the site's reader refused; longest wait between states: ${round(Math.max(ana.counts.longestGap, ben.counts.longestGap))} ms.\n`,
  );
}

/** What the load test's main thread asks a worker, and what the worker answers. */
type ToWorker = OpenPairs | AskCounts | StallHalf | StopWorker;
type FromWorker = PairsOpened | WorkerCounts;

interface OpenPairs {
  kind: 'open';
  pairs: number[];
}

interface AskCounts {
  kind: 'counts';
}

/** The first player of each room stops reading for `ms`, and goes on sending her inputs. */
interface StallHalf {
  kind: 'stall';
  ms: number;
}

interface StopWorker {
  kind: 'stop';
}

interface PairsOpened {
  kind: 'opened';
  opened: number;
  failed: string[];
}

export interface WorkerCounts {
  kind: 'counts';
  sockets: number;
  closed: number;
  states: number;
  missed: number;
  /** The longest wait between two states to any of its sockets since it was last asked, ms. */
  longestGap: number;
  /** How late its own event loop ran since it was last asked, ms: a busy client is no measure. */
  loopDelayP99: number;
}

interface WorkerSetup {
  settings: Settings;
}

/** A worker of the load test: its share of the sockets, driven on its own thread. */
function runWorker({ settings }: WorkerSetup): void {
  const port = parentPort;
  if (!port) {
    return;
  }
  const clients: ScriptedClient[] = [];
  const firsts: ScriptedClient[] = [];
  const driver: Driver = drive();
  const delay = monitorEventLoopDelay({ resolution: LOOP_RESOLUTION });
  delay.enable();
  let closed = 0;

  const answer = (message: FromWorker): void => port.postMessage(message);

  port.on('message', async (message: ToWorker) => {
    if (message.kind === 'open') {
      const failed: string[] = [];
      let opened = 0;
      await Promise.all(
        message.pairs.map(async (pair) => {
          try {
            const { ana, ben } = await openPair({ settings, pair, keep: false });
            for (const [client, seed] of [
              [ana, pair * 2],
              [ben, pair * 2 + 1],
            ] as const) {
              clients.push(client);
              driver.add(client, randomWalk(seed));
              client.closed.then(() => {
                closed += 1;
              });
            }
            firsts.push(ana);
            opened += 1;
          } catch (error) {
            failed.push(error instanceof Error ? error.message : String(error));
          }
        }),
      );
      answer({ kind: 'opened', opened, failed });
    } else if (message.kind === 'counts') {
      answer({
        kind: 'counts',
        sockets: clients.length,
        closed,
        states: clients.reduce((sum, client) => sum + client.counts.states, 0),
        missed: clients.reduce((sum, client) => sum + client.counts.missed, 0),
        longestGap: Math.max(0, ...clients.map((client) => client.counts.longestGap)),
        loopDelayP99: loopDelayMs(delay.percentile(99)),
      });
      // The next answer's longest gap and loop delay are since this one.
      for (const client of clients) {
        client.counts.longestGap = 0;
      }
      delay.reset();
    } else if (message.kind === 'stall') {
      for (const client of firsts) {
        client.socket.pause();
        setTimeout(() => client.socket.resume(), message.ms);
      }
    } else {
      driver.stop();
      for (const client of clients) {
        client.send({ t: 'leave' });
      }
      setTimeout(() => process.exit(0), 500);
    }
  });
}

interface Pool {
  workers: Worker[];
  ask: <A extends FromWorker>(worker: Worker, message: ToWorker) => Promise<A>;
}

function startPool(count: number, settings: Settings): Pool {
  const workers = Array.from(
    { length: count },
    () => new Worker(new URL(import.meta.url), { workerData: { settings } }),
  );
  const ask = <A extends FromWorker>(worker: Worker, message: ToWorker): Promise<A> =>
    new Promise((resolve) => {
      worker.once('message', (answer: A) => resolve(answer));
      worker.postMessage(message);
    });

  return { workers, ask };
}

async function readHealth(url: string): Promise<Health> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`health answered ${response.status}`);
  }

  return (await response.json()) as Health;
}

async function waitForHealth(url: string): Promise<void> {
  for (let tries = 0; tries < 100; tries++) {
    try {
      await readHealth(url);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error(`no health at ${url}`);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** How often the server logs its load and starts its loop delay and slowest tick again, ms. */
const REPORT_EVERY = 60_000;

/** How far from the server's minute reports a hold keeps, ms: its clock and ours drift apart. */
const REPORT_MARGIN = 300;

function line(fields: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), ...fields })}\n`);
}

/** The load test's clients: rooms of two, step by step, and the server's counts at each. */
async function load(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: {
      url: { type: 'string', default: 'ws://127.0.0.1:4002/play' },
      health: { type: 'string', default: 'http://127.0.0.1:4002/health' },
      steps: { type: 'string', default: '25,50,75,100' },
      hold: { type: 'string', default: '60' },
      settle: { type: 'string', default: '5' },
      every: { type: 'string' },
      workers: { type: 'string', default: '4' },
      batch: { type: 'string', default: '10' },
      stall: { type: 'string', default: '0' },
      all: { type: 'boolean', default: false },
      origin: { type: 'string' },
      'address-header': { type: 'string' },
    },
  });
  const settings = settingsFrom({
    url: values.url,
    origin: values.origin,
    addressHeader: values['address-header'],
  });
  const steps = values.steps.split(',').map(Number);
  const longest = Number(values.hold) * 1000;
  const every = values.every ? Number(values.every) * 1000 : longest;
  const batch = Number(values.batch);
  await waitForHealth(values.health);
  const pool = startPool(Number(values.workers), settings);
  let rooms = 0;

  const counts = async (): Promise<WorkerCounts[]> =>
    Promise.all(pool.workers.map((worker) => pool.ask<WorkerCounts>(worker, { kind: 'counts' })));

  for (const target of steps) {
    line({ event: 'filling', rooms: target });
    const failed: string[] = [];
    while (rooms < target) {
      const pairs = Array.from({ length: Math.min(batch, target - rooms) }, (_, at) => rooms + at);
      const share = pool.workers.map((_, at) =>
        pairs.filter((pair) => pair % pool.workers.length === at),
      );
      const opened = await Promise.all(
        pool.workers.map((worker, at) =>
          pool.ask<PairsOpened>(worker, { kind: 'open', pairs: share[at] }),
        ),
      );
      failed.push(...opened.flatMap((each) => each.failed));
      rooms += pairs.length;
    }
    await sleep(Number(values.settle) * 1000);
    // A hold starts just after one of the server's minute reports and ends just before one, so the
    // loop delay, the slowest tick and the longest collection its health gives at the end cover the
    // hold alone when it is a minute or less, and its last minute when it is longer: the server's
    // `load` lines have each minute's. A longer hold is cut to the last report before its end.
    // Ending just after a report, as a hold of whole minutes would, they would cover a few hundred
    // milliseconds.
    await sleep((await readHealth(values.health)).nextReportIn + REPORT_MARGIN);
    const before = await readHealth(values.health);
    const clientsBefore = await counts();
    const began = performance.now();
    const toReport = before.nextReportIn - REPORT_MARGIN;
    const hold =
      longest <= toReport
        ? longest
        : toReport + REPORT_EVERY * Math.floor((longest - toReport) / REPORT_EVERY);
    line({ event: 'hold', phase: 'start', rooms });
    const stall = Number(values.stall) * 1000;
    if (stall > 0) {
      pool.workers.forEach((worker) => worker.postMessage({ kind: 'stall', ms: stall }));
    }
    let after = before;
    let clientsAfter = clientsBefore;
    while (performance.now() - began < hold) {
      await new Promise((resolve) =>
        setTimeout(resolve, Math.min(every, hold - (performance.now() - began))),
      );
      after = await readHealth(values.health);
      clientsAfter = await counts();
      if (performance.now() - began < hold - 1) {
        line({
          event: 'sample',
          rooms,
          rssMb: round(after.memory.rss / 2 ** 20),
          late: after.totals.late - before.totals.late,
        });
      }
    }
    const seconds = (performance.now() - began) / 1000;
    const ticks = after.totals.ticks - before.totals.ticks;
    const late = after.totals.late - before.totals.late;
    const states =
      clientsAfter.reduce((sum, each) => sum + each.states, 0) -
      clientsBefore.reduce((sum, each) => sum + each.states, 0);
    const sockets = clientsAfter.reduce((sum, each) => sum + each.sockets, 0);
    const closed = clientsAfter.reduce((sum, each) => sum + each.closed, 0);
    const passed = ticks > 0 && late <= ticks * 0.001 && closed === 0 && failed.length === 0;
    line({
      event: 'step',
      phase: 'end',
      rooms,
      sockets,
      seconds: round(seconds),
      passed,
      server: {
        rooms: after.rooms,
        players: after.players,
        ticks,
        late,
        lateShare: round(late / Math.max(ticks, 1), 5),
        dropped: after.totals.dropped - before.totals.dropped,
        skipped: after.totals.skipped - before.totals.skipped,
        statesPerSecond: round((after.totals.states - before.totals.states) / seconds),
        kbPerSecond: round((after.totals.bytes - before.totals.bytes) / seconds / 1024),
        takingRooms: after.takingRooms,
        shedding: after.shedding,
        slowestTickMs: round(after.slowestTick, 2),
        gcs: after.totals.gcs - before.totals.gcs,
        gcMs: round(after.totals.gcMs - before.totals.gcMs, 1),
        longestGcMs: round(after.longestGc, 2),
        loopDelayP99Ms: round(after.loopDelay.p99, 2),
        loopDelayMaxMs: round(after.loopDelay.max, 2),
        rssMb: round(after.memory.rss / 2 ** 20),
        heapMb: round(after.memory.heapUsed / 2 ** 20),
      },
      clients: {
        statesPerSocketPerSecond: round(states / Math.max(sockets, 1) / seconds),
        missed:
          clientsAfter.reduce((sum, each) => sum + each.missed, 0) -
          clientsBefore.reduce((sum, each) => sum + each.missed, 0),
        longestGapMs: round(Math.max(...clientsAfter.map((each) => each.longestGap)), 1),
        closed,
        refused: failed.slice(0, 3),
        loopDelayP99Ms: round(Math.max(...clientsAfter.map((each) => each.loopDelayP99)), 2),
      },
    });
    if (!passed && !values.all) {
      break;
    }
  }
  await Promise.all(pool.workers.map((worker) => worker.postMessage({ kind: 'stop' })));
  await new Promise((resolve) => setTimeout(resolve, 1000));
  line({ event: 'done', rooms });
  process.exit(0);
}

/** How Ben sees seat 0, Ana's, from the newest roster he has. */
function seenByBen(ben: ScriptedClient): 'playing' | 'reconnecting' | 'gone' {
  const roster = [...ben.messages].reverse().find((message) => message.t === 'roster');
  const seat = roster?.t === 'roster' ? roster.seats[0] : undefined;

  return seat === null ? 'gone' : seat?.connected === false ? 'reconnecting' : 'playing';
}

/** `slow`: Ana stops reading and goes on sending; a line a second, as Ben sees her. */
async function slow(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: {
      url: { type: 'string', default: 'ws://127.0.0.1:4002/play' },
      origin: { type: 'string' },
      after: { type: 'string', default: '10' },
      seconds: { type: 'string', default: '600' },
    },
  });
  const settings = settingsFrom({ url: values.url, origin: values.origin });
  const { ana, ben, room } = await openPair({ settings, pair: 1, keep: false });
  line({ event: 'seated', room });
  const driver = drive();
  driver.add(ana, randomWalk(1));
  driver.add(ben, randomWalk(2));
  let anaClosed: string | null = null;
  ana.closed.then(({ code, reason }) => {
    anaClosed = `${code}${reason ? ` ${reason}` : ''}`;
  });
  await sleep(Number(values.after) * 1000);
  // Her socket's reading stops: the kernel's buffers fill, then whatever sends to her backs up.
  // Her inputs still go out, so the server never finds her silent.
  ana.socket.pause();
  const stopped = performance.now();
  line({ event: 'stopped-reading', who: 'ana', states: ana.counts.states });
  let last = '';
  for (let second = 1; second <= Number(values.seconds); second++) {
    await sleep(1000);
    const seen = seenByBen(ben);
    const now = `${seen} ${anaClosed ?? ''}`;
    // A line when something changes, and one every ten seconds.
    if (now !== last || second % 10 === 0) {
      line({
        event: 'second',
        since: round((performance.now() - stopped) / 1000),
        ana: seen,
        anaSocket: anaClosed ?? 'open',
        anaUnsent: ana.socket.bufferedAmount,
        benStates: ben.counts.states,
      });
      last = now;
    }
    if (seen === 'gone') {
      break;
    }
  }
  line({ event: 'done', ana: seenByBen(ben), anaSocket: anaClosed ?? 'open' });
  driver.stop();
  ben.send({ t: 'leave' });
  ana.socket.terminate();
  await ben.closed;
  process.exit(0);
}

if (!isMainThread) {
  runWorker(workerData as WorkerSetup);
} else if (process.argv[2] === 'load') {
  load().catch((error: unknown) => {
    line({ event: 'failed', error: error instanceof Error ? error.message : String(error) });
    process.exit(1);
  });
} else if (process.argv[2] === 'try') {
  tryIt().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  });
} else if (process.argv[2] === 'slow') {
  slow().catch((error: unknown) => {
    line({ event: 'failed', error: error instanceof Error ? error.message : String(error) });
    process.exit(1);
  });
} else {
  process.stderr.write(
    'Usage: node dist/play/client.mjs try|load|slow [options]: see server/clientMain.ts.\n',
  );
  process.exit(1);
}
