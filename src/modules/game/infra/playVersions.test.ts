import { describe, expect, it } from 'vitest';
import { CONTENT } from '@/modules/game/infra/content';
import { PLAY_VERSIONS } from '@/modules/game/infra/playVersions';
import { contentHash, rulesHash } from '@/modules/game/lib/online/versions';

/** Every file of `lib/` but the tests, as `rulesHash` reads them (`versions.test.ts` does the same). */
const LIB: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(
      ['/src/modules/game/lib/**/*.ts', '!/src/modules/game/lib/**/*.test.ts'],
      { query: '?raw', import: 'default', eager: true },
    ),
  ).map(([path, text]) => [path.replace('/src/modules/game/lib/', ''), text]),
);

describe('the versions the site sends', () => {
  it('are the rules and content hashes of the files as they are, written in by the config', () => {
    expect(PLAY_VERSIONS).toEqual({ rules: rulesHash(LIB), content: contentHash(CONTENT) });
  });
});
