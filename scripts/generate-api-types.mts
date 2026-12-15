// The types of the videogame API's requests and answers, generated from its OpenAPI specs: one file
// per API module, so the UI never declares an API shape by hand (a hand-copied interface compiles,
// looks right, and is silently a field behind). How to run it:
//
//   pnpm api:types [<module>…]   (or: node scripts/generate-api-types.mts [<module>…])
//   pnpm api:types:check         (or: node scripts/generate-api-types.mts --check)
//
// Run with plain node it starts the `pnpm` on the PATH, which on Windows must be a standalone
// `pnpm.exe` (`pnpm()` says why): through pnpm, as above, it runs anywhere.
//
// It reads the specs the API commits, `openapi/<module>.json`, from the sibling checkout
// (`../videogame-api/openapi`), or from the folder `VIDEOGAME_API_SPECS` names (a relative one from
// where it is run). It writes
// `src/modules/<ui module>/infra/<api module>.generated.ts`, which is committed, so a clone
// type-checks without the API beside it. Safe to run again: the same spec gives the same bytes.
// `--check` writes nothing in the repo: it generates into a temporary folder and fails if a
// committed file differs or is missing, which `pnpm check` (and so the pre-push hook) runs.
//
// openapi-typescript needs TypeScript's classic compiler, and the app's is TypeScript 7 (native),
// so both run pinned through `pnpm dlx`, and neither is a dependency of the app.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The generator, pinned: another version may write other bytes, which the check would call drift. */
const OPENAPI_TYPESCRIPT = 'openapi-typescript@7.13.0';

/** The classic TypeScript compiler openapi-typescript runs on. */
const CLASSIC_TYPESCRIPT = 'typescript@5.9.3';

/** The repo's root, from this script's place. */
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** `VIDEOGAME_API_SPECS`, unless it is set but blank, which says nothing. */
const GIVEN_SPECS = process.env.VIDEOGAME_API_SPECS?.trim() || null;

/**
 * Where the API's specs are: the sibling checkout's, unless `VIDEOGAME_API_SPECS` says otherwise,
 * a path from the folder it is run in, as any path given to a command is (through pnpm, the
 * repo's root).
 */
const SPECS = GIVEN_SPECS ? resolve(GIVEN_SPECS) : resolve(ROOT, '../videogame-api/openapi');

/**
 * Each API module the UI calls, by its spec's name, and the UI module its types go in. The API's
 * `users` module keeps the accounts, which are the `auth` module's business here; its `settings`
 * module keeps a player's theme and language, the `settings` module's here too; its `workbench`
 * module keeps the admin's tuning draft, which is the editor's, in the admin's tools (`studio`); its
 * `runs` module keeps a player's games and their best, which are the game's (`game`); and its `play`
 * module hands out the tickets an online match is joined with, the game's too.
 */
const MODULES: Readonly<Record<string, string>> = {
  users: 'auth',
  settings: 'settings',
  workbench: 'studio',
  runs: 'game',
  play: 'game',
};

const USAGE = 'Usage: node scripts/generate-api-types.mts [--check] [<module>…]';

