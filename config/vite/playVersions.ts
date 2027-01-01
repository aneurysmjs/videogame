import { readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { runnerImport } from 'vite';
import type * as ContentModule from '../../src/modules/game/infra/content.ts';
import type { Versions } from '../../src/modules/game/lib/online/protocol.ts';
import type * as VersionsModule from '../../src/modules/game/lib/online/versions.ts';

/**
 * The two versions an online match's `hello` carries besides the protocol's (`rules` and
 * `content`), worked out at build time and written into a bundle. The game server's Vite config
 * (`server/vite.config.mts`) does it now; the site's does it in Phase 4 of the multiplayer plan,
 * with this same function, so the two builds of one commit agree.
 *
 * - **`rules`** is `rulesHash` over every file of `lib/` but the tests, as they are on disk, and the
 *   engine's physics world: the walk through their imports picks the ones the server runs. The
 *   physics engine's version is the lockfile's.
 * - **`content`** is `contentHash` over the shipped content, as the game loads it.
 *
 * Both functions import through `@/`, which no Vite 8 config loader resolves. So they are loaded
 * with Vite's `runnerImport`, given the alias, as Phase 2 found works.
 */

/** Where the game and its `lib/` are, under the project's root. */
const GAME = join('src', 'modules', 'game');
const LIB = join(GAME, 'lib');

/**
 * Every file of `lib/` but the tests, by its path under it (`online/room.ts`), with its text: what
 * `rulesHash` reads. The same files, keys and text that `import.meta.glob` gives the tests.
 */
export function readLibSources(root: string): Record<string, string> {
  const lib = join(root, LIB);
  const paths = readdirSync(lib, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.ts') && !path.endsWith('.test.ts'))
    .sort();

  return Object.fromEntries(
    paths.map((path) => [path.split(sep).join('/'), readFileSync(join(lib, path), 'utf8')]),
  );
}

/** The physics engine's package, as the lockfile's first list (the project's own) has it. */
const PHYSICS = /^ {6}'@dimforge\/rapier3d-compat':\n {8}specifier: .+\n {8}version: (\S+)$/m;

/** The version of the physics engine the project at `root` is locked to. */
export function physicsVersion(root: string): string {
  const version = PHYSICS.exec(readFileSync(join(root, 'pnpm-lock.yaml'), 'utf8'))?.[1];
  if (!version) {
    throw new Error('pnpm-lock.yaml names no version of the physics engine: no rules version.');
  }

  return version;
}

/** The `rules` and `content` versions of the project at `root`, as its files are now. */
export async function playVersions(root: string): Promise<Versions> {
  const config = {
    configFile: false as const,
    root,
    logLevel: 'silent' as const,
    resolve: { alias: { '@': join(root, 'src') } },
  };
  const [versions, content] = await Promise.all([
    runnerImport<typeof VersionsModule>(join(root, LIB, 'online', 'versions.ts'), config),
    runnerImport<typeof ContentModule>(
      join(root, 'src', 'modules', 'game', 'infra', 'content.ts'),
      config,
    ),
  ]);

  return {
    rules: versions.module.rulesHash({
      sources: {
        ...readLibSources(root),
        [versions.module.SERVER_ENGINE]: readFileSync(
          join(root, GAME, versions.module.SERVER_ENGINE),
          'utf8',
        ),
      },
      physics: physicsVersion(root),
    }),
    content: versions.module.contentHash(content.module.CONTENT),
  };
}
