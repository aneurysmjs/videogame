import { describe, expect, it } from 'vitest';
import { ARENA_LEVEL, CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import type { Content } from '@/modules/game/lib/content';
import { canonicalJson, contentVersion } from '@/modules/game/lib/contentVersion';

/** `content` with its first type of enemy changed by `change`. */
function withFirstEnemy(
  content: Content,
  change: (enemy: Content['enemies'][number]) => Content['enemies'][number],
): Content {
  const [first, ...rest] = content.enemies;

  return { ...content, enemies: [change(first), ...rest] };
}

/** `content` with the level `id` changed by `change`. */
function withLevel(content: Content, { id, change }: WithLevelParams): Content {
  return {
    ...content,
    levels: content.levels.map((level) => (level.id === id ? change(level) : level)),
  };
}

interface WithLevelParams {
  id: string;
  change: (level: Content['levels'][number]) => Content['levels'][number];
}

describe('contentVersion', () => {
  const version = contentVersion(CONTENT, GAME_LEVEL);

  it('is one the API takes as a content version', () => {
    expect(version).toMatch(/^[a-z0-9][a-z0-9.-]{0,63}$/);
    expect(version).toHaveLength(16);
  });

  it('is the same for the same content, and another for each level', () => {
    expect(contentVersion(structuredClone(CONTENT), GAME_LEVEL)).toBe(version);
    expect(contentVersion(CONTENT, ARENA_LEVEL)).not.toBe(version);
  });

  it('changes when something the rules read changes', () => {
    const quicker = withFirstEnemy(CONTENT, (enemy) => ({
      ...enemy,
      tuning: { ...enemy.tuning, chaseSpeed: enemy.tuning.chaseSpeed + 0.1 },
    }));
    const moved = withLevel(CONTENT, {
      id: GAME_LEVEL,
      change: (level) => ({ ...level, spawn: { ...level.spawn, x: level.spawn.x + 1 } }),
    });

    expect(contentVersion(quicker, GAME_LEVEL)).not.toBe(version);
    expect(contentVersion(moved, GAME_LEVEL)).not.toBe(version);
  });

  it('stays when only a name, a note or decor changes, or another level', () => {
    const renamed = withFirstEnemy(CONTENT, (enemy) => ({
      ...enemy,
      label: `${enemy.label}!`,
      notes: 'Another note.',
    }));
    const redecorated = withLevel(CONTENT, {
      id: GAME_LEVEL,
      change: (level) => ({
        ...level,
        name: 'Another name',
        decor: [{ prop: 'wall', min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 0.5, z: 1 } }],
      }),
    });
    const elsewhere = withLevel(CONTENT, {
      id: ARENA_LEVEL,
      change: (level) => ({ ...level, halfExtent: level.halfExtent + 1 }),
    });

    expect(contentVersion(renamed, GAME_LEVEL)).toBe(version);
    expect(contentVersion(redecorated, GAME_LEVEL)).toBe(version);
    expect(contentVersion(elsewhere, GAME_LEVEL)).toBe(version);
  });
});

describe('canonicalJson', () => {
  it('sorts keys at every depth, so a file’s key order never changes it', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: 3 }] })).toBe('{"a":[{"c":3,"d":2}],"b":1}');
    expect(canonicalJson({ a: [{ c: 3, d: 2 }], b: 1 })).toBe('{"a":[{"c":3,"d":2}],"b":1}');
  });

  it('leaves out names, notes and decor, and what is undefined', () => {
    expect(
      canonicalJson({
        id: 'yard',
        name: 'Yard',
        notes: 'n',
        decor: [],
        label: 'L',
        gone: undefined,
      }),
    ).toBe('{"id":"yard"}');
  });
});
