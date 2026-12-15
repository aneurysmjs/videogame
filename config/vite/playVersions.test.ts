// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { CONTENT } from '@/modules/game/infra/content';
import { contentHash, rulesHash } from '@/modules/game/lib/online/versions';
import { playVersions, readLibSources } from './playVersions';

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

  it('are the rules and content hashes the game works out', async () => {
    expect(await playVersions(process.cwd())).toEqual({
      rules: rulesHash(LIB),
      content: contentHash(CONTENT),
    });
  }, 30_000);
});
