// The game server's load test, as the multiplayer plan's Testing section sets it. The server's image
// runs in a container the droplet's size: pinned to one core (--cpuset-cpus, never a quota), its
// memory capped with no swap, and Node's own program counted: the pages of Node's binary and its
// libraries are dropped first, so the server is the one to read them. The scripted clients run in a
// container of their own on other cores, from another image (node:26-alpine), so they never read
// those files first; rooms of two filled step by step. A third container (alpine, no Node) reads the
// server's cgroup from outside it. Run it with Docker running:
//
//   pnpm server:build && pnpm server:load [--steps 1,2,4] [--hold 60] [--all] [--out <dir>]
//
// The clients walk and fire everything there is to carry. --stall 8 has one player of each room stop
// reading for the first 8 s of each hold, so what the server keeps for them counts in the peak.
//
// --memory 384m tries another cap, and --server-cpu and --client-cpus other cores: a GitHub runner has
// four, and is the droplet's amd64 (.github/workflows/play-container.yml).
//
// The long run is one step of one room, held for 30 minutes: pnpm server:load --steps 1 --hold 1800
//
// Each step prints a JSON line: the clients' counts and the server's (ticks late, states, bytes),
// with the cgroup's CPU, memory and file pages read again over the hold. A step passes when at most
// 0.1% of its ticks ran late, no socket closed, no room was refused, and no file page was read
// again. The last step that passed is the ceiling. It stops at the first that fails, unless --all.
//
// Everything it makes is named videogame-play-load-<id> (two containers and a sampler, a network,
// an image tag) and removed at the end, Ctrl-C and SIGTERM included. It pulls node:26-slim, node:26-alpine and
// alpine if Docker lacks them, and leaves those. --out <dir> keeps the raw lines there (steps,
// clients and samples as they come, the server's when the run ends, however it ends).
//
// Against the droplet, through nginx (.github/workflows/play-runs.yml runs it):
//
//   node scripts/play-load.mts --droplet droplet --url wss://videogame-api.jero.dev/play \
//     --origin https://videogame.jero.dev --address-header X-Load-Address --steps 75,100 --hold 300
//
// There the server is the one running (videogame-play-play-1), restarted by the workflow first:
// Node's pages dropped, its room limit raised and CLIENT_IP_HEADER naming --address-header. The
// clients run on this machine, with this environment's PLAY_TICKET_SECRET and PLAY_SERVER_ID. The
// same sampler reads the container's cgroup over SSH (`--droplet` is an SSH host), with no Node,
// and the server's health comes through an SSH tunnel. Nothing is made there, so nothing is removed.
// A step past 150 rooms is refused: 300 sockets are 600 of the 768 connections nginx's one worker
// has, and the API's requests need the rest.

import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

/** The bundles `pnpm server:build` writes. */
const BUNDLES = fileURLToPath(new URL('../dist/play/', import.meta.url));

/** The image's recipe, built from the bundles' folder alone. */
const DOCKERFILE = fileURLToPath(new URL('../server/Dockerfile', import.meta.url));

/** The server's cap on the droplet (compose.yml), and no swap, unless `--memory` says otherwise. */
const MEMORY = '256m';

/** What the server is called by inside the network, and its port there. */
const ALIAS = 'play';
const PORT = 4002;

/** The server's settings for the run. Its secret is made fresh each run and kept in memory. */
const SERVER_ID = 'load1';
const CHARACTER = 'L';

/** High enough that the room limit never stops a step: the step finds where the server does. */
const MAX_ROOMS = '100000';

/** Where Docker Desktop's VM keeps a container's cgroup (cgroup v2, the cgroupfs driver). */
const CGROUP_ROOT = '/sys/fs/cgroup/docker';

/**
 * A container's cgroup on this machine: where a Linux host keeps it if it is there, a GitHub
 * runner's for one; else Docker Desktop's, which is in its VM and can't be looked for from here.
 */
const cgroupHere = (id: string): string =>
  cgroupsOf(id).find((each) => existsSync(each)) ?? `${CGROUP_ROOT}/${id}`;

/** On the droplet: the game server's container. */
const DROPLET_CONTAINER = 'videogame-play-play-1';

/**
 * Where a host keeps a container's cgroup (v2): the droplet's Docker under systemd, then Docker's
 * own layout (cgroupfs), as Docker Desktop's VM has it.
 */
const cgroupsOf = (id: string): string[] => [
  `/sys/fs/cgroup/system.slice/docker-${id}.scope`,
  `/sys/fs/cgroup/docker/${id}`,
];

