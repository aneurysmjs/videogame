import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ASSETS_DIR } from '@/modules/game/infra/assetFacts';
import { CONTENT } from '@/modules/game/infra/content';
import { PORTRAITS, portraitsByName } from '@/modules/game/infra/portraits';

/** The two characters shipped, in their order: Alice, then Moltar. */
const [ALICE, MOLTAR] = CONTENT.characters;

describe('portraitsByName', () => {
  it('names each portrait by the id its file is named for', () => {
    expect(
      portraitsByName({
        '../assets/portraits/player.webp': '/player-1.webp',
        '../assets/portraits/moltar.webp': '/moltar-2.webp',
      }),
    ).toEqual({ player: '/player-1.webp', moltar: '/moltar-2.webp' });
    expect(portraitsByName({})).toEqual({});
  });
});

describe('the portraits shipped', () => {
  it('are Alice’s and Moltar’s', () => {
    expect(Object.keys(PORTRAITS)).toEqual(expect.arrayContaining([ALICE.id, MOLTAR.id]));
  });

  it('each name a shipped character, and nothing else is in their folder', () => {
    // Read from disk, so a file the glob would not find (another kind, another name) fails too.
    const files = readdirSync(join(ASSETS_DIR, 'portraits'));
    const ids = CONTENT.characters.map(({ id }) => `${id}.webp`);

    expect(files.filter((file) => !ids.includes(file))).toEqual([]);
    expect(Object.keys(PORTRAITS).sort()).toEqual(files.map((file) => file.slice(0, -5)).sort());
  });
});
