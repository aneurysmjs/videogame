import { QueryClient } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authKeys } from '@/modules/auth/hooks/authKeys';
import type {
  GetPreferencesParams,
  UpdatePreferencesParams,
} from '@/modules/settings/infra/preferencesRepository';
import type { Preferences } from '@/modules/settings/infra/settings.types';
import { settingsKeys } from './settingsKeys';
import { READ_WAIT, wasAbandoned, whenRead } from './useSavePreferences';

const api = vi.hoisted(() => ({
  getPreferences: vi.fn<(params: GetPreferencesParams) => Promise<Preferences>>(),
  updatePreferences: vi.fn<(params: UpdatePreferencesParams) => Promise<Preferences>>(),
}));

vi.mock('@/modules/settings/infra/preferencesRepository', () => ({
  getPreferences: api.getPreferences,
  updatePreferences: api.updatePreferences,
}));

const SAVED: Preferences = {
  theme: 'dark',
  language: 'es',
  updated_at: '2026-12-15T09:00:00+00:00',
};

const KEY = settingsKeys.preferences('u1');

let queryClient: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  vi.useRealTimers();
  queryClient.clear();
});

/** The player's entry, as `PreferencesSync` makes it on their sign-in: nothing read yet. */
function entryMade() {
  queryClient.getQueryCache().build(queryClient, { queryKey: KEY });
}

/** A read of `key` that fails with `error`, as a read or a sync that failed. */
function failedRead(key: readonly unknown[], error: Error) {
  return queryClient.prefetchQuery({ queryKey: key, queryFn: () => Promise.reject(error) });
}

describe('whenRead', () => {
  it('answers at once with settings already read', async () => {
    queryClient.setQueryData(KEY, SAVED);

    await expect(whenRead(queryClient, 'u1')).resolves.toBe(SAVED);
    expect(api.getPreferences).not.toHaveBeenCalled();
  });

  it('waits for the read on its way, and answers with what it read', async () => {
    entryMade();
    const read = whenRead(queryClient, 'u1');

    queryClient.setQueryData(KEY, SAVED);

    await expect(read).resolves.toBe(SAVED);
  });

  it('reads them again when the last read failed', async () => {
    await failedRead(KEY, new Error('offline'));
    api.getPreferences.mockResolvedValue(SAVED);

    await expect(whenRead(queryClient, 'u1')).resolves.toEqual(SAVED);
    expect(api.getPreferences).toHaveBeenCalledExactlyOnceWith({
      uid: 'u1',
      signal: expect.any(AbortSignal),
    });
  });

  it('fails with the read’s failure', async () => {
    entryMade();
    const read = whenRead(queryClient, 'u1');

    await failedRead(KEY, new Error('offline'));

    await expect(read).rejects.toThrow('offline');
  });

  it('fails with the sync’s failure when the account never synced: no read is coming', async () => {
    entryMade();
    const read = whenRead(queryClient, 'u1');

    await failedRead(authKeys.account('u1'), new Error('sync refused'));

    await expect(read).rejects.toThrow('sync refused');
  });

  it('is abandoned when the player’s entry is dropped, as they go', async () => {
    entryMade();
    const read = whenRead(queryClient, 'u1');

    queryClient.removeQueries({ queryKey: KEY, exact: true });

    const error = await read.catch((failure: unknown) => failure);
    expect(wasAbandoned(error)).toBe(true);
  });

  it('gives up when nothing answers in time', async () => {
    vi.useFakeTimers();
    entryMade();
    let settled = false;
    const outcome = whenRead(queryClient, 'u1')
      .catch((failure: unknown) => failure)
      .finally(() => {
        settled = true;
      });

    await vi.advanceTimersByTimeAsync(READ_WAIT - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await outcome).toHaveProperty('message', expect.stringMatching(/not read in time/));
  });

  it('is not abandoned for a failure of another kind', () => {
    expect(wasAbandoned(new Error('offline'))).toBe(false);
    expect(wasAbandoned('SaveAbandoned')).toBe(false);
  });
});
