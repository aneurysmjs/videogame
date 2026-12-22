import { describe, expect, it } from 'vitest';
import { defaultTuning, levelOf } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_HER_FOUR,
  TEST_LEVEL_DEFINITION,
  TEST_RIFLE,
} from '@/modules/game/lib/fixtures';
import { arenaContent, arenaCount, arenaLoadout, arenaTuning } from '@/modules/studio/lib/arena';

/** The test content with the runner never spawning. */
const NO_RUNNERS = {
  ...TEST_CONTENT,
  enemies: TEST_CONTENT.enemies.map((definition) =>
    definition.id === 'enemyType2'
      ? { ...definition, tuning: { ...definition.tuning, share: 0 } }
      : definition,
  ),
};

/** The test level, with every enemy on its first patrol. */
const LEVEL = TEST_LEVEL_DEFINITION.id;

describe('arenaContent', () => {
  it('keeps one type of enemy, and every enemy spawns as it', () => {
    const content = arenaContent(NO_RUNNERS, { type: 'enemyType2', level: LEVEL, count: 2 });

    expect(content?.enemies.map(({ id }) => id)).toEqual(['enemyType2']);
    expect(content?.enemies[0].tuning.share).toBe(1);
    expect(content?.characters).toBe(TEST_CONTENT.characters);
    expect(content?.sounds).toBe(TEST_CONTENT.sounds);
  });

  it('keeps a share above one as it is', () => {
    const brute = TEST_CONTENT.enemies.find(({ id }) => id === 'brute');
    const content = arenaContent(TEST_CONTENT, { type: 'brute', level: LEVEL, count: 1 });

    expect(content?.enemies).toEqual([
      { ...brute, tuning: { ...brute?.tuning, share: Math.max(1, brute?.tuning.share ?? 0) } },
    ]);
  });

  it('plays the level with as many of its patrols as asked, spawning the type it has', () => {
    const narrow = {
      ...TEST_CONTENT,
      levels: [{ ...TEST_LEVEL_DEFINITION, enemyTypes: ['enemyType1'] }],
    };
    const content = arenaContent(narrow, { type: 'brute', level: LEVEL, count: 1 });
    const level = content && levelOf(content, LEVEL);

    expect(level?.enemies).toEqual(TEST_LEVEL_DEFINITION.enemies.slice(0, 1));
    expect(level?.enemyTypes).toBe('all');
    expect(level?.blocks).toBe(TEST_LEVEL_DEFINITION.blocks);
  });

  it('has nothing for a type or a level the content does not have', () => {
    expect(arenaContent(TEST_CONTENT, { type: 'ghost', level: LEVEL, count: 1 })).toBeNull();
    expect(arenaContent(TEST_CONTENT, { type: 'brute', level: 'moon', count: 1 })).toBeNull();
  });
});

describe('arenaCount', () => {
  it('is one to as many patrols as the level has, and none for a level with none', () => {
    expect(arenaCount(3, TEST_LEVEL_DEFINITION)).toBe(2);
    expect(arenaCount(0, TEST_LEVEL_DEFINITION)).toBe(1);
    expect(arenaCount(1.4, TEST_LEVEL_DEFINITION)).toBe(1);
    expect(arenaCount(Number.NaN, TEST_LEVEL_DEFINITION)).toBe(1);
    expect(arenaCount(3, { enemies: [] })).toBe(0);
  });
});

describe('arenaLoadout', () => {
  const [player] = TEST_CONTENT.characters;

  it('is the character’s whole arsenal on her keys in its order, over her cap of two', () => {
    expect(player.loadout.weapons).toHaveLength(2);
    expect(arenaLoadout(TEST_CONTENT, player.id)).toEqual(TEST_HER_FOUR);
  });

  it('is the picked character’s own, of two', () => {
    const arsenal = [...player.arsenal].reverse();
    const him = { ...player, id: 'him', label: 'Him', order: player.order + 1, arsenal };
    const two = { characters: [player, him] };

    expect(arenaLoadout(two, 'him')).toEqual({ character: 'him', weapons: arsenal });
    expect(arenaLoadout(two, player.id)).toEqual(TEST_HER_FOUR);
    expect(() => arenaLoadout(two, 'ghost')).toThrow('No character "ghost"');
  });

  it('is as many as she has keys, of an arsenal of more', () => {
    const five = { characters: [{ ...player, arsenal: [...player.arsenal, TEST_RIFLE.id] }] };

    expect(arenaLoadout(five, player.id).weapons).toEqual(TEST_HER_FOUR.weapons);
  });
});

describe('arenaTuning', () => {
  const content = arenaContent(TEST_CONTENT, { type: 'enemyType1', level: LEVEL, count: 2 });

  it('is the content’s own, with the drones flying or none', () => {
    if (!content) {
      throw new Error('No soldier');
    }

    expect(arenaTuning(content, true)).toEqual(defaultTuning(content));
    expect(arenaTuning(content, false).drones).toEqual({
      ...defaultTuning(content).drones,
      count: 0,
    });
    expect(Object.keys(arenaTuning(content, false).enemies)).toEqual(['enemyType1']);
  });
});
