import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '@/lib/apiConfig';
import { LOCALE_STORAGE_KEY } from '@/lib/locale';
import { THEME_STORAGE_KEY } from '@/lib/theme';
import { AccountSync } from '@/modules/auth/components/AccountSync';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import type { SyncAccountParams } from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';
import { PreferencesSync } from '@/modules/settings/components/PreferencesSync';
import { settingsKeys } from '@/modules/settings/hooks/settingsKeys';
import type {
  GetPreferencesParams,
  UpdatePreferencesParams,
} from '@/modules/settings/infra/preferencesRepository';
import type { Preferences } from '@/modules/settings/infra/settings.types';

// Firebase stands in: the test plays the session (`report`).
const firebase = vi.hoisted(() => ({
  report: undefined as ((user: AuthUser | null) => void) | undefined,
}));

vi.mock('@/modules/auth/infra/auth', () => ({
  watchUser: (onChange: (user: AuthUser | null) => void) => {
    firebase.report = onChange;
    return () => {};
  },
}));

// The API stands in too: the account's sync, and the player's settings.
const api = vi.hoisted(() => ({
  syncAccount: vi.fn<(params: SyncAccountParams) => Promise<Account>>(),
  getPreferences: vi.fn<(params: GetPreferencesParams) => Promise<Preferences>>(),
  updatePreferences: vi.fn<(params: UpdatePreferencesParams) => Promise<Preferences>>(),
}));

const config = vi.hoisted(() => ({
  current: { ok: true, baseUrl: 'https://api.example.com' } as ApiConfig,
}));

vi.mock('@/lib/apiConfig', () => ({
  get API_CONFIG() {
    return config.current;
  },
}));
vi.mock('@/modules/auth/infra/account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/auth/infra/account')>()),
  syncAccount: api.syncAccount,
}));
vi.mock('@/modules/settings/infra/preferencesRepository', () => ({
  getPreferences: api.getPreferences,
  updatePreferences: api.updatePreferences,
}));

const ada: AuthUser = {
  uid: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  emailVerified: true,
  photoUrl: null,
};

function accountOf(uid: string): Account {
  return {
    id: '0f8fad5b-d9cb-469f-a165-70867728950e',
    firebase_uid: uid,
    email: `${uid}@example.com`,
    created_at: '2026-12-13T10:00:00Z',
    updated_at: '2026-12-13T10:00:00Z',
    handle: null,
    role: 'player',
  };
}

/** What an account that has saved nothing answers: the defaults. */
const NOTHING_SAVED: Preferences = { theme: 'system', language: 'device', updated_at: null };

function saved(change: Partial<Preferences>): Preferences {
  return {
    theme: 'system',
    language: 'device',
    updated_at: '2026-12-16T12:00:00+00:00',
    ...change,
  };
}

let queryClient: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  firebase.report = undefined;
  config.current = { ok: true, baseUrl: 'https://api.example.com' };
  api.syncAccount.mockImplementation(async ({ uid }) => accountOf(uid));
  api.getPreferences.mockResolvedValue(NOTHING_SAVED);
  api.updatePreferences.mockImplementation(async ({ change }) => saved(change));
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  localStorage.clear();
  queryClient.clear();
  vi.restoreAllMocks();
});

/** The root's syncs, with `user` signed in (or nobody). */
async function renderSyncs(user: AuthUser | null) {
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AccountSync />
        <PreferencesSync />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(user));
}

/** What this browser holds: the raw keys, null where nothing is kept. */
function kept() {
  return {
    theme: localStorage.getItem(THEME_STORAGE_KEY),
    language: localStorage.getItem(LOCALE_STORAGE_KEY),
  };
}