/** Through the droplet's nginx, no more: 2 connections a socket, 768 for its one worker. */
const DROPLET_MOST_ROOMS = 150;

/** Where the SSH tunnel brings the droplet's health route, on this machine. */
const TUNNEL_PORT = 14002;

/** The clients' image: Node, from files the server's image does not share. */
const CLIENT_IMAGE = 'node:26-alpine';

/** The sampler's image: a shell and awk, and no Node. */
const SAMPLER_IMAGE = 'alpine:latest';

/**
 * The sampler: once a second, the server's cgroup as one JSON line, read from outside its container
 * so reading costs the server nothing. Busybox's clock has whole seconds only, so the lines are
 * stamped as they arrive here, as the clients' are. Beside memory and CPU, what tells a late tick's
 * cause: pages read again and major faults (Node's program read from disk), how often the cap was
 * hit, the cgroup's pressure (time its tasks waited for a core, for memory, for the disk, µs), and
 * the server's core's interrupt time in the VM (/proc/stat, in hundredths of a second).
 *
 * It stops at the first line it cannot write, or cannot read: over SSH, killing the client leaves
 * a shell with no terminal running on the droplet until a write fails, and a loop that went on
 * would read the cgroup there once a second for good.
 */
const SAMPLER = String.raw`
some() { awk '$1 == "some" { sub("total=", "", $5); print $5 }' "$1" 2>/dev/null || echo null; }
while :; do
  awk -v current="$(cat "$1/memory.current")" \
      -v peak="$(cat "$1/memory.peak" 2>/dev/null || echo null)" \
      -v cpu="$(awk '$1 == "usage_usec" { print $2 }' "$1/cpu.stat")" \
      -v oom="$(awk '$1 == "oom_kill" { print $2 }' "$1/memory.events")" \
      -v hitmax="$(awk '$1 == "max" { print $2 }' "$1/memory.events")" \
      -v cpuwait="$(some "$1/cpu.pressure")" \
      -v memwait="$(some "$1/memory.pressure")" \
      -v iowait="$(some "$1/io.pressure")" \
      -v irq="$(awk -v core="cpu$2" '$1 == core { print $7 + $8 }' /proc/stat)" '
    $1 == "anon" { anon = $2 }
    $1 == "file" { file = $2 }
    $1 == "file_mapped" { mapped = $2 }
    $1 == "sock" { sock = $2 }
    $1 == "workingset_refault_file" { refault = $2 }
    $1 == "pgmajfault" { majfault = $2 }
    END {
      printf "{\"current\":%s,\"peak\":%s,\"anon\":%s,\"file\":%s,\"mapped\":%s,\"sock\":%s,", current, peak, anon, file, mapped, sock
      printf "\"refault\":%s,\"majfault\":%s,\"hitMax\":%s,\"oomKill\":%s,\"cpu\":%s,", refault, majfault, hitmax, oom, cpu
      printf "\"cpuWait\":%s,\"memWait\":%s,\"ioWait\":%s,\"irq\":%s}\n", cpuwait, memwait, iowait, irq
    }' "$1/memory.stat" || exit 0
  sleep 1
done
`;

/**
 * Drops the page cache of Node's binary and of each library it loads, in the server's image, so the
 * server reads them itself and its cgroup is charged them.
 */
const DROP_NODE = String.raw`
for file in /usr/local/bin/node $(ldd /usr/local/bin/node | awk '{ for (i = 1; i <= NF; i++) if ($i ~ /^\//) print $i }'); do
  dd if="$file" iflag=nocache count=0 status=none
done
`;

/** One reading of the server's cgroup. */
interface Sample {
  /** When it arrived here, ms since the epoch. */
  t: number;
  /** Memory charged to the container, bytes: Node's program among it, once the server read it. */
  current: number;
  /** The most it has been since the container started, its warm-up included; null: not kept. */
  peak: number | null;
  anon: number;
  file: number;
  /** File pages mapped into the server's process: Node's program, mostly. */
  mapped: number;
  sock: number;
  /** File pages the kernel dropped and had to read again: the sign the cap is too tight. */
  refault: number;
  /** Faults that read from disk. */
  majfault: number;
  /** Times the cgroup's memory reached its cap. */
  hitMax: number;
  oomKill: number;
  /** Pressure: µs some task of the cgroup waited for a core, for memory, for the disk. */
  cpuWait: number | null;
  memWait: number | null;
  ioWait: number | null;
  /** The server's core's interrupt and softirq time, hundredths of a second. */
  irq: number;
  /** CPU time used, µs. */
  cpu: number;
}

