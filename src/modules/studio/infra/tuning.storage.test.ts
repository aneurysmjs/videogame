import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import {
  clearTuning,
  keepSettled,
  loadDraft,
  loadDraftMark,
  loadTuning,
  saveDraftMark,
  saveTuning,
  TUNING_MARK_STORAGE_KEY,
  TUNING_STORAGE_KEY,
} from '@/modules/studio/infra/tuning.storage';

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
      squad: { ...DEFAULT_TUNING.squad, volleyGap: 1.25 },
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
    saveTuning({ ...DEFAULT_TUNING, squad: { ...DEFAULT_TUNING.squad, volleyGap: 1.25 } });
    clearTuning();

    expect(localStorage.getItem(TUNING_STORAGE_KEY)).toBeNull();
    expect(loadTuning()).toEqual(DEFAULT_TUNING);
  });
});

describe('the draft’s mark', () => {
  const CHANGED = { ...DEFAULT_TUNING, squad: { ...DEFAULT_TUNING.squad, volleyGap: 1.25 } };

  it('is none until something is marked, and none for one that is not a mark', () => {
    expect(loadDraftMark()).toBeNull();

    for (const raw of [
      '{nope',
      '"synced"',
      '{"uid":"u1","state":"sent","base":null}',
      '{"uid":""}',
    ]) {
      localStorage.setItem(TUNING_MARK_STORAGE_KEY, raw);
      expect(loadDraftMark()).toBeNull();
    }
  });

  it('marks a change as the owner’s, not sent yet, keeping what it last heard of their account', () => {
    saveDraftMark({ uid: 'u1', state: 'synced', base: 'then' });
    saveTuning(CHANGED, 'u1');

    expect(loadDraftMark()).toEqual({ uid: 'u1', state: 'unsent', base: 'then' });
    expect(loadDraft()).toEqual(CHANGED);
  });

  it('takes the draft over from another admin’s mark, having heard nothing of the owner’s', () => {
    saveDraftMark({ uid: 'u2', state: 'synced', base: 'then' });
    saveTuning(CHANGED, 'u1');

    expect(loadDraftMark()).toEqual({ uid: 'u1', state: 'unsent', base: null });
  });

  it('marks a change made with no account to send it to as not sent, so the account cannot replace it', () => {
    saveDraftMark({ uid: 'u1', state: 'synced', base: 'then' });
    saveTuning(CHANGED);

    expect(loadDraftMark()).toEqual({ uid: 'u1', state: 'unsent', base: 'then' });
  });

  it('leaves a draft never synced unmarked', () => {
    saveTuning(CHANGED);

    expect(loadDraftMark()).toBeNull();
  });

  it('marks a draft thrown away as a change not sent', () => {
    saveDraftMark({ uid: 'u1', state: 'synced', base: 'then' });
    saveTuning(CHANGED, 'u1');
    saveDraftMark({ uid: 'u1', state: 'synced', base: 'now' });
    clearTuning('u1');

    expect(loadDraft()).toBeNull();
    expect(loadDraftMark()).toEqual({ uid: 'u1', state: 'unsent', base: 'now' });
  });

  it('writes the mark before the draft, so a draft is never newer than a mark that says synced', () => {
    saveDraftMark({ uid: 'u1', state: 'synced', base: 'then' });
    const writes = vi.spyOn(Storage.prototype, 'setItem');

    saveTuning(CHANGED, 'u1');

    expect(writes.mock.calls.map(([key]) => key)).toEqual([
      TUNING_MARK_STORAGE_KEY,
      TUNING_STORAGE_KEY,
    ]);
    writes.mockRestore();
  });

  it('keeps what a read settled: its mark, and its draft or none', () => {
    saveTuning(CHANGED);
    keepSettled({ tuning: null, mark: { uid: 'u1', state: 'synced', base: null } });

    expect(loadDraft()).toBeNull();
    expect(loadDraftMark()).toEqual({ uid: 'u1', state: 'synced', base: null });

    keepSettled({ tuning: CHANGED, mark: { uid: 'u1', state: 'synced', base: 'now' } });

    expect(loadDraft()).toEqual(CHANGED);
  });
});
