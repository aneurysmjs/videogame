// @vitest-environment node
// The type generator run as `pnpm api:types:check` runs it, in a Node process of its own, over a
// scratch folder: the specs it reads, the temporary folder it works in, and a PATH with no pnpm.

import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('generate-api-types.mts', import.meta.url));

/** This repo's root. */
const ROOT = fileURLToPath(new URL('..', import.meta.url));

let scratch: string;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'generate-api-types-test-'));
});

afterEach(() => {
  rmSync(scratch, { recursive: true, force: true });
});

/** A folder in the scratch one, made with its parents when it is not there. */
function folder(name: string): string {
  const path = join(scratch, name);

  mkdirSync(path, { recursive: true });

  return path;
}

/**
 * A folder of specs in the scratch one, with a spec for each API module the script knows: it
 * stops at the first one missing. `users` comes first, so what goes wrong goes wrong on it.
 */
function specsIn(name: string): string {
  const specs = folder(name);

  for (const api of ['users', 'settings', 'workbench', 'runs', 'play']) {
    writeFileSync(join(specs, `${api}.json`), '{}');
  }

  return specs;
}

/**
 * The script copied into a repository of its own in the scratch folder (`repo/scripts/`): its
 * root has no committed types, and beside it is where the API's checkout would be.
 */
function copyOfScript(): string {
  const script = join(folder('repo/scripts'), 'generate-api-types.mts');

  copyFileSync(SCRIPT, script);

  return script;
}

interface CheckParams {
  script?: string;
  /** `VIDEOGAME_API_SPECS`, as the shell would set it. */
  specs: string;
  /** The temporary folder it is given. */
  temp: string;
  /** `npm_execpath`: where the package manager running it is, as pnpm and npm set it. */
  execpath?: string;
  /** The folder it is run in; this test's when not given. */
  cwd?: string;
}

/** `--check`, with no pnpm on the PATH. */
function check({
  script = SCRIPT,
  specs,
  temp,
  execpath,
  cwd,
}: CheckParams): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [script, '--check'], {
    cwd,
    encoding: 'utf8',
    env: {
      PATH: folder('bin'),
      TMPDIR: temp,
      TMP: temp,
      TEMP: temp,
      VIDEOGAME_API_SPECS: specs,
      ...(execpath !== undefined && { npm_execpath: execpath }),
    },
  });
}

/** A file `name` in the scratch folder, holding `text`, which may be run. */
function program(name: string, text: string): string {
  const path = join(scratch, name);

  writeFileSync(path, text);
  chmodSync(path, 0o755);

  return path;
}

/** What a stand-in package manager prints, saying how it was run, before it fails. */
const RAN = 'stand-in ran:';

describe('generate-api-types starting pnpm', () => {
  // A `pnpm.cmd` (npm's or Corepack's, on Windows) cannot be started without a shell, so it starts
  // the pnpm that runs it: none is on the PATH here.
  it('starts the pnpm running it, a script of its, with this Node', () => {
    const own = program(
      'pnpm.cjs',
      `console.error('${RAN}', process.argv.slice(2).join(' '));
process.exit(1);
`,
    );
    const run = check({ specs: specsIn('specs'), temp: folder('tmp'), execpath: own });

    expect(run.stderr).toMatch(
      new RegExp(`${RAN} --silent .* dlx openapi-typescript \\S*users\\.json --output`),
    );
  });

  it('starts the pnpm running it as it is when it is an executable (a standalone pnpm)', () => {
    const own = program('pnpm', `#!/bin/sh\necho "${RAN} $*" >&2\nexit 1\n`);
    const run = check({ specs: specsIn('specs'), temp: folder('tmp'), execpath: own });

    expect(run.stderr).toMatch(new RegExp(`${RAN} --silent .* dlx openapi-typescript`));
  });

  it('starts the pnpm on the PATH when another package manager runs it', () => {
    const npm = program('npm-cli.js', `console.error('${RAN} npm'); process.exit(1);\n`);
    const run = check({ specs: specsIn('specs'), temp: folder('tmp'), execpath: npm });

    expect(run.stderr).not.toContain(RAN);
    expect(run.stderr).toMatch(/ENOENT/);
  });
});

