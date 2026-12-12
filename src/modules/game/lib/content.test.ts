import { describe, expect, it } from 'vitest';
import {
  type Content,
  contentProblems,
  defaultTuning,
  type LevelDefinition,
  levelEnemies,
  levelOf,
  rosterOf,
} from '@/modules/game/lib/content';
import { TEST_BRUTE, TEST_CONTENT, TEST_PROP, TEST_TUNING } from '@/modules/game/lib/fixtures';
import { at, COVER } from '@/modules/game/lib/level';

/** Every file the test content names. */
const LIBRARY = [
  ...Object.values(TEST_CONTENT.sounds.named).map(({ file }) => file),
  'laser-hum.wav',
  'enemy-type-2_voice-1.mp3',
];

/** The test content with its first type of enemy changed. */
function withFirst(changes: Partial<Content['enemies'][number]>): Content {
  const [first, ...rest] = TEST_CONTENT.enemies;
  return { ...TEST_CONTENT, enemies: [{ ...first, ...changes }, ...rest] };
}

/** The test content with its level changed. */
function withLevel(changes: Partial<LevelDefinition>): Content {
  return { ...TEST_CONTENT, levels: [{ ...TEST_CONTENT.levels[0], ...changes }] };
}

describe('defaultTuning', () => {
  it("is each definition's numbers and sounds, by its id", () => {
    const tuning = defaultTuning(TEST_CONTENT);

    expect(Object.keys(tuning.enemies)).toEqual(['enemyType1', 'enemyType2', 'brute']);
    expect(tuning.enemies.brute).toBe(TEST_BRUTE.tuning);
    expect(tuning.enemySounds.enemyType2).toEqual(TEST_TUNING.enemySounds.enemyType2);
    expect(tuning.character).toBe(TEST_CONTENT.player.tuning);
    expect(tuning.drones).toBe(TEST_CONTENT.drones.tuning);
  });
});

describe('rosterOf', () => {
  it('is every type in order, with the tuning the editor gave it and its own hold', () => {
    const tougher = { ...TEST_BRUTE.tuning, maxHealth: 9 };
    const roster = rosterOf(TEST_CONTENT.enemies, { brute: tougher });

    expect(roster.map((kind) => kind.id)).toEqual(['enemyType1', 'enemyType2', 'brute']);
    expect(roster[2]).toEqual({ id: 'brute', tuning: tougher, hold: TEST_BRUTE.hold });
    // A type the tuning has nothing for keeps its own numbers.
    expect(roster[0].tuning).toBe(TEST_CONTENT.enemies[0].tuning);
  });
});

