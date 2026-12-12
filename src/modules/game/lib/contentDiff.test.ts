import { describe, expect, it } from 'vitest';
import { defaultTuning } from '@/modules/game/lib/content';
import { contentChanges, tunedContent } from '@/modules/game/lib/contentDiff';
import { TEST_CONTENT, TEST_LEVEL_DEFINITION } from '@/modules/game/lib/fixtures';
import type { Tuning } from '@/modules/game/lib/tuning';

const TUNING = defaultTuning(TEST_CONTENT);
const [FIRST, SECOND, THIRD] = TEST_CONTENT.enemies;

describe('tunedContent', () => {
  it('gives the content back as it is with its own defaults', () => {
    expect(tunedContent(TEST_CONTENT, TUNING)).toEqual(TEST_CONTENT);
  });

  it('puts each group of settings in its own definition, an enemy’s sounds included', () => {
    const tuning: Tuning = {
      ...TUNING,
      character: { ...TUNING.character, speed: 9 },
      enemySounds: {
        ...TUNING.enemySounds,
        [SECOND.id]: { ...TUNING.enemySounds[SECOND.id], behaviours: [] },
      },
    };
    const tuned = tunedContent(TEST_CONTENT, tuning);

    expect(tuned.player.tuning.speed).toBe(9);
    expect(tuned.enemies[1].sounds.behaviours).toEqual([]);
    expect(tuned.enemies[0]).toEqual(FIRST);
  });
});

describe('contentChanges', () => {
  it('finds nothing to change while the settings are the project’s', () => {
    expect(contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, TUNING))).toEqual([]);
  });

  it('gives the one definition a setting changed, as it now is', () => {
    const tuning: Tuning = {
      ...TUNING,
      enemies: { ...TUNING.enemies, [THIRD.id]: { ...TUNING.enemies[THIRD.id], boltSpeed: 12 } },
    };
    const changes = contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, tuning));

    expect(changes).toEqual([
      { kind: 'enemies', id: THIRD.id, definition: { ...THIRD, tuning: tuning.enemies[THIRD.id] } },
    ]);
  });

  it('gives the player, the drones and the enemies, in the editor’s order', () => {
    const tuning: Tuning = {
      ...TUNING,
      character: { ...TUNING.character, speed: 9 },
      drones: { ...TUNING.drones, count: 1 },
      enemies: { ...TUNING.enemies, [FIRST.id]: { ...TUNING.enemies[FIRST.id], share: 0 } },
    };

    expect(
      contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, tuning)).map(({ kind }) => kind),
    ).toEqual(['player', 'drones', 'enemies']);
  });

  it('takes a slider’s arithmetic noise for no change', () => {
    const tuning: Tuning = {
      ...TUNING,
      character: { ...TUNING.character, speed: TUNING.character.speed + 1e-15 },
    };

    expect(contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, tuning))).toEqual([]);
  });

  it('gives a level moved or drawn anew, after the rest: a new level is a new file', () => {
    const moved = { ...TEST_LEVEL_DEFINITION, spawn: { x: 1, y: 0, z: 6 } };
    const drawn = { ...TEST_LEVEL_DEFINITION, id: 'drawn', name: 'Drawn' };
    const after = {
      ...tunedContent(TEST_CONTENT, { ...TUNING, character: { ...TUNING.character, speed: 9 } }),
      levels: [moved, drawn],
    };

    expect(contentChanges(TEST_CONTENT, after)).toEqual([
      { kind: 'player', definition: after.player },
      { kind: 'levels', id: TEST_LEVEL_DEFINITION.id, definition: moved },
      { kind: 'levels', id: 'drawn', definition: drawn },
    ]);
  });
});