describe('generate-api-types --check', () => {
  it('says why when pnpm cannot start, and leaves no temporary folder behind', () => {
    const temp = folder('tmp');
    const run = check({ specs: specsIn('specs'), temp });

    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/openapi-typescript failed on \S*users\.json:\n.*ENOENT/);
    expect(readdirSync(temp)).toEqual([]);
  });

  // What it printed may be only a warning, and say nothing of the failure.
  it.each([
    ['exit 3', 'It exited with 3.'],
    ['kill -TERM $$', 'It was stopped by SIGTERM.'],
  ])('says how openapi-typescript ended, after what it printed (%s)', (end, said) => {
    const own = program('pnpm', `#!/bin/sh\necho "WARN only a warning" >&2\n${end}\n`);
    const run = check({ specs: specsIn('specs'), temp: folder('tmp'), execpath: own });

    expect(run.stderr).toMatch(/failed on \S*users\.json:\nWARN only a warning\n/);
    expect(run.stderr).toContain(said);
  });

  // Run with plain node on Windows, the `pnpm.cmd` npm and Corepack install is not found either.
  it('says to run it through pnpm when no pnpm on the PATH can be started', () => {
    const run = check({ specs: specsIn('specs'), temp: folder('tmp') });

    expect(run.stderr).toContain(
      'No pnpm could be started: run it through pnpm (`pnpm api:types`, `pnpm api:types:check`)',
    );
  });

  it('says a module’s types are missing, not that they differ, and runs nothing for them', () => {
    const run = check({ script: copyOfScript(), specs: specsIn('specs'), temp: folder('tmp') });

    expect(run.status).toBe(1);
    expect(run.stdout).toContain('src/modules/auth/infra/users.generated.ts: missing');
    expect(run.stdout).not.toContain('differs');
    expect(run.stderr).not.toContain('openapi-typescript failed');
  });

  it.each(['', '  '])(
    'reads the sibling checkout’s specs when VIDEOGAME_API_SPECS is %j',
    (specs) => {
      specsIn('videogame-api/openapi');

      const run = check({ script: copyOfScript(), specs, temp: folder('tmp') });

      expect(run.stdout).toContain('never generated from ../videogame-api/openapi/users.json');
      expect(run.stderr).not.toContain('No spec');
    },
  );

  // Through pnpm it is run in the repo's root, so only plain node run elsewhere tells the two apart.
  it('reads a relative VIDEOGAME_API_SPECS from the folder it is run in, not the repo’s root', () => {
    specsIn('elsewhere/specs');

    const run = check({
      script: copyOfScript(),
      specs: 'specs',
      temp: folder('tmp'),
      cwd: folder('elsewhere'),
    });

    expect(run.stderr).not.toContain('No API specs');
    expect(run.stdout).toContain('never generated from ../elsewhere/specs/users.json');
  });
});

describe('the committed types', () => {
  // Git for Windows checks text out with CRLF by default (core.autocrlf), and the generator writes
  // LF: compared byte for byte, the check said every module differed. oxfmt fails on CRLF too.
  it('check out with LF, as the generator writes them, even where git would write CRLF', () => {
    const files = ['src/modules/auth/infra/users.generated.ts', 'scripts/generate-api-types.mts'];
    const out = folder('checkout');
    const run = spawnSync(
      'git',
      ['-c', 'core.autocrlf=true', 'checkout-index', `--prefix=${out}/`, '--', ...files],
      { cwd: ROOT, encoding: 'utf8' },
    );

    expect(run.stderr).toBe('');
    for (const file of files) {
      expect(readFileSync(join(out, file), 'utf8')).not.toContain('\r');
    }
  });
});
