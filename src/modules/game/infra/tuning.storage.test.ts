import { afterEach, describe, expect, it } from 'vitest';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import {
  clearTuning,
  loadTuning,
  saveTuning,
  TUNING_STORAGE_KEY,
} from '@/modules/game/infra/tuning.storage';

/** The shipped second type of enemy: the test reads its id rather than repeat it. */
const [, SECOND] = CONTENT.enemies;

afterEach(() => localStorage.clear());

describe('tuning storage', () => {
  it('starts with the defaults', () => {
    expect(loadTuning()).toEqual(DEFAULT_TUNING);
  });

  it('gives back what was saved', () => {
    const tuning = {
      ...DEFAULT_TUNING,
      drones: { ...DEFAULT_TUNING.drones, count: 7 },
      enemies: {
        ...DEFAULT_TUNING.enemies,
        [SECOND.id]: { ...DEFAULT_TUNING.enemies[SECOND.id], respawnDelay: 9 },
      },
    };
    saveTuning(tuning);

    expect(loadTuning()).toEqual(tuning);
  });

  it('reads garbage as the defaults', () => {
    localStorage.setItem(TUNING_STORAGE_KEY, '{nope');

    expect(loadTuning()).toEqual(DEFAULT_TUNING);
  });
});

describe('clearTuning', () => {
  it('throws the draft away: the project’s settings again', () => {
    saveTuning({ ...DEFAULT_TUNING, drones: { ...DEFAULT_TUNING.drones, count: 7 } });
    clearTuning();

    expect(localStorage.getItem(TUNING_STORAGE_KEY)).toBeNull();
    expect(loadTuning()).toEqual(DEFAULT_TUNING);
  });
});
