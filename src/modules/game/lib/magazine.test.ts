import { describe, expect, it } from 'vitest';
import { TEST_MAGAZINE, TEST_RESERVE } from '@/modules/game/lib/fixtures';
import {
  canRefill,
  loadMagazine,
  type Magazine,
  magazineOf,
  magazineSettingsOf,
  reloadShare,
} from '@/modules/game/lib/magazine';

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

describe('spare rounds', () => {
  const reserve = TEST_RESERVE;
  /** A reload of `rounds` with `spare` rounds left, a step from its end. */
  const ending = (rounds: number, spare: number): Magazine => ({
    rounds,
    loading: reserve.reload - STEP,
    spare,
  });

  it('is full with its whole reserve when none is kept, and has none without one', () => {
    expect(magazineOf(null, reserve)).toEqual({
      rounds: reserve.rounds,
      loading: null,
      spare: reserve.reserve,
    });
    expect(magazineOf(null, tuning)).not.toHaveProperty('spare');
  });

  it('fills from its spare rounds as the reload ends: as many as it lacks, or as are left', () => {
    expect(loadMagazine(ending(1, 4), { tuning: reserve, dt: STEP })).toEqual({
      magazine: { rounds: reserve.rounds, loading: null, spare: 2 },
      reloaded: true,
    });
    expect(loadMagazine(ending(0, 2), { tuning: reserve, dt: STEP })).toEqual({
      magazine: { rounds: 2, loading: null, spare: 0 },
      reloaded: true,
    });
  });

  it('can be filled with spare rounds left, or with no reserve to run out of', () => {
    expect(canRefill({ rounds: 0, loading: null, spare: 1 })).toBe(true);
    expect(canRefill({ rounds: 0, loading: null, spare: 0 })).toBe(false);
    expect(canRefill({ rounds: 0, loading: null })).toBe(true);
  });

  it('is not what the editor changes: its settings are the rounds and the reload', () => {
    expect(magazineSettingsOf(reserve)).toEqual({ rounds: reserve.rounds, reload: reserve.reload });
  });
});