describe('contentProblems', () => {
  it('finds nothing wrong with content that keeps every rule', () => {
    expect(contentProblems(TEST_CONTENT, LIBRARY)).toEqual([]);
  });

  it('names every sound that is not in the library, and lets an empty one be', () => {
    const problems = contentProblems(TEST_CONTENT, LIBRARY.slice(1));

    expect(problems).toEqual([expect.stringContaining('"player-shot.wav"')]);
    expect(
      contentProblems(
        TEST_CONTENT,
        LIBRARY.filter((file) => !file.includes('voice')),
      ),
    ).toEqual([expect.stringMatching(/enemyType2: its behaviour sound 1 .*voice/)]);
  });

  it('wants every enemy slower than the player, or nobody gets away', () => {
    const fast = withFirst({ tuning: { ...TEST_CONTENT.enemies[0].tuning, chaseSpeed: 6 } });

    expect(contentProblems(fast, LIBRARY)).toEqual([expect.stringContaining('chases at 6 m/s')]);
  });

  it('wants every weapon held over a barricade, at the eye and within the shoulders', () => {
    const hold = TEST_CONTENT.enemies[0].hold;
    const low = withFirst({ hold: { ...hold, height: COVER.barricade.height } });
    const wide = withFirst({ hold: { ...hold, side: 0.6 } });

    expect(contentProblems(low, LIBRARY).join()).toMatch(/too low to shoot over/);
    expect(contentProblems(low, LIBRARY).join()).toMatch(/not at its eye/);
    expect(contentProblems(wide, LIBRARY)).toEqual([
      expect.stringContaining('outside its shoulders'),
    ]);
    const crouching = {
      ...TEST_CONTENT,
      player: { ...TEST_CONTENT.player, hold: { ...TEST_CONTENT.player.hold, height: 1 } },
    };
    expect(contentProblems(crouching, LIBRARY)).toEqual([
      expect.stringContaining('The player holds her weapon'),
    ]);
  });

  it('wants a weapon gripped before it is steadied, both short of the muzzle', () => {
    const weapon = TEST_CONTENT.enemies[0].weapon;
    const backwards = withFirst({ weapon: { ...weapon, grip: 0.4, support: 0.2 } });

    expect(contentProblems(backwards, LIBRARY)).toEqual([expect.stringContaining('grip at 0.4 m')]);
  });

  it('wants an enemy firing to be heard over the laser at its loudest', () => {
    const named = { ...TEST_CONTENT.sounds.named };
    named.enemyShot = { ...named.enemyShot, volume: 0.05 };
    const quiet = { ...TEST_CONTENT, sounds: { ...TEST_CONTENT.sounds, named } };

    expect(contentProblems(quiet, LIBRARY)).toEqual([
      expect.stringContaining('the hum would drown it'),
    ]);
  });

  it('wants at least one type of enemy', () => {
    expect(contentProblems({ ...TEST_CONTENT, enemies: [] }, LIBRARY)).toEqual([
      expect.stringContaining('no type of enemy'),
    ]);
  });

  it('wants a level to name only types of enemy and props there are', () => {
    const [level] = TEST_CONTENT.levels;
    const [first, ...rest] = level.blocks;
    const naming = withLevel({
      enemyTypes: ['enemyType1', 'ghost'],
      blocks: [{ ...first, prop: 'statue' }, ...rest],
      decor: [{ prop: 'weeds', min: at(0, 0), max: { x: 1, y: 0.2, z: 1 } }],
    });

    expect(contentProblems(naming, LIBRARY)).toEqual([
      expect.stringMatching(/spawns "ghost"/),
      expect.stringMatching(/block 0 is drawn as "statue"/),
      expect.stringMatching(/decor 0 is "weeds"/),
    ]);
  });

  it('wants decor lower than a barricade, so nothing that looks like cover lets shots through', () => {
    const low = { prop: TEST_PROP.id, min: at(0, 0), max: { x: 1, y: 0.9, z: 1 } };
    const tall = { ...low, max: { ...low.max, y: COVER.barricade.height } };

    expect(contentProblems(withLevel({ decor: [low] }), LIBRARY)).toEqual([]);
    expect(contentProblems(withLevel({ decor: [low, tall] }), LIBRARY)).toEqual([
      expect.stringMatching(/decor 1 is 1 m high, not lower than a barricade/),
    ]);
  });
});

describe('levelEnemies', () => {
  it('is every type for a level that spawns them all, else those it names, in order', () => {
    const level = TEST_CONTENT.levels[0];

    expect(levelEnemies(TEST_CONTENT.enemies, level)).toBe(TEST_CONTENT.enemies);
    expect(
      levelEnemies(TEST_CONTENT.enemies, { enemyTypes: ['brute', 'enemyType1'] }).map(
        ({ id }) => id,
      ),
    ).toEqual(['enemyType1', 'brute']);
  });

  it('is every type for a level whose types are all gone: never a level with nobody in it', () => {
    expect(levelEnemies(TEST_CONTENT.enemies, { enemyTypes: ['ghost'] })).toBe(
      TEST_CONTENT.enemies,
    );
  });
});

describe('levelOf', () => {
  it('is the level by its id, and says which there are when it is not there', () => {
    expect(levelOf(TEST_CONTENT, 'test-level')).toBe(TEST_CONTENT.levels[0]);
    expect(() => levelOf(TEST_CONTENT, 'moon')).toThrow(/No level "moon".*there are test-level/);
  });
});