/** A line the clients print (server/clientMain.ts, its load mode). */
interface ClientLine {
  /** When it arrived here, ms since the epoch, on the samples' clock. */
  at: number;
  event: string;
  rooms?: number;
  passed?: boolean;
  [field: string]: unknown;
}

/** What the cgroup did over a hold. */
interface Held {
  cpuShare: number;
  memoryMb: { least: number; most: number; first: number; last: number };
  anonMb: number;
  sockMb: number;
  refaulted: number;
  majorFaults: number;
  hitMax: number;
  oomKilled: number;
  /** ms some task of the server's waited, over the window: for a core, memory, the disk. */
  waitedMs: { cpu: number | null; memory: number | null; io: number | null };
  /** ms the server's core spent on interrupts over the window. */
  irqMs: number;
}

/** What the cgroup did over a whole step, its filling included. */
interface Stepped {
  refaulted: number;
  majorFaults: number;
  hitMax: number;
  memoryMb: number;
}

interface Names {
  server: string;
  clients: string;
  sampler: string;
  network: string;
  image: string;
}

function fail(message: string): never {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function docker(args: string[], env?: NodeJS.ProcessEnv): string {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    env: env ?? process.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

/** A command to follow: docker unless named, and what to write to its input, if anything. */
interface Followed {
  command?: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  input?: string;
}

/** Runs a command with its output read a line at a time, its errors passed through. */
function follow(
  { command = 'docker', args, env, input }: Followed,
  onLine: (line: string) => void,
): ChildProcess {
  const child = spawn(command, args, {
    env,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'inherit'],
  });
  if (input !== undefined && child.stdin) {
    child.stdin.end(input);
  }
  if (child.stdout) {
    createInterface({ input: child.stdout }).on('line', onLine);
  }

  return child;
}

/** A word for the remote shell ssh hands its command to: quoted, so it arrives as it is. */
const quoted = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`;

/** A command on an SSH host, its output. */
function onHost(host: string, words: string[]): string {
  return execFileSync('ssh', [host, words.map(quoted).join(' ')], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

const mb = (bytes: number): number => Math.round((bytes / 2 ** 20) * 10) / 10;

/** The samples taken in [from, to], ms. */
const within = (samples: Sample[], from: number, to: number): Sample[] =>
  samples.filter((each) => each.t >= from && each.t <= to);

function heldOver(samples: Sample[]): Held | null {
  if (samples.length < 2) {
    return null;
  }
  const first = samples[0];
  const last = samples[samples.length - 1];
  const currents = samples.map((each) => each.current);

  return {
    cpuShare: Math.round(((last.cpu - first.cpu) / ((last.t - first.t) * 1000)) * 1000) / 1000,
    memoryMb: {
      least: mb(Math.min(...currents)),
      most: mb(Math.max(...currents)),
      first: mb(first.current),
      last: mb(last.current),
    },
    anonMb: mb(Math.max(...samples.map((each) => each.anon))),
    sockMb: mb(Math.max(...samples.map((each) => each.sock))),
    refaulted: last.refault - first.refault,
    majorFaults: last.majfault - first.majfault,
    hitMax: last.hitMax - first.hitMax,
    oomKilled: last.oomKill - first.oomKill,
    waitedMs: {
      cpu: waited(first.cpuWait, last.cpuWait),
      memory: waited(first.memWait, last.memWait),
      io: waited(first.ioWait, last.ioWait),
    },
    irqMs: (last.irq - first.irq) * 10,
  };
}

/** A pressure total's growth, µs, as ms; null where the kernel keeps none. */
const waited = (from: number | null, to: number | null): number | null =>
  from === null || to === null ? null : Math.round((to - from) / 100) / 10;

function steppedOver(samples: Sample[]): Stepped | null {
  if (samples.length < 2) {
    return null;
  }
  const first = samples[0];
  const last = samples[samples.length - 1];

  return {
    refaulted: last.refault - first.refault,
    majorFaults: last.majfault - first.majfault,
    hitMax: last.hitMax - first.hitMax,
    memoryMb: mb(Math.max(...samples.map((each) => each.current))),
  };
}

function line(fields: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(fields)}\n`);
  keep('steps.jsonl', fields);
}

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Removes what this run made, whatever state it got to. */
function tearDown(names: Names): void {
  for (const args of [
    ['rm', '-f', names.clients, names.sampler, names.server],
    ['network', 'rm', names.network],
    ['image', 'rm', names.image],
  ]) {
    try {
      docker(args);
    } catch {
      // Not made yet, or gone already.
    }
  }
}

