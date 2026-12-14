// @vitest-environment node
// The type generator run as `pnpm api:types:check` runs it, in a Node process of its own, over a
// scratch folder: the specs it reads, the temporary folder it works in, and a PATH with no pnpm.

import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('generate-api-types.mts', import.meta.url));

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

/** A folder of specs in the scratch one, with an API module's spec in it. */
function specsIn(name: string): string {
  const specs = folder(name);

  writeFileSync(join(specs, 'users.json'), '{}');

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
}

/** `--check`, with no pnpm on the PATH. */
function check({ script = SCRIPT, specs, temp }: CheckParams): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [script, '--check'], {
    encoding: 'utf8',
    env: {
      PATH: folder('bin'),
      TMPDIR: temp,
      TMP: temp,
      TEMP: temp,
      VIDEOGAME_API_SPECS: specs,
    },
  });
}

describe('generate-api-types --check', () => {
  it('says why when pnpm cannot start, and leaves no temporary folder behind', () => {
    const temp = folder('tmp');
    const run = check({ specs: specsIn('specs'), temp });

    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/openapi-typescript failed on \S*users\.json:\n.*ENOENT/);
    expect(readdirSync(temp)).toEqual([]);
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
});
