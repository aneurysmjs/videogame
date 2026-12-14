import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiConfig } from '@/lib/apiConfig';
import { LOCALE_STORAGE_KEY } from '@/lib/locale';
import { THEME_STORAGE_KEY } from '@/lib/theme';
import { AccountSync } from '@/modules/auth/components/AccountSync';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import type { SyncAccountParams } from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';
import { PreferencesPage } from '@/modules/settings/components/PreferencesPage';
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
    role: 'player',
  };
}

const NOTHING_SAVED: Preferences = { theme: 'system', language: 'device', updated_at: null };

/** The set as the API answers it once `change` is saved over `before`. */
function saved(change: Partial<Preferences>, before: Partial<Preferences> = {}): Preferences {
  return {
    theme: 'system',
    language: 'device',
    ...before,
    ...change,
    updated_at: '2026-12-16T12:00:00+00:00',
  };
}

/** A save the test answers when it chooses: `answer` resolves it, `fail` rejects it. */
function heldSave() {
  const held = {
    answer: (_preferences: Preferences) => {},
    fail: (_error: Error) => {},
  };

  api.updatePreferences.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        held.answer = resolve;
        held.fail = reject;
      }),
  );

  return held;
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

/** The page, under the root's syncs, with `user` signed in (or nobody). */
async function renderPage(user: AuthUser | null) {
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AccountSync />
        <PreferencesSync />
        <PreferencesPage />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(user));
}

/** Waits for the player's settings to have been read: saves go to the account from then on. */
async function settingsRead() {
  await vi.waitFor(() =>
    expect(queryClient.getQueryData(settingsKeys.preferences('u1'))).toBeDefined(),
  );
}

describe('PreferencesPage', () => {
  it('offers each theme and language, the device’s first, each language in itself', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-CO']);

    await renderPage(null);

    const themes = screen.getByRole('radiogroup', { name: 'Theme' });
    const languages = screen.getByRole('radiogroup', { name: 'Language' });

    expect(
      [...themes.querySelectorAll('input')].map((radio) => radio.labels?.[0]?.textContent),
    ).toEqual(['Device', 'Light', 'Dark']);
    expect(screen.getByRole('radio', { name: 'Device' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Device (Español)' })).toBeChecked();
    expect(languages).toHaveAccessibleDescription('Your device’s language, or one you pick.');
    expect(screen.getByText('Русский')).toHaveAttribute('lang', 'ru');
  });

  it('applies a pick at once and keeps it in this browser, with nothing to save it on', async () => {
    const user = userEvent.setup();
    await renderPage(null);

    await user.click(screen.getByRole('radio', { name: 'Light' }));
    await user.click(screen.getByRole('radio', { name: 'Русский' }));

    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ru');
    expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
    expect(api.updatePreferences).not.toHaveBeenCalled();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });

  it('keeps a signed-in player’s picks in this browser alone in a build with no API', async () => {
    config.current = { ok: false, reason: 'unset' };
    const user = userEvent.setup();
    await renderPage(ada);

    await user.click(screen.getByRole('radio', { name: 'Dark' }));

    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(api.getPreferences).not.toHaveBeenCalled();
    expect(api.updatePreferences).not.toHaveBeenCalled();
  });

  it('saves a pick on the player’s account, showing it as made while it saves', async () => {
    api.getPreferences.mockResolvedValue(saved({ theme: 'dark' }));
    const user = userEvent.setup();
    await renderPage(ada);
    await settingsRead();
    expect(await screen.findByRole('radio', { name: 'Dark' })).toBeChecked();

    const save = heldSave();
    await user.click(screen.getByRole('radio', { name: 'Light' }));

    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
    expect(screen.getByText('Saving…')).toBeInTheDocument();
    expect(api.updatePreferences).toHaveBeenCalledWith({ uid: 'u1', change: { theme: 'light' } });

    await act(async () => save.answer(saved({ theme: 'light' })));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('puts the account’s value back when a save fails, and says so', async () => {
    api.getPreferences.mockResolvedValue(saved({ theme: 'dark' }));
    const user = userEvent.setup();
    await renderPage(ada);
    await settingsRead();

    const save = heldSave();
    await user.click(screen.getByRole('radio', { name: 'Light' }));
    await act(async () => save.fail(new Error('offline')));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Couldn’t save this to your account, so it’s back as it was.',
    );
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('follows the device’s language again on `device`, saved as such', async () => {
    api.getPreferences.mockResolvedValue(saved({ language: 'ru' }));
    const user = userEvent.setup();
    await renderPage(ada);
    await settingsRead();
    await vi.waitFor(() => expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ru'));

    await user.click(screen.getByRole('radio', { name: 'Device (English)' }));

    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
    expect(api.updatePreferences).toHaveBeenCalledWith({
      uid: 'u1',
      change: { language: 'device' },
    });
  });

  it('carries this browser’s other choices with the first save on an account with none', async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Sending them up as the account was read failed: they go with the next save instead.
    api.updatePreferences.mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();
    await renderPage(ada);
    await vi.waitFor(() => expect(api.updatePreferences).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('radio', { name: 'Light' }));

    await vi.waitFor(() =>
      expect(api.updatePreferences).toHaveBeenLastCalledWith({
        uid: 'u1',
        change: { language: 'es', theme: 'light' },
      }),
    );
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('es');
  });
});
