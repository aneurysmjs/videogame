import { describe, expect, it } from 'vitest';
import { TEST_MAGAZINE } from '@/modules/game/lib/fixtures';
import { loadMagazine, type Magazine, magazineOf, reloadShare } from '@/modules/game/lib/magazine';

const tuning = TEST_MAGAZINE;
const full: Magazine = { rounds: tuning.rounds, loading: null };
const STEP = 1 / 60;

describe('magazineOf', () => {
  it('is full when none is kept, however many it holds now', () => {
    expect(magazineOf(null, tuning)).toEqual(full);
    expect(magazineOf(null, { ...tuning, rounds: 8 })).toEqual({ rounds: 8, loading: null });
  });

  it('is the one kept, never holding more than it holds now', () => {
    const kept: Magazine = { rounds: 2, loading: 0.4 };

    expect(magazineOf(kept, tuning)).toBe(kept);
    expect(magazineOf(kept, { ...tuning, rounds: 1 })).toEqual({ rounds: 1, loading: 0.4 });
  });
});

describe('loadMagazine', () => {
  it('leaves one not reloading as it is', () => {
    const half = { rounds: 1, loading: null };

    expect(loadMagazine(half, { tuning, dt: STEP })).toEqual({ magazine: half, reloaded: false });
  });

  it('fills it whole once its reload time is up, a step at a time', () => {
    let magazine: Magazine = { rounds: 1, loading: 0 };
    let steps = 0;
    let reloaded = false;
    while (!reloaded) {
      ({ magazine, reloaded } = loadMagazine(magazine, { tuning, dt: STEP }));
      steps += 1;
    }

    // Counted up in sixtieths, it does not stop a hair short and wait a step more.
    expect(steps).toBe(Math.round(tuning.reload / STEP));
    expect(magazine).toEqual(full);
  });

  it('waits for the reload time it has now, tuned shorter or longer meanwhile', () => {
    const halfway = { rounds: 0, loading: tuning.reload / 2 };

    expect(
      loadMagazine(halfway, { tuning: { ...tuning, reload: tuning.reload / 2 }, dt: STEP }),
    ).toEqual({ magazine: full, reloaded: true });
    expect(
      loadMagazine(halfway, { tuning: { ...tuning, reload: tuning.reload * 2 }, dt: STEP })
        .reloaded,
    ).toBe(false);
  });
});

describe('reloadShare', () => {
  it('is how far a reload has gone, and null with none', () => {
    expect(reloadShare(full, tuning)).toBeNull();
    expect(reloadShare({ rounds: 0, loading: 0 }, tuning)).toBe(0);
    expect(reloadShare({ rounds: 0, loading: tuning.reload / 4 }, tuning)).toBeCloseTo(0.25);
    expect(reloadShare({ rounds: 0, loading: tuning.reload * 2 }, tuning)).toBe(1);
  });
});