/** One API module's spec, and the file its types go in. */
interface ModuleFiles {
  api: string;
  spec: string;
  output: string;
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function filesOf(api: string): ModuleFiles {
  return {
    api,
    spec: join(SPECS, `${api}.json`),
    output: join(ROOT, 'src', 'modules', MODULES[api], 'infra', `${api}.generated.ts`),
  };
}

/** A program to start, and what to give it. */
interface Command {
  file: string;
  args: string[];
}

/**
 * pnpm, run with `args`, started with no shell. `execFileSync('pnpm')` cannot start the `pnpm.cmd`
 * that npm and Corepack install on Windows, so this starts the pnpm running this script, which
 * says where it is (`npm_execpath`): a script of its (`pnpm.cjs`) with this Node, or its own
 * executable (`pnpm.exe`, a standalone pnpm) as it is. Run by hand, or by another package manager,
 * it is the `pnpm` on the PATH: on Windows, only a standalone `pnpm.exe` is found so, and with
 * none the run fails saying to start it through pnpm (`NO_PNPM`).
 */
function pnpm(args: readonly string[]): Command {
  const own = process.env.npm_execpath;

  if (!own || !basename(own).toLowerCase().startsWith('pnpm')) {
    return { file: 'pnpm', args: [...args] };
  }

  return /\.[cm]?js$/i.test(own)
    ? { file: process.execPath, args: [own, ...args] }
    : { file: own, args: [...args] };
}

/**
 * Write `spec`'s types to `output`, as openapi-typescript writes them. Throws when it cannot, with
 * the reason, so a `--check` still removes its temporary folder before the run fails.
 */
function generate(spec: string, output: string): void {
  const command = pnpm([
    '--silent',
    `--package=${CLASSIC_TYPESCRIPT}`,
    `--package=${OPENAPI_TYPESCRIPT}`,
    'dlx',
    'openapi-typescript',
    spec,
    '--output',
    output,
  ]);

  try {
    execFileSync(command.file, command.args, { stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (error) {
    const why = whyItFailed(error, command);
    const failure = `openapi-typescript failed on ${relative(ROOT, spec)}:\n${why}`;

    throw new Error(failure, { cause: error });
  }
}

/** What to do when no `pnpm` on the PATH could be started. */
const NO_PNPM =
  'No pnpm could be started: run it through pnpm (`pnpm api:types`, `pnpm api:types:check`), ' +
  'which says where it is. On Windows, run with plain node, only a standalone pnpm.exe is found: ' +
  'the pnpm.cmd that npm and Corepack install cannot be started without a shell.';

/** What a program that ran and failed left behind, as `execFileSync` throws it. */
interface RunFailure {
  stderr?: Buffer | null;
  status?: number | null;
  signal?: string | null;
}

/** How a program that ran ended: the code it exited with, or the signal that stopped it. */
function endOf({ status, signal }: RunFailure): string | null {
  if (signal) {
    return `It was stopped by ${signal}.`;
  }

  return typeof status === 'number' ? `It exited with ${status}.` : null;
}

/**
 * What openapi-typescript printed when it failed, and how it ended (what it printed may be only a
 * warning); or, when nothing ran, why it could not start, and, when that was the `pnpm` on the
 * PATH, what to do about it.
 */
function whyItFailed(error: unknown, { file }: Command): string {
  const failure = error as RunFailure;
  const stderr = failure.stderr?.toString().trim();

  if (stderr) {
    return [stderr, endOf(failure)].filter(Boolean).join('\n');
  }

  const message = error instanceof Error ? error.message : String(error);
  const notFound = (error as { code?: string }).code === 'ENOENT' && file === 'pnpm';

  return notFound ? `${message}\n${NO_PNPM}` : message;
}

/** Whether `output`, which is there, holds exactly what `spec` generates now. */
function upToDate(spec: string, output: string, scratch: string): boolean {
  const fresh = join(scratch, 'fresh.generated.ts');

  generate(spec, fresh);

  return readFileSync(output, 'utf8') === readFileSync(fresh, 'utf8');
}

/**
 * What is wrong with a module's committed types (missing, or behind its spec), or null when they
 * are up to date. A missing file is said to be missing, not to differ, before anything is run.
 */
function verdictOn({ spec, output }: ModuleFiles, scratch: string): string | null {
  if (!existsSync(output)) {
    return `missing: never generated from ${relative(ROOT, spec)}, or not committed`;
  }

  return upToDate(spec, output, scratch) ? null : `differs from ${relative(ROOT, spec)}`;
}

const args = process.argv.slice(2);
const check = args.includes('--check');
const named = args.filter((arg) => arg !== '--check');
const unknown = named.filter((name) => !Object.hasOwn(MODULES, name));

if (unknown.length > 0) {
  fail(
    `No API module ${unknown.join(', ')} (there is ${Object.keys(MODULES).join(', ')}).\n${USAGE}`,
  );
}
if (!existsSync(SPECS)) {
  fail(
    `No API specs at ${SPECS}: check videogame-api out beside this repo, or set VIDEOGAME_API_SPECS to its openapi/ folder.`,
  );
}

const modules = (named.length > 0 ? named : Object.keys(MODULES)).map(filesOf);

for (const { spec } of modules) {
  if (!existsSync(spec)) {
    fail(`No spec ${spec}: is the API checkout up to date (\`cargo openapi --write\` there)?`);
  }
}

/** Fails the run when any module's committed types differ from what its spec generates now. */
function checkAll(modules: readonly ModuleFiles[]): void {
  const scratch = mkdtempSync(join(tmpdir(), 'api-types-'));

  try {
    for (const files of modules) {
      const wrong = verdictOn(files, scratch);

      console.log(`${relative(ROOT, files.output)}: ${wrong ?? 'up to date'}`);
      if (wrong !== null) {
        process.exitCode = 1;
      }
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  if (process.exitCode === 1) {
    console.error(
      'The API types are behind its specs: run `pnpm api:types` and commit the result.',
    );
  }
}

/** Writes every module's types from its spec. */
function writeAll(modules: readonly ModuleFiles[]): void {
  for (const { spec, output } of modules) {
    generate(spec, output);
    console.log(`${relative(ROOT, output)}: written from ${relative(ROOT, spec)}`);
  }
}

try {
  if (check) {
    checkAll(modules);
  } else {
    writeAll(modules);
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
