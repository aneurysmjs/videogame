// @vitest-environment node
import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WelcomeMessage } from '@/modules/game/lib/online/protocol';
import { connect, helloWith, ticketFor } from './client';

/**
 * The bundles as they ship: built by the server's Vite config into a folder with no
 * `node_modules` anywhere above it, run by plain Node as the image runs them, and stopped the way
 * Docker stops a container, with SIGTERM.
 */

const run = promisify(execFile);
const SECRET = 'a-secret-of-thirty-two-bytes-for-tests';
const ROOT = process.cwd();
const OUT = mkdtempSync(join(tmpdir(), 'videogame-play-'));
const VITE = join(ROOT, 'node_modules', '.bin', 'vite');

/** A port nothing listens on now. */
async function freePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
  const { port } = probe.address() as { port: number };
  await new Promise((resolve) => probe.close(resolve));

  return port;
}

interface Running {
  child: ChildProcess;
  lines: Record<string, unknown>[];
  /** The first line that says `event`, once written. */
  line: (event: string) => Promise<Record<string, unknown>>;
  exited: Promise<number | null>;
}

function runServer(port: number): Running {
  const child = spawn(
    process.execPath,
    ['--max-old-space-size=64', '--liftoff-only', join(OUT, 'server.mjs')],
    {
      cwd: OUT,
      env: {
        PATH: process.env.PATH,
        PLAY_TICKET_SECRET: SECRET,
        PLAY_SERVER_ID: 'bundle1',
        PLAY_SERVER_CHARACTER: 'B',
        PORT: String(port),
      },
    },
  );
  const lines: Record<string, unknown>[] = [];
  let waiters: (() => void)[] = [];
  let rest = '';
  child.stdout?.on('data', (chunk: Buffer) => {
    const [first, ...more] = `${rest}${chunk.toString()}`.split('\n').reverse();
    rest = first;
    lines.push(...more.reverse().map((text) => JSON.parse(text) as Record<string, unknown>));
    waiters.forEach((wake) => wake());
    waiters = [];
  });
  const line = async (event: string): Promise<Record<string, unknown>> => {
    for (;;) {
      const found = lines.find((each) => each.event === event);
      if (found) {
        return found;
      }
      await new Promise<void>((resolve) => waiters.push(resolve));
    }
  };
  const exited = new Promise<number | null>((resolve) => child.once('exit', resolve));

  return { child, lines, line, exited };
}

beforeAll(async () => {
  for (const mode of ['production', 'client']) {
    await run(VITE, ['build', '-c', 'server/vite.config.mts', '--mode', mode, '--outDir', OUT], {
      cwd: ROOT,
    });
  }
}, 60_000);

afterAll(() => {
  rmSync(OUT, { recursive: true, force: true });
});

describe('the bundles', () => {
  it('are one file each, importing nothing but Node’s own modules', () => {
    for (const file of ['server.mjs', 'client.mjs']) {
      const text = readFileSync(join(OUT, file), 'utf8');
      const imported = [...text.matchAll(/^import .* from "([^"]+)";$/gm)].map(([, from]) => from);

      expect(imported.length, file).toBeGreaterThan(0);
      expect(
        imported.filter((from) => !from.startsWith('node:')),
        file,
      ).toEqual([]);
    }
  });

  it('serve a match alone, with the build’s versions, and stop on SIGTERM with 1012', async () => {
    const port = await freePort();
    const server = runServer(port);
    const listening = await server.line('listening');
    const versions = { rules: String(listening.rules), content: String(listening.content) };

    expect(versions.rules).toMatch(/^[0-9a-f]{16}$/);
    expect(listening.levels).toEqual(expect.arrayContaining(['yard']));

    const client = connect({ url: `ws://127.0.0.1:${port}/play` });
    await client.opened;
    const ticket = ticketFor({ secret: SECRET, server: 'bundle1', account: 'ana', room: null });
    client.send(helloWith({ versions, ticket, room: null, level: 'yard' }));
    const welcome = (await client.next((message) => message.t === 'welcome')) as WelcomeMessage;
    expect(welcome.room).toMatch(/^B/);
    await client.next((message) => message.t === 'state');

    const told = performance.now();
    server.child.kill('SIGTERM');
    expect((await client.closed).code).toBe(1012);
    expect(await server.exited).toBe(0);
    expect(performance.now() - told).toBeLessThan(10_000);
    expect(server.lines.map((line) => line.event)).toEqual(
      expect.arrayContaining(['signal', 'stopping', 'seat-ended', 'stopped']),
    );
    // Her seat's line, as the server went: its whole stay, on the way out.
    expect(server.lines).toContainEqual(
      expect.objectContaining({
        event: 'seat-ended',
        room: welcome.room,
        seat: 0,
        why: 'restarting',
      }),
    );
  }, 30_000);

  it('refuse to start with a setting that cannot work, naming it', async () => {
    const child = spawn(process.execPath, [join(OUT, 'server.mjs')], {
      cwd: OUT,
      env: { PATH: process.env.PATH, PLAY_TICKET_SECRET: 'short', PLAY_SERVER_ID: 'b1' },
    });
    let out = '';
    child.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString();
    });
    const code = await new Promise((resolve) => child.once('exit', resolve));

    expect(code).toBe(1);
    expect(out).toContain('PLAY_TICKET_SECRET is 5 bytes');
    expect(out).toContain('PLAY_SERVER_CHARACTER is unset');
    expect(out).not.toContain('short');
  });

  it('include the scripted client, which plays the server alone', async () => {
    const port = await freePort();
    const server = runServer(port);
    await server.line('listening');
    const { stdout } = await run(
      process.execPath,
      [join(OUT, 'client.mjs'), 'try', '--url', `ws://127.0.0.1:${port}/play`, '--seconds', '1'],
      {
        cwd: OUT,
        env: { PATH: process.env.PATH, PLAY_TICKET_SECRET: SECRET, PLAY_SERVER_ID: 'bundle1' },
      },
    );
    server.child.kill('SIGTERM');
    await server.exited;

    expect(stdout).toMatch(/^Room B[2-9A-HJ-NP-Z]{5} on yard/);
    expect(stdout).toContain("Both left. 0 frame(s) the site's reader refused");
  }, 30_000);
});
