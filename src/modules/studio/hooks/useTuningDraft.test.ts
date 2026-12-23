import { QueryClient, skipToken } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  loadDraft,
  loadDraftMark,
  saveDraftMark,
  saveTuning,
} from '@/modules/studio/infra/tuning.storage';
import type { GetTuningDraftParams } from '@/modules/studio/infra/tuningDraftRepository';
import type { AccountDraft } from '@/modules/studio/lib/tuningDraft';
import { studioKeys } from './studioKeys';
import { DRAFT_READ_WAIT, tuningDraftQueryOptions } from './useTuningDraft';

// The API stands in: the test says what the read answers, and when.
const api = vi.hoisted(() => ({
  getTuningDraft: vi.fn<(params: GetTuningDraftParams) => Promise<AccountDraft>>(),
}));

vi.mock('@/modules/studio/infra/tuningDraftRepository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/studio/infra/tuningDraftRepository')>()),
  getTuningDraft: api.getTuningDraft,
}));

/** The default tuning, its drones taking turns `n` quarters of a second apart: a draft told by `n`. */
const gapped = (n: number): Tuning => ({
  ...DEFAULT_TUNING,
  squad: { ...DEFAULT_TUNING.squad, volleyGap: n / 4 },
});

const LATER = '2026-12-17T12:05:00+00:00';

let queryClient: QueryClient;

beforeEach(() => {
  api.getTuningDraft.mockReset();
  queryClient = new QueryClient();
});

afterEach(() => {
  vi.useRealTimers();
  queryClient.clear();
  localStorage.clear();
});

/** A send of the draft on its way, as one queued as the game was left: it ends with `done`. */
function sendOnItsWay(): () => void {
  let done: () => void = () => {};

  void queryClient
    .getMutationCache()
    .build(queryClient, {
      mutationKey: studioKeys.saveTuningDraft(),
      mutationFn: () => new Promise<void>((resolve) => (done = resolve)),
    })
    .execute(undefined);

  return () => done();
}

describe('tuningDraftQueryOptions', () => {
  it('reads the account’s copy, and keeps here what settling it decides', async () => {
    saveTuning(gapped(3));
    saveDraftMark({ uid: 'u1', state: 'synced', base: null });
    api.getTuningDraft.mockResolvedValue({ tuning: gapped(7), updatedAt: LATER });

    const settled = await queryClient.fetchQuery(tuningDraftQueryOptions('u1'));

    expect(settled).toEqual({
      tuning: gapped(7),
      mark: { uid: 'u1', state: 'synced', base: LATER },
    });
    expect(loadDraft()).toEqual(gapped(7));
    expect(loadDraftMark()).toEqual({ uid: 'u1', state: 'synced', base: LATER });
    expect(api.getTuningDraft).toHaveBeenCalledWith({ uid: 'u1', signal: expect.any(AbortSignal) });
  });

  it('waits for a send on its way before it reads, so it never answers with the copy before it', async () => {
    api.getTuningDraft.mockResolvedValue({ tuning: gapped(7), updatedAt: LATER });
    const sent = sendOnItsWay();

    const read = queryClient.fetchQuery(tuningDraftQueryOptions('u1'));
    await new Promise((done) => setTimeout(done, 20));

    expect(api.getTuningDraft).not.toHaveBeenCalled();

    sent();
    await read;

    expect(api.getTuningDraft).toHaveBeenCalledTimes(1);
  });

  it('gives up on a read that hangs, tries once more, then fails, leaving the draft as it was', async () => {
    vi.useFakeTimers();
    saveTuning(gapped(3));
    api.getTuningDraft.mockImplementation(
      ({ signal }) =>
        new Promise<AccountDraft>((_resolve, reject) =>
          signal?.addEventListener('abort', () => reject(signal.reason)),
        ),
    );

    const read = queryClient
      .fetchQuery(tuningDraftQueryOptions('u1'))
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(DRAFT_READ_WAIT);
    expect(api.getTuningDraft).toHaveBeenCalledTimes(1);

    // React Query's wait before trying again, then the second try's own wait.
    await vi.advanceTimersByTimeAsync(1000 + DRAFT_READ_WAIT);

    expect(await read).toMatchObject({ name: 'TimeoutError' });
    expect(api.getTuningDraft).toHaveBeenCalledTimes(2);
    expect(loadDraft()).toEqual(gapped(3));
    expect(loadDraftMark()).toBeNull();
  });

  it('reads nothing for nobody', () => {
    expect(tuningDraftQueryOptions(null).queryFn).toBe(skipToken);
  });
});