const { values } = parseArgs({
  options: {
    steps: { type: 'string', default: '1,2,4,6,8' },
    hold: { type: 'string', default: '60' },
    settle: { type: 'string', default: '5' },
    every: { type: 'string' },
    stall: { type: 'string', default: '0' },
    'server-cpu': { type: 'string', default: '1' },
    'client-cpus': { type: 'string', default: '2-9' },
    memory: { type: 'string', default: MEMORY },
    workers: { type: 'string', default: '6' },
    all: { type: 'boolean', default: false },
    out: { type: 'string' },
    droplet: { type: 'string' },
    url: { type: 'string' },
    origin: { type: 'string' },
    'address-header': { type: 'string' },
  },
});

/** The droplet's SSH host, or `null` for a container here. */
const droplet = values.droplet ?? null;

for (const file of droplet ? ['client.mjs'] : ['server.mjs', 'client.mjs']) {
  if (!existsSync(resolve(BUNDLES, file))) {
    fail(`No dist/play/${file}: run pnpm server:build first.`);
  }
}
const steps = values.steps.split(',').map(Number);
if (steps.some((rooms) => !Number.isInteger(rooms) || rooms < 1)) {
  fail('Usage: pnpm server:load [--steps 1,2,4] [--hold 60] [--all] [--out <dir>]');
}
if (droplet) {
  if (!values.url) {
    fail('Against the droplet, --url names its socket: wss://videogame-api.jero.dev/play');
  }
  if (steps.some((rooms) => rooms > DROPLET_MOST_ROOMS)) {
    fail(`Against the droplet, at most ${DROPLET_MOST_ROOMS} rooms: nginx carries no more.`);
  }
  if (!process.env.PLAY_TICKET_SECRET?.trim() || !process.env.PLAY_SERVER_ID?.trim()) {
    fail("Against the droplet, set PLAY_TICKET_SECRET and PLAY_SERVER_ID: the server's own.");
  }
}
const out = values.out ? resolve(values.out) : null;
if (out) {
  mkdirSync(out, { recursive: true });
  for (const file of ['steps.jsonl', 'clients.jsonl', 'samples.jsonl']) {
    writeFileSync(resolve(out, file), '');
  }
}

/**
 * Under --out, a line added to one of the run's files as it comes, so a run stopped early (a long
 * one cancelled at its fourth hour) keeps what it read until then.
 */
function keep(file: string, fields: object): void {
  if (out) {
    appendFileSync(resolve(out, file), `${JSON.stringify(fields)}\n`);
  }
}

const id = randomBytes(3).toString('hex');
const base = `videogame-play-load-${id}`;
const names: Names = {
  server: `${base}-server`,
  clients: `${base}-clients`,
  sampler: `${base}-sampler`,
  network: base,
  image: `videogame-play:load-${id}`,
};
// Here, the secret is made fresh each run and reaches the containers through Docker's environment
// (`-e NAME` with no value), so it is on no command line. Against the droplet it is the server's,
// from this environment, and reaches the clients the same way.
const env = droplet
  ? process.env
  : { ...process.env, PLAY_TICKET_SECRET: randomBytes(32).toString('base64url') };
const children: ChildProcess[] = [];
const samples: Sample[] = [];
const clientLines: ClientLine[] = [];
const startedAt = new Date().toISOString();

/**
 * Under --out, the server's lines since this run began, once, however it ends: before the clients
 * stop, and before the server's container is removed here, or replaced on the droplet. No ticket,
 * token, secret or address is in any.
 */
let serverLogKept = false;
function keepServerLog(): void {
  if (!out || serverLogKept) {
    return;
  }
  serverLogKept = true;
  try {
    const log = serverDocker(['logs', '--since', startedAt, container]);
    writeFileSync(resolve(out, 'server.jsonl'), `${log}\n`);
  } catch {
    process.stderr.write("The server's log could not be read.\n");
  }
}

const stopAll = (): void => {
  keepServerLog();
  for (const child of children) {
    child.kill();
  }
  if (!droplet) {
    tearDown(names);
  }
};
for (const [signal, code] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
] as const) {
  process.on(signal, () => {
    stopAll();
    process.exit(code);
  });
}

