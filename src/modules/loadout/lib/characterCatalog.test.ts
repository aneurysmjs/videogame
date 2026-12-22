import { describe, expect, it } from 'vitest';
import { getI18n } from '@/lib/i18n';
import { TEST_CONTENT, TEST_TUNING } from '@/modules/game/lib/fixtures';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  CHARACTER_STATS,
  characterCatalog,
  characterStats,
} from '@/modules/loadout/lib/characterCatalog';
import { TEST_HIM, TEST_TWO_CHARACTERS } from '@/modules/loadout/lib/testCharacters';

const [HER] = TEST_CONTENT.characters;

describe('a character’s numbers', () => {
  it('are her health, her run and her walk, from her tuning', () => {
    expect(characterStats(TEST_TUNING.characters[HER.id])).toEqual({
      health: TEST_TUNING.characters[HER.id].health,
      runSpeed: TEST_TUNING.characters[HER.id].speed,
      walkSpeed: TEST_TUNING.characters[HER.id].walkSpeed,
    });
  });

  it('are shown by three rows, each once, each named in every language a player reads', () => {
    expect(CHARACTER_STATS.map(({ key }) => key)).toEqual(['health', 'runSpeed', 'walkSpeed']);
    expect(CHARACTER_STATS.map(({ unit, digits }) => [unit, digits])).toEqual([
      [null, 0],
      ['loadout.unit.m_per_s', 1],
      ['loadout.unit.m_per_s', 1],
    ]);
    for (const { label } of CHARACTER_STATS) {
      for (const locale of ['en', 'es', 'ru'] as const) {
        expect(getI18n(locale).exists(label)).toBe(true);
      }
    }
  });
});

describe('the characters as a catalog', () => {
  it('are every character, in the content’s order, each by its id and label', () => {
    const items = characterCatalog({ content: TEST_TWO_CHARACTERS, tuning: TEST_TUNING });

    expect(items.map(({ id, label }) => [id, label])).toEqual([
      [HER.id, HER.label],
      [TEST_HIM.id, TEST_HIM.label],
    ]);
  });

  it('give each his numbers as tuned, his file’s where the tuning has none for him', () => {
    const [her, him] = characterCatalog({ content: TEST_TWO_CHARACTERS, tuning: TEST_TUNING });

    expect(her.stats).toEqual(characterStats(TEST_TUNING.characters[HER.id]));
    expect(TEST_TUNING.characters[TEST_HIM.id]).toBeUndefined();
    expect(him.stats).toEqual({ health: 125, runSpeed: 5.4, walkSpeed: 2.7 });
  });

  it('give a character retuned (an admin’s draft) his new numbers, the others theirs', () => {
    const retuned: Pick<Tuning, 'characters'> = {
      characters: {
        ...TEST_TUNING.characters,
        [TEST_HIM.id]: { ...TEST_HIM.tuning, health: 150, speed: 4.8, walkSpeed: 2.4 },
      },
    };
    const [her, him] = characterCatalog({ content: TEST_TWO_CHARACTERS, tuning: retuned });

    expect(him.stats).toEqual({ health: 150, runSpeed: 4.8, walkSpeed: 2.4 });
    expect(her.stats).toEqual(characterStats(TEST_TUNING.characters[HER.id]));
  });

  it('is her alone where she is the only one', () => {
    expect(
      characterCatalog({ content: TEST_CONTENT, tuning: TEST_TUNING }).map(({ id }) => id),
    ).toEqual([HER.id]);
  });
});