describe('PreferencesSync', () => {
  it('writes a saved set into this browser: the account wins', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    localStorage.setItem(LOCALE_STORAGE_KEY, 'ru');
    api.getPreferences.mockResolvedValue(saved({ theme: 'dark', language: 'es' }));

    await renderSyncs(ada);

    await vi.waitFor(() => expect(kept()).toEqual({ theme: 'dark', language: 'es' }));
    expect(api.getPreferences).toHaveBeenCalledWith(expect.objectContaining({ uid: 'u1' }));
    expect(api.updatePreferences).not.toHaveBeenCalled();
  });

  it('lets a saved `system` and `device` win too, forgetting this browser’s choices', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    localStorage.setItem(LOCALE_STORAGE_KEY, 'ru');
    api.getPreferences.mockResolvedValue(saved({}));

    await renderSyncs(ada);

    await vi.waitFor(() => expect(kept()).toEqual({ theme: null, language: null }));
    expect(api.updatePreferences).not.toHaveBeenCalled();
  });

  it('sends this browser’s choices up to an account that has saved nothing, once', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    localStorage.setItem(LOCALE_STORAGE_KEY, 'ru');

    await renderSyncs(ada);

    await vi.waitFor(() =>
      expect(queryClient.getQueryData(settingsKeys.preferences('u1'))).toEqual(
        saved({ theme: 'light', language: 'ru' }),
      ),
    );
    expect(api.updatePreferences).toHaveBeenCalledOnce();
    expect(api.updatePreferences).toHaveBeenCalledWith({
      uid: 'u1',
      change: { theme: 'light', language: 'ru' },
    });
    expect(kept()).toEqual({ theme: 'light', language: 'ru' });
  });

  it('sends nothing up from a browser that holds no choice', async () => {
    await renderSyncs(ada);

    await vi.waitFor(() =>
      expect(queryClient.getQueryData(settingsKeys.preferences('u1'))).toEqual(NOTHING_SAVED),
    );
    expect(api.updatePreferences).not.toHaveBeenCalled();
    expect(kept()).toEqual({ theme: null, language: null });
  });

  it('sends up only the choices this browser holds', async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'es');

    await renderSyncs(ada);

    await vi.waitFor(() => expect(api.updatePreferences).toHaveBeenCalledOnce());
    expect(api.updatePreferences).toHaveBeenCalledWith({ uid: 'u1', change: { language: 'es' } });
  });

  it('waits for the account: the API answers 403 until it is made', async () => {
    let synced: (account: Account) => void = () => {};
    api.syncAccount.mockImplementation(
      () =>
        new Promise((resolve) => {
          synced = resolve;
        }),
    );

    await renderSyncs(ada);
    await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalled());
    expect(api.getPreferences).not.toHaveBeenCalled();

    act(() => synced(accountOf('u1')));

    await vi.waitFor(() => expect(api.getPreferences).toHaveBeenCalledOnce());
  });

  it('reads nothing for nobody', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');

    await renderSyncs(null);

    expect(api.getPreferences).not.toHaveBeenCalled();
    expect(kept()).toEqual({ theme: 'light', language: null });
  });

  it('reads nothing in a build with no API: this browser alone decides', async () => {
    config.current = { ok: false, reason: 'unset' };
    localStorage.setItem(THEME_STORAGE_KEY, 'light');

    await renderSyncs(ada);

    expect(api.syncAccount).not.toHaveBeenCalled();
    expect(api.getPreferences).not.toHaveBeenCalled();
    expect(kept()).toEqual({ theme: 'light', language: null });
  });

  it('follows a choice made on another device once the page is back in focus', async () => {
    api.getPreferences.mockResolvedValue(saved({ theme: 'dark' }));
    await renderSyncs(ada);
    await vi.waitFor(() => expect(kept().theme).toBe('dark'));

    api.getPreferences.mockResolvedValue(
      saved({ theme: 'light', updated_at: '2026-12-16T13:00:00+00:00' }),
    );
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    await vi.waitFor(() => expect(kept().theme).toBe('light'));
    focusManager.setFocused(undefined);
  });

  it('leaves this browser as it is when the settings cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    api.getPreferences.mockRejectedValue(new Error('offline'));

    await renderSyncs(ada);

    await vi.waitFor(() =>
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/settings/), expect.any(Error)),
    );
    expect(kept()).toEqual({ theme: 'light', language: null });
    expect(api.updatePreferences).not.toHaveBeenCalled();
  });

  it('forgets the player’s settings as they sign out', async () => {
    api.getPreferences.mockResolvedValue(saved({ theme: 'dark' }));
    await renderSyncs(ada);
    await vi.waitFor(() =>
      expect(queryClient.getQueryData(settingsKeys.preferences('u1'))).toBeDefined(),
    );

    act(() => firebase.report?.(null));

    expect(queryClient.getQueryData(settingsKeys.preferences('u1'))).toBeUndefined();
    // What the page shows stays: the next visit paints it first, signed in or not.
    expect(kept().theme).toBe('dark');
  });
});