/** docker on the server's machine: here, or on the droplet over SSH. */
const serverDocker = (args: string[]): string =>
  droplet ? onHost(droplet, ['docker', ...args]) : docker(args);

/** The server's container. */
const container = droplet ? DROPLET_CONTAINER : names.server;

/** The server's core, as /proc/stat names it, for its interrupts. */
const serverCore = droplet ? '0' : values['server-cpu'];

/** Asks for health until it answers. */
async function waitForHealth(url: string): Promise<void> {
  for (let tries = 0; tries < 50; tries++) {
    try {
      if ((await fetch(url)).ok) {
        return;
      }
    } catch {
      // Not yet.
    }
    await sleep(200);
  }
  throw new Error(`no health at ${url}`);
}

try {
  if (!droplet) {
    process.stderr.write(`Building ${names.image} from dist/play.\n`);
    docker(['build', '-q', '-f', DOCKERFILE, '-t', names.image, BUNDLES]);
    docker(['network', 'create', names.network]);
    docker(['run', '--rm', '--entrypoint', 'sh', names.image, '-c', DROP_NODE]);
    docker(
      [
        'run',
        '-d',
        '--name',
        names.server,
        '--network',
        names.network,
        '--network-alias',
        ALIAS,
        '--cpuset-cpus',
        values['server-cpu'],
        '--memory',
        values.memory,
        '--memory-swap',
        values.memory,
        '-e',
        'PLAY_TICKET_SECRET',
        '-e',
        `PLAY_SERVER_ID=${SERVER_ID}`,
        '-e',
        `PLAY_SERVER_CHARACTER=${CHARACTER}`,
        '-e',
        `PLAY_MAX_ROOMS=${MAX_ROOMS}`,
        '-e',
        'CLIENT_IP_HEADER=X-Real-IP',
        names.image,
      ],
      env,
    );
  }
  const serverId = serverDocker(['inspect', '-f', '{{.Id}}', container]);
  const cgroup = droplet
    ? onHost(droplet, [
        'sh',
        '-c',
        'for dir in "$@"; do if [ -f "$dir/memory.current" ]; then echo "$dir"; break; fi; done',
        'cgroup',
        ...cgroupsOf(serverId),
      ])
    : cgroupHere(serverId);
  if (!cgroup) {
    throw new Error(`No cgroup for ${container} at ${cgroupsOf(serverId).join(' or ')}`);
  }
  const sampler: Followed = droplet
    ? {
        command: 'ssh',
        args: [droplet, `sh -s ${cgroup} ${serverCore}`],
        env,
        input: SAMPLER,
      }
    : {
        args: [
          'run',
          '--rm',
          '--name',
          names.sampler,
          '--cgroupns',
          'host',
          '-v',
          '/sys/fs/cgroup:/sys/fs/cgroup:ro',
          '--cpuset-cpus',
          values['client-cpus'],
          SAMPLER_IMAGE,
          'sh',
          '-c',
          SAMPLER,
          'sampler',
          cgroup,
          serverCore,
        ],
        env,
      };
  children.push(
    follow(sampler, (text) => {
      const sample: Sample = { ...(JSON.parse(text) as Omit<Sample, 't'>), t: Date.now() };
      samples.push(sample);
      keep('samples.jsonl', sample);
    }),
  );
  // The droplet's health route, on its loopback, brought here.
  if (droplet) {
    children.push(
      spawn('ssh', ['-N', '-L', `127.0.0.1:${TUNNEL_PORT}:127.0.0.1:${PORT}`, droplet], {
        stdio: 'ignore',
      }),
    );
    await waitForHealth(`http://127.0.0.1:${TUNNEL_PORT}/health`);
  }
  // Idle, with Node's program read and its rules warmed up.
  await sleep(10_000);
  if (samples.length === 0) {
    throw new Error(`No sample of the server's cgroup: is it at ${cgroup}?`);
  }
  const idle = samples[samples.length - 1];
  // What the server's process holds of mapped files, by its own count: the cgroup's mapped pages
  // should match it, or some of Node's program is charged elsewhere.
  const status = serverDocker(['exec', container, 'cat', '/proc/1/status']);
  const statusKb = (field: string): number =>
    Number(new RegExp(`^${field}:\\s+(\\d+) kB$`, 'm').exec(status)?.[1] ?? Number.NaN);
  line({
    event: 'idle',
    memoryMb: mb(idle.current),
    peakMb: idle.peak === null ? null : mb(idle.peak),
    anonMb: mb(idle.anon),
    fileMb: mb(idle.file),
    mappedMb: mb(idle.mapped),
    process: {
      rssFileMb: mb(statusKb('RssFile') * 1024),
      rssAnonMb: mb(statusKb('RssAnon') * 1024),
    },
    cores: droplet
      ? { server: 'the droplet', clients: 'this machine' }
      : { server: values['server-cpu'], clients: values['client-cpus'] },
    arch: droplet ? onHost(droplet, ['uname', '-m']) : docker(['info', '-f', '{{.Architecture}}']),
  });

  const loadArgs = [
    'load',
    '--steps',
    steps.join(','),
    '--hold',
    values.hold,
    '--settle',
    values.settle,
    '--workers',
    values.workers,
    '--stall',
    values.stall,
    '--all',
    ...(values.every ? ['--every', values.every] : []),
    ...(values.origin ? ['--origin', values.origin] : []),
    ...(values['address-header'] ? ['--address-header', values['address-header']] : []),
  ];
  const clientsRun: Followed = droplet
    ? {
        command: process.execPath,
        args: [
          resolve(BUNDLES, 'client.mjs'),
          ...loadArgs,
          '--url',
          values.url ?? '',
          '--health',
          `http://127.0.0.1:${TUNNEL_PORT}/health`,
        ],
        env,
      }
    : {
        args: [
          'run',
          '--rm',
          '--name',
          names.clients,
          '--network',
          names.network,
          '--cpuset-cpus',
          values['client-cpus'],
          '-v',
          `${resolve(BUNDLES, 'client.mjs')}:/app/client.mjs:ro`,
          '-e',
          'PLAY_TICKET_SECRET',
          '-e',
          `PLAY_SERVER_ID=${SERVER_ID}`,
          CLIENT_IMAGE,
          'node',
          '/app/client.mjs',
          ...loadArgs,
          '--url',
          `ws://${ALIAS}:${PORT}/play`,
          '--health',
          `http://${ALIAS}:${PORT}/health`,
        ],
        env,
      };
  const clients = follow(clientsRun, (text) => {
    const parsed: ClientLine = { ...(JSON.parse(text) as ClientLine), at: Date.now() };
    clientLines.push(parsed);
    keep('clients.jsonl', parsed);
    if (parsed.event === 'filling') {
      process.stderr.write(`Filling ${parsed.rooms} rooms.\n`);
    } else if (parsed.event === 'failed') {
      process.stderr.write(`The clients failed: ${String(parsed.error)}\n`);
    }
  });
  children.push(clients);
  let clientsDone = false;
  clients.on('close', () => {
    clientsDone = true;
  });

  // The clients run every step (--all): this decides, with the cgroup, which pass.
  let ceiling: Record<string, unknown> | null = null;
  let seen = 0;
  let holdStart = 0;
  let stepStart = 0;
  let stopped = false;
  while (!stopped) {
    await sleep(500);
    const lastRead = clientsDone;
    for (; seen < clientLines.length; seen++) {
      const each = clientLines[seen];
      if (each.event === 'filling') {
        stepStart = each.at;
      } else if (each.event === 'hold') {
        holdStart = each.at;
      } else if (each.event === 'step') {
        const held = heldOver(within(samples, holdStart, each.at));
        const passed =
          each.passed === true && held !== null && held.refaulted === 0 && held.oomKilled === 0;
        // The step's filling too: pages read again as rooms open count against the step's load.
        const whole = steppedOver(within(samples, stepStart, each.at));
        const step = { ...each, passed, cgroup: held, whole };
        line(step);
        if (passed) {
          ceiling = step;
        } else if (!values.all) {
          stopped = true;
          break;
        }
      } else if (each.event === 'done' || each.event === 'failed') {
        stopped = true;
      }
    }
    stopped ||= lastRead;
  }
  const oomKilled = serverDocker(['inspect', '-f', '{{.State.OOMKilled}}', container]) === 'true';
  keepServerLog();
  line({
    event: 'ceiling',
    rooms: ceiling?.rooms ?? 0,
    connections: Number(ceiling?.rooms ?? 0) * 2,
    oomKilled,
    peakMemoryMb: mb(Math.max(...samples.map((each) => Math.max(each.current, each.peak ?? 0)))),
  });
  process.stderr.write(
    ceiling
      ? `Ceiling: ${ceiling.rooms} rooms of two, the last step that passed.\n`
      : 'No step passed.\n',
  );
  if (!ceiling) {
    process.exitCode = 1;
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
} finally {
  stopAll();
}
