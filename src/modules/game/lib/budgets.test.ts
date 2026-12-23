import { describe, expect, it } from 'vitest';
import { type AssetFacts, type Budgets, MB, overBudget } from '@/modules/game/lib/budgets';

/** Budgets of the test's own, so changing the shipped ones changes nothing here. */
const LIMITS: Budgets = {
  content: 10 * MB,
  bytes: { player: 4 * MB, enemy: 3 * MB, prop: 0.5 * MB, weapon: 0.5 * MB },
  triangles: { player: 20_000, enemy: 10_000, prop: 4000, weapon: 4000 },
  textureSide: { player: 2048, enemy: 1024, prop: 1024, weapon: 1024 },
  portrait: 30_000,
};

function asset(facts: Partial<AssetFacts> & Pick<AssetFacts, 'path' | 'kind'>): AssetFacts {
  return { bytes: 0, triangles: 0, textureSide: 0, ...facts };
}

const enemy = asset({
  path: 'characters/enemy-type-1/model.glb',
  kind: 'enemy',
  bytes: 2 * MB,
  triangles: 8_000,
  textureSide: 1024,
});

describe('overBudget', () => {
  it('finds nothing wrong with files inside every budget', () => {
    const sound = asset({ path: 'sounds/jump.wav', kind: 'sound', bytes: MB });

    expect(overBudget([enemy, sound], LIMITS)).toEqual([]);
  });

  it('names a model too heavy, with too many triangles or too large a texture, and by how much', () => {
    expect(overBudget([{ ...enemy, bytes: 3.5 * MB }], LIMITS)).toEqual([
      'characters/enemy-type-1/model.glb: 3.50 MB, over the 3.00 MB for an enemy',
    ]);
    expect(overBudget([{ ...enemy, triangles: 10_001 }], LIMITS)).toEqual([
      'characters/enemy-type-1/model.glb: 10001 triangles, over the 10000 for an enemy',
    ]);
    expect(overBudget([{ ...enemy, textureSide: 2048 }], LIMITS)).toEqual([
      'characters/enemy-type-1/model.glb: a 2048 px texture, over the 1024 px for an enemy',
    ]);
  });

  it('holds a prop to a prop’s budgets', () => {
    const wall = asset({ path: 'props/wall.glb', kind: 'prop', bytes: 0.6 * MB, triangles: 4000 });

    expect(overBudget([wall], LIMITS)).toEqual([
      'props/wall.glb: 0.60 MB, over the 0.50 MB for a prop',
    ]);
  });

  it("holds the player to the player's budget, not an enemy's", () => {
    const player = asset({
      path: 'characters/player/model.glb',
      kind: 'player',
      bytes: 3.5 * MB,
      triangles: 15_000,
      textureSide: 2048,
    });

    expect(overBudget([player], LIMITS)).toEqual([]);
    expect(overBudget([{ ...player, kind: 'enemy' }], LIMITS)).toHaveLength(3);
  });

  it('holds a portrait to a portrait’s budget', () => {
    const portrait = asset({ path: 'portraits/moltar.webp', kind: 'portrait', bytes: 30_000 });

    expect(overBudget([portrait], LIMITS)).toEqual([]);
    expect(overBudget([{ ...portrait, bytes: 31_000 }], LIMITS)).toEqual([
      'portraits/moltar.webp: 31.0 KB, over the 30.0 KB for a portrait',
    ]);
  });

  it('puts no limit on one clip or one sound', () => {
    const clip = asset({
      path: 'characters/player/animations/run.glb',
      kind: 'clip',
      bytes: 5 * MB,
    });

    expect(overBudget([clip], LIMITS)).toEqual([]);
  });

  it('adds every file up, clips and sounds too, against what a new player downloads', () => {
    const sounds = Array.from({ length: 11 }, (_, i) =>
      asset({ path: `sounds/${i}.wav`, kind: 'sound', bytes: MB }),
    );

    expect(overBudget(sounds, LIMITS)).toEqual([
      'assets/: 11.00 MB in all, over the 10.00 MB a new player should download',
    ]);
  });
});
