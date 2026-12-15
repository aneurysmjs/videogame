import { describe, expect, it } from 'vitest';
import { TEST_MAGAZINE } from '@/modules/game/lib/fixtures';
import {
  callOffReloads,
  canFire,
  FULL_MAGAZINES,
  handleMagazine,
  loadMagazine,
  type Magazine,
  magazineOf,
  putAway,
  reloadShare,
} from '@/modules/game/lib/magazine';

const tuning = TEST_MAGAZINE;
const full: Magazine = { rounds: tuning.rounds, loading: null };
const STEP = 1 / 60;

/** What was done in a step: nothing, unless said. */
interface Done {
  fired?: boolean;
  reload?: boolean;
  pressed?: boolean;
}

/** What `handleMagazine` makes of `magazine` after what was `done`. */
const handle = (magazine: Magazine, { fired = false, reload = false, pressed = false }: Done) =>
  handleMagazine(magazine, { tuning, fired, reload, pressed });

describe('magazineOf', () => {
  it('is full for a weapon not kept', () => {
    expect(magazineOf(FULL_MAGAZINES, 'grenade-launcher', tuning)).toEqual(full);
  });

  it('is the one kept, never holding more than it holds now', () => {
    const kept = { 'grenade-launcher': { rounds: 2, loading: 0.4 } };

    expect(magazineOf(kept, 'grenade-launcher', tuning)).toBe(kept['grenade-launcher']);
    expect(magazineOf(kept, 'grenade-launcher', { ...tuning, rounds: 1 })).toEqual({
      rounds: 1,
      loading: 0.4,
    });
  });
});

describe('canFire', () => {
  it('fires with a round in it, not empty, nor reloading', () => {
    expect(canFire(full)).toBe(true);
    expect(canFire({ rounds: 0, loading: null })).toBe(false);
    expect(canFire({ rounds: 2, loading: 0 })).toBe(false);
  });
});

describe('handleMagazine', () => {
  it('spends a round on a shot', () => {
    expect(handle(full, { fired: true })).toEqual({
      magazine: { rounds: tuning.rounds - 1, loading: null },
      started: false,
      dry: false,
    });
  });

  it('reloads by itself as the last round goes', () => {
    expect(handle({ rounds: 1, loading: null }, { fired: true })).toEqual({
      magazine: { rounds: 0, loading: 0 },
      started: true,
      dry: false,
    });
  });

  it('reloads by itself when it is empty and not reloading (taken up empty)', () => {
    expect(handle({ rounds: 0, loading: null }, {}).started).toBe(true);
  });

  it('reloads on the key while it is not full, and not when it is', () => {
    expect(handle({ rounds: 1, loading: null }, { reload: true })).toEqual({
      magazine: { rounds: 1, loading: 0 },
      started: true,
      dry: false,
    });
    expect(handle(full, { reload: true })).toEqual({ magazine: full, started: false, dry: false });
  });

  it('starts nothing again while it reloads', () => {
    const loading = { rounds: 0, loading: 0.5 };

    expect(handle(loading, { reload: true })).toEqual({
      magazine: loading,
      started: false,
      dry: false,
    });
  });

  it('clicks on a press with it empty, reloading or not, never on a hold', () => {
    expect(handle({ rounds: 0, loading: 0.5 }, { pressed: true }).dry).toBe(true);
    expect(handle({ rounds: 0, loading: null }, { pressed: true }).dry).toBe(true);
    expect(handle({ rounds: 0, loading: 0.5 }, {}).dry).toBe(false);
    // Reloading with rounds left, a press does nothing.
    expect(handle({ rounds: 1, loading: 0.5 }, { pressed: true }).dry).toBe(false);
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

describe('putAway', () => {
  it('calls the reload off, its rounds as they were, and leaves the others', () => {
    const kept = {
      'grenade-launcher': { rounds: 1, loading: 0.7 },
      other: { rounds: 0, loading: 0.2 },
    };

    expect(putAway(kept, 'grenade-launcher')).toEqual({
      'grenade-launcher': { rounds: 1, loading: null },
      other: { rounds: 0, loading: 0.2 },
    });
  });

  it('changes nothing for one not reloading, or not kept', () => {
    const kept = { 'grenade-launcher': { rounds: 1, loading: null } };

    expect(putAway(kept, 'grenade-launcher')).toBe(kept);
    expect(putAway(kept, 'rifle')).toBe(kept);
  });
});

describe('callOffReloads', () => {
  it('calls every reload off, the rounds as they were', () => {
    expect(
      callOffReloads({ a: { rounds: 0, loading: 0.7 }, b: { rounds: 2, loading: null } }),
    ).toEqual({ a: { rounds: 0, loading: null }, b: { rounds: 2, loading: null } });
  });
});
