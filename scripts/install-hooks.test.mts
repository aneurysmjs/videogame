// @vitest-environment node
// The pre-push hook as `pnpm hooks` writes it, into a git repository of its own in a scratch
// folder (never this checkout's), then run with nothing on the PATH but fakes: a `node` that says
// which version it is, and a `pnpm` that says it ran.

import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('install-hooks.mts', import.meta.url));
const PACKAGE = fileURLToPath(new URL('../package.json', import.meta.url));
/** What the fake pnpm prints, with its arguments after it. */
const PNPM_RAN = 'fake pnpm ran:';

let scratch: string;
let hook: string;

/**
 * This process's environment without git's own variables, which a hook exports (this test runs
 * in the pre-push hook): GIT_DIR left in would point git at this checkout. Nor any git config but
 * the scratch repository's, so a global `core.hooksPath` is not written to either.
 */
function gitEnv(): NodeJS.ProcessEnv {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );

  return { ...env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
}

/** Throws with what `run` printed to stderr when it did not end well. */
function mustPass(what: string, run: SpawnSyncReturns<string>): void {
  if (run.status !== 0) {
    throw new Error(`${what} failed (${run.status}): ${run.stderr || run.error?.message}`);
  }
}

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), 'install-hooks-test-'));

  const repo = join(scratch, 'repo');

  mustPass(
    'git init',
    spawnSync('git', ['init', '--quiet', repo], { encoding: 'utf8', env: gitEnv() }),
  );
  mustPass(
    'pnpm hooks',
    spawnSync(process.execPath, [SCRIPT], {
      encoding: 'utf8',
      env: { ...gitEnv(), GIT_DIR: join(repo, '.git') },
    }),
  );
  hook = join(repo, '.git', 'hooks', 'pre-push');
});

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** A command `name` in `bin` that runs `body` in sh. */
function fake(bin: string, name: string, body: string): void {
  const path = join(bin, name);

  writeFileSync(path, `#!/bin/sh\n${body}\n`);
  chmodSync(path, 0o755);
}

interface HookRun {
  status: number | null;
  stdout: string;
  stderr: string;
}

/** The hook run with a `node` that says it is `nodeVersion` (null: no node), and a fake pnpm. */
function push(nodeVersion: string | null): HookRun {
  const bin = mkdtempSync(join(scratch, 'bin-'));

  fake(bin, 'pnpm', `echo "${PNPM_RAN} $*"`);

  if (nodeVersion !== null) {
    fake(bin, 'node', `echo ${nodeVersion}`);
  }

  return spawnSync('/bin/sh', [hook], { encoding: 'utf8', env: { PATH: bin } });
}

describe('the pre-push hook', () => {
  it.each(['v22.18.0', 'v22.22.1', 'v24.0.0', 'v26.15.0', 'v100.0.0'])(
    'runs pnpm check on Node %s',
    (version) => {
      const run = push(version);

      expect(run).toMatchObject({ status: 0 }); // its stderr shown in the diff when not
      expect(run.stdout).toContain(`${PNPM_RAN} check`);
    },
  );

  it.each(['v18.20.4', 'v20.19.0', 'v22.13.1', 'v22.17.9', 'v23.6.0', 'v23.11.0'])(
    'stops on Node %s before pnpm check, saying why',
    (version) => {
      const run = push(version);

      expect(run.status).toBe(1);
      expect(run.stderr).toContain(
        `the checks need Node 22.18 or later, but not 23; this is ${version}.`,
      );
      expect(run.stderr).toContain('.nvmrc');
      expect(run.stdout).not.toContain(PNPM_RAN);
    },
  );

  it('stops with no Node on the PATH, saying so', () => {
    const run = push(null);

    expect(run.status).toBe(1);
    expect(run.stderr).toContain('this is no Node at all.');
    expect(run.stdout).not.toContain(PNPM_RAN);
  });

  // The hook's numbers are these: change the range there with the one here.
  it('takes the Node versions package.json says it needs', () => {
    const { engines } = JSON.parse(readFileSync(PACKAGE, 'utf8'));

    expect(engines.node).toBe('^22.18.0 || >=24');
  });
});
