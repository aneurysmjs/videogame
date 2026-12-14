// @vitest-environment node
// The type generator run as `pnpm api:types:check` runs it, in a Node process of its own, over a
// scratch folder: the specs it reads, the temporary folder it works in, and a PATH with no pnpm.

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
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

/** A folder in the scratch one, made empty. */
function folder(name: string): string {
  const path = join(scratch, name);

  mkdirSync(path);

  return path;
}

describe('generate-api-types --check', () => {
  it('says why when pnpm cannot start, and leaves no temporary folder behind', () => {
    const specs = folder('specs');
    const temp = folder('tmp');
    const noPnpm = folder('bin');

    writeFileSync(join(specs, 'users.json'), '{}');

    const run = spawnSync(process.execPath, [SCRIPT, '--check'], {
      encoding: 'utf8',
      env: { PATH: noPnpm, TMPDIR: temp, TMP: temp, TEMP: temp, VIDEOGAME_API_SPECS: specs },
    });

    expect(run.status).toBe(1);
    expect(run.stderr).toMatch(/openapi-typescript failed on \S*users\.json:\n.*ENOENT/);
    expect(readdirSync(temp)).toEqual([]);
  });
});
