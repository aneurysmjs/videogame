// @vitest-environment node
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import engine from '@/modules/game/engine/physicsWorld.ts?raw';
import { CONTENT } from '@/modules/game/infra/content';
import { contentHash, rulesHash, SERVER_ENGINE } from '@/modules/game/lib/online/versions';
import { physicsVersion, playVersions, readLibSources } from './playVersions';

/** The physics engine installed: its package's own version. */
const PHYSICS = (
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'node_modules/@dimforge/rapier3d-compat/package.json'),
      'utf8',
    ),
  ) as { version: string }
).version;

/** Every file of `lib/` but the tests, as the tests read them (`versions.test.ts` does the same). */
const LIB: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(
      ['/src/modules/game/lib/**/*.ts', '!/src/modules/game/lib/**/*.test.ts'],
      { query: '?raw', import: 'default', eager: true },
    ),
  ).map(([path, text]) => [path.replace('/src/modules/game/lib/', ''), text]),
);

describe('the versions a build writes into its bundle', () => {
  it('reads from disk the files, names and text the tests read', () => {
    expect(readLibSources(process.cwd())).toEqual(LIB);
  });

  it('names the physics engine installed', () => {
    expect(physicsVersion(process.cwd())).toBe(PHYSICS);
  });

  it('are the rules and content hashes the game works out', async () => {
    expect(await playVersions(process.cwd())).toEqual({
      rules: rulesHash({ sources: { ...LIB, [SERVER_ENGINE]: engine }, physics: PHYSICS }),
      content: contentHash(CONTENT),
    });
  }, 30_000);
});
