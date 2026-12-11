import { describe, expect, it } from 'vitest';
import { defaultTuning } from '@/modules/game/lib/content';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import { arenaContent, arenaTuning } from '@/modules/workbench/lib/arena';

/** The test content with the runner never spawning. */
const NO_RUNNERS = {
  ...TEST_CONTENT,
  enemies: TEST_CONTENT.enemies.map((definition) =>
    definition.id === 'enemyType2'
      ? { ...definition, tuning: { ...definition.tuning, share: 0 } }
      : definition,
  ),
};

describe('arenaContent', () => {
  it('keeps one type of enemy, and every enemy spawns as it', () => {
    const content = arenaContent(NO_RUNNERS, 'enemyType2');

    expect(content?.enemies.map(({ id }) => id)).toEqual(['enemyType2']);
    expect(content?.enemies[0].tuning.share).toBe(1);
    expect(content?.player).toBe(TEST_CONTENT.player);
    expect(content?.sounds).toBe(TEST_CONTENT.sounds);
  });

  it('keeps a share above one as it is', () => {
    const brute = TEST_CONTENT.enemies.find(({ id }) => id === 'brute');
    const content = arenaContent(TEST_CONTENT, 'brute');

    expect(content?.enemies).toEqual([
      { ...brute, tuning: { ...brute?.tuning, share: Math.max(1, brute?.tuning.share ?? 0) } },
    ]);
  });

  it('has nothing for a type the content does not have', () => {
    expect(arenaContent(TEST_CONTENT, 'ghost')).toBeNull();
  });
});

describe('arenaTuning', () => {
  const content = arenaContent(TEST_CONTENT, 'enemyType1');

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
