import { describe, expect, it } from 'vitest';
import { ARENA_LEVEL, CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import type { Content } from '@/modules/game/lib/content';
import { contentVersion } from '@/modules/game/lib/contentVersion';
import {
  CLIENT_ONLY,
  contentHash,
  isServerEntry,
  rulesFiles,
  rulesHash,
  SERVER_ENGINE,
  valueImportsOf,
} from '@/modules/game/lib/online/versions';

/**
 * Every file of `lib/` but the tests, by its path under it, and the engine's physics world, with
 * their text: what a build reads from disk to work out the rules hash.
 */
const LIB: Record<string, string> = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>(
      [
        '/src/modules/game/lib/**/*.ts',
        '/src/modules/game/engine/physicsWorld.ts',
        '!/src/modules/game/lib/**/*.test.ts',
      ],
      {
        query: '?raw',
        import: 'default',
        eager: true,
      },
    ),
  ).map(([path, text]) => [path.replace(/^\/src\/modules\/game\/(lib\/)?/, ''), text]),
);

/** `sources` with the file `path`'s text changed by `change`. */
function edited(sources: Record<string, string>, path: string, change: (text: string) => string) {
  return { ...sources, [path]: change(sources[path]) };
}

/** The rules hash of `sources`, with the physics engine at `physics`. */
const hashOf = (sources: Record<string, string>, physics = '0.21.0') =>
  rulesHash({ sources, physics });

describe('contentHash', () => {
  const hash = contentHash(CONTENT);

  it('is 16 hex digits, the same for the same content', () => {
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(contentHash(structuredClone(CONTENT))).toBe(hash);
  });

  it('is worked out as contentVersion works out one level’s', () => {
    for (const id of [GAME_LEVEL, ARENA_LEVEL]) {
      const oneLevel: Content = {
        ...CONTENT,
        levels: CONTENT.levels.filter((level) => level.id === id),
      };

      expect(contentHash(oneLevel), id).toBe(contentVersion(CONTENT, id));
    }
  });

  it('changes when any level changes, not only the one a room is played on', () => {
    for (const level of CONTENT.levels) {
      const moved: Content = {
        ...CONTENT,
        levels: CONTENT.levels.map((each) =>
          each === level ? { ...each, spawn: { ...each.spawn, x: each.spawn.x + 1 } } : each,
        ),
      };

      expect(contentHash(moved), level.id).not.toBe(hash);
    }
  });

  it('changes when a definition the rules read changes, and not for a name or a note', () => {
    const quicker: Content = {
      ...CONTENT,
      characters: CONTENT.characters.map((character) => ({
        ...character,
        tuning: { ...character.tuning, speed: character.tuning.speed + 0.1 },
      })),
    };
    const renamed: Content = {
      ...CONTENT,
      levels: CONTENT.levels.map((level) => ({
        ...level,
        name: `${level.name}!`,
        notes: 'Another.',
      })),
    };

    expect(contentHash(quicker)).not.toBe(hash);
    expect(contentHash(renamed)).toBe(hash);
  });
});

describe('valueImportsOf', () => {
  it('follows what runs, and leaves what is only types', () => {
    const text = [
      "import { z } from 'zod';",
      "import type { Vec3 } from '@/modules/game/lib/level';",
      "import { type Box, type Colliders } from '@/modules/game/lib/ray';",
      "import { applyControls, type Aim } from '@/modules/game/lib/controls';",
      "import TUNING from '@/modules/game/lib/tuning';",
      "import * as orbit from '@/modules/game/lib/orbit';",
      'import {',
      '  EMPTY_QUEUE,',
      '  type InputQueue,',
      "} from '@/modules/game/lib/online/inputQueue';",
      "import './sideEffect';",
      "export { STEP } from '@/modules/game/lib/clock';",
      "export type { Level } from '@/modules/game/lib/content';",
      "export * from '@/modules/game/lib/hash';",
      "const later = () => import('@/modules/game/lib/weapon');",
    ].join('\n');

    expect(valueImportsOf('online/room.ts', text)).toEqual([
      'controls.ts',
      'tuning.ts',
      'orbit.ts',
      'online/inputQueue.ts',
      'online/sideEffect.ts',
      'clock.ts',
      'hash.ts',
      'weapon.ts',
    ]);
  });

  it('takes no example in a comment, nor a string, for an import', () => {
    const text = [
      '/**',
      " * import { stepGame } from '@/modules/game/lib/game';",
      ' */',
      "// import { enemies } from '@/modules/game/lib/enemies';",
      "export const LIB = '@/modules/game/lib/';",
      "const where = './elsewhere';",
    ].join('\n');

    expect(valueImportsOf('online/room.ts', text)).toEqual([]);
  });

  it('stops at an import from outside lib/, which it could not cover', () => {
    expect(() =>
      valueImportsOf('online/room.ts', "import { CONTENT } from '@/modules/game/infra/content';"),
    ).toThrow(/from outside lib/);
    expect(() => valueImportsOf('online/room.ts', "import { x } from '../physics';")).toThrow(
      /from outside lib/,
    );
  });
});

