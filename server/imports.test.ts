// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isServerEntry, rulesFiles, SERVER_ENGINE } from '@/modules/game/lib/online/versions';

/**
 * The `rules` hash covers the files of `lib/` the server imports: the server's own files of
 * `lib/online/`, and what they import that runs (`rulesFiles`). That holds only while `server/`
 * reaches `lib/` through those files alone. This test holds it.
 *
 * What `server/` may import, besides Node's built-ins, `ws`, `zod` and its own files:
 *
 * - **the server's files of `lib/online/`** (every one but the site's, `CLIENT_ONLY`), whose code
 *   the `rules` hash covers;
 * - **the content** (`infra/content.ts`), as data: the `content` hash covers it as the game loads
 *   it, so the loader's own imports of `lib/` (the schemas, `defaultTuning`) change nothing the
 *   hash would miss;
 * - **the engine's physics world** (`engine/physicsWorld.ts`), which the hash covers by name;
 * - **types from anywhere**, which leave nothing at runtime.
 *
 * Anything else of `src/` (`lib/physics.ts` straight, `lib/content.ts`'s functions) would be code
 * the server runs that no version covers.
 */

const SERVER = join(process.cwd(), 'server');
const LIB_ONLINE = '@/modules/game/lib/online/';
const CONTENT = '@/modules/game/infra/content';
const PHYSICS = `@/modules/game/${SERVER_ENGINE.slice(0, -'.ts'.length)}`;
const PACKAGES = new Set(['ws', 'zod']);

/** Every import and `export … from` at the start of a line: whether it says `type`, its clause, where from. */
const IMPORT =
  /^(?:import\s+(type\s+)?(?:([^;'"]*?)\s+from\s+)?|export\s+(type\s+)?([*{][^;'"]*?)\s+from\s+)'([^']+)';/gm;

/** Whether a clause brings in types alone. */
function typesOnly(clause: string): boolean {
  const braces = clause.match(/^\{([^}]*)\}$/s);
  if (!braces) {
    return false;
  }
  const names = braces[1]
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);

  return names.length > 0 && names.every((name) => name.startsWith('type '));
}

interface ServerImport {
  file: string;
  from: string;
  /** Whether it leaves something at runtime. */
  runs: boolean;
}

/** The server's own files, not its tests: what the bundles are built from. */
function serverFiles(): string[] {
  return readdirSync(SERVER).filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'));
}

function importsOf(file: string): ServerImport[] {
  const text = readFileSync(join(SERVER, file), 'utf8');

  return [...text.matchAll(IMPORT)].map(
    ([, importType, importClause, exportType, exportClause, from]) => ({
      file,
      from,
      runs: !(importType || exportType) && !typesOnly(importClause ?? exportClause ?? ''),
    }),
  );
}

/** Whether `from` is one the server may run, as the comment above says. */
function allowed({ from, runs }: ServerImport): boolean {
  if (
    !runs ||
    from.startsWith('node:') ||
    PACKAGES.has(from) ||
    from === CONTENT ||
    from === PHYSICS
  ) {
    return true;
  }
  if (from.startsWith('./')) {
    return !from.includes('/', 2);
  }

  return from.startsWith(LIB_ONLINE) && isServerEntry(`online/${from.slice(LIB_ONLINE.length)}.ts`);
}

describe('what server/ imports', () => {
  const imports = serverFiles().flatMap(importsOf);

  it('reads every import of every file', () => {
    expect(serverFiles()).toEqual(expect.arrayContaining(['server.ts', 'main.ts', 'client.ts']));
    expect(imports.filter((each) => each.file === 'server.ts').length).toBeGreaterThan(10);
  });

  it('reaches lib/ only through the server’s files of lib/online/, the physics world, and the content as data', () => {
    expect(imports.filter((each) => !allowed(each))).toEqual([]);
  });

  it('runs nothing of lib/ the rules hash leaves out', () => {
    const lib = Object.fromEntries(
      Object.entries(
        import.meta.glob<string>(
          [
            '/src/modules/game/lib/**/*.ts',
            '/src/modules/game/engine/physicsWorld.ts',
            '!/src/modules/game/lib/**/*.test.ts',
          ],
          { query: '?raw', import: 'default', eager: true },
        ),
      ).map(([path, text]) => [path.replace(/^\/src\/modules\/game\/(lib\/)?/, ''), text]),
    );
    const covered = new Set(rulesFiles(lib));
    const ran = imports
      .filter((each) => each.runs && each.from.startsWith(LIB_ONLINE))
      .map((each) => `online/${each.from.slice(LIB_ONLINE.length)}.ts`);

    expect(ran.length).toBeGreaterThan(0);
    expect(ran.filter((path) => !covered.has(path))).toEqual([]);
  });

  it('would catch a file that reached past them', () => {
    const reaching: ServerImport[] = [
      { file: 'x.ts', from: '@/modules/game/lib/physics', runs: true },
      { file: 'x.ts', from: '@/modules/game/lib/online/interpolation', runs: true },
      { file: 'x.ts', from: '@/modules/game/lib/content', runs: true },
      { file: 'x.ts', from: '../src/modules/game/lib/physics.ts', runs: true },
      { file: 'x.ts', from: 'three', runs: true },
    ];

    expect(reaching.filter(allowed)).toEqual([]);
    expect(allowed({ file: 'x.ts', from: '@/modules/game/lib/content', runs: false })).toBe(true);
  });
});