describe('rulesFiles', () => {
  const files = rulesFiles(LIB);

  it('covers the match the server steps, and every file of lib/online but the site’s', () => {
    for (const path of [
      'match.ts',
      'physics.ts',
      'laser.ts',
      'step/parts/weapon.ts',
      'loadout.ts',
      SERVER_ENGINE,
    ]) {
      expect(files, path).toContain(path);
    }
    for (const path of Object.keys(LIB).filter(isServerEntry)) {
      expect(files, path).toContain(path);
    }
    expect(Object.keys(LIB).filter(isServerEntry).length).toBeGreaterThanOrEqual(6);
  });

  it('leaves out what only the site runs, and what the server never imports', () => {
    for (const path of [
      ...CLIENT_ONLY,
      'game.ts',
      'hud.ts',
      'matchFrame.ts',
      'step/hearing.ts',
      'backblastLook.ts',
      'onlineClient/prediction.ts',
    ]) {
      expect(files, path).not.toContain(path);
    }
    expect(files.some((path) => path.endsWith('.test.ts'))).toBe(false);
  });

  it('is closed: every file it covers imports only files it covers', () => {
    for (const path of files) {
      for (const imported of valueImportsOf(path, LIB[path])) {
        expect(files, `${path} imports ${imported}`).toContain(imported);
      }
    }
  });

  it('is sorted, and far from every file there is', () => {
    expect(files).toEqual([...files].sort());
    expect(files.length).toBeLessThan(Object.keys(LIB).length * 0.75);
  });

  it('stops when a file the rules import is not among those given', () => {
    const { ['physics.ts']: physics, ...missing } = LIB;

    expect(physics).toBeDefined();
    expect(() => rulesFiles(missing)).toThrow(/physics\.ts/);
  });
});

describe('rulesHash', () => {
  const hash = hashOf(LIB);

  it('is 16 hex digits, whatever order the files come in', () => {
    const reversed = Object.fromEntries(Object.entries(LIB).reverse());

    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(hashOf(reversed)).toBe(hash);
  });

  it('changes when a file the server runs changes', () => {
    for (const path of ['physics.ts', 'match.ts', 'online/room.ts', SERVER_ENGINE]) {
      expect(hashOf(edited(LIB, path, (text) => `${text}\n// changed`)), path).not.toBe(hash);
    }
    expect(
      hashOf(edited(LIB, 'physics.ts', (text) => text.replace('jumpSpeed: 8.5', 'jumpSpeed: 9'))),
    ).not.toBe(hash);
  });

  it('changes with the version of the physics engine', () => {
    expect(hashOf(LIB, '0.22.0')).not.toBe(hash);
  });

  it('stays when a file the server never runs changes', () => {
    for (const path of ['hud.ts', 'game.ts', 'online/interpolation.ts']) {
      expect(hashOf(edited(LIB, path, (text) => `${text}\n// changed`)), path).toBe(hash);
    }
  });

  it('covers a file once one of the server’s files starts to import it', () => {
    const importing = edited(
      LIB,
      'online/room.ts',
      (text) => `import { stepGame } from '@/modules/game/lib/game';\n${text}`,
    );

    expect(rulesFiles(importing)).toContain('game.ts');
    expect(hashOf(edited(importing, 'game.ts', (text) => `${text}\n// changed`))).not.toBe(
      hashOf(importing),
    );
  });
});
