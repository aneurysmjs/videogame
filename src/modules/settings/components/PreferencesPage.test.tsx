import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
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
import { QUALITY_STORAGE_KEY, readQualityTier } from '@/modules/game/infra/quality.storage';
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

/** A call the test answers when it chooses: `answer` resolves it, `fail` rejects it. */
interface Held<Answer> {
  answer: (value: Answer) => void;
  fail: (error: Error) => void;
}

/** The next read of the player's settings, held until the test answers it. */
function heldRead(): Held<Preferences> {
  const held: Held<Preferences> = { answer: () => {}, fail: () => {} };

  api.getPreferences.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        held.answer = resolve;
        held.fail = reject;
      }),
  );

  return held;
}

/** The next sync of the player's account, held until the test answers it. */
function heldSync(): Held<Account> {
  const held: Held<Account> = { answer: () => {}, fail: () => {} };

  api.syncAccount.mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        held.answer = resolve;
        held.fail = reject;
      }),
  );

  return held;
}

/** A set the account saved before this visit: older than any save made in it. */
const SAVED_EARLIER: Preferences = {
  theme: 'dark',
  language: 'device',
  updated_at: '2026-12-15T09:00:00+00:00',
};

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
  const view = render(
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

  return view;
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

describe('PreferencesPage, the graphics quality', () => {
  /** The device's main pointer is a finger, or a mouse. */
  function pointer(coarse: boolean) {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: coarse && query === '(pointer: coarse)',
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('offers the three tiers beside the theme, on the device’s own until one is picked', async () => {
    await renderPage(null);

    const quality = screen.getByRole('radiogroup', { name: 'Graphics quality' });

    expect(
      [...quality.querySelectorAll('input')].map((radio) => radio.labels?.[0]?.textContent),
    ).toEqual(['Low', 'Medium', 'High']);
    expect(within(quality).getByRole('radio', { name: 'Medium' })).toBeChecked();
    expect(quality).toHaveAccessibleDescription(
      'How much of the picture the game draws. Kept in this browser, for this device only.',
    );
    // In the same group of settings as the theme.
    expect(quality.closest('section')).toBe(
      screen.getByRole('radiogroup', { name: 'Theme' }).closest('section'),
    );
    expect(screen.getByText('Shadows, and light from blasts and flames.')).toBeInTheDocument();
  });

  it('is on low where the device’s main pointer is a finger', async () => {
    pointer(true);

    await renderPage(null);

    expect(screen.getByRole('radio', { name: 'Low' })).toBeChecked();
  });

  it('applies a pick at once and keeps it in this browser: it is there after a reload', async () => {
    const user = userEvent.setup();
    const { unmount } = await renderPage(null);

    await user.click(screen.getByRole('radio', { name: 'High' }));

    expect(screen.getByRole('radio', { name: 'High' })).toBeChecked();
    expect(localStorage.getItem(QUALITY_STORAGE_KEY)).toBe('high');
    expect(screen.getByText(/Adds a glow round what gives off light/)).toBeInTheDocument();

    // The page opened again reads what the browser kept, and a game would too.
    unmount();
    await renderPage(null);
    expect(screen.getByRole('radio', { name: 'High' })).toBeChecked();
    expect(readQualityTier()).toBe('high');
  });

  it('shows the device’s own for a stored value that is no tier, and a pick replaces it', async () => {
    localStorage.setItem(QUALITY_STORAGE_KEY, 'ultra');
    const user = userEvent.setup();

    await renderPage(null);
    expect(screen.getByRole('radio', { name: 'Medium' })).toBeChecked();

    await user.click(screen.getByRole('radio', { name: 'Low' }));
    expect(localStorage.getItem(QUALITY_STORAGE_KEY)).toBe('low');
    expect(
      screen.getByText('No shadows, and blasts light nothing round them: the fastest.'),
    ).toBeInTheDocument();
  });

  it('never goes to the player’s account: it is this device’s, and nothing says it is saved', async () => {
    const user = userEvent.setup();
    await renderPage(ada);
    await settingsRead();

    await user.click(screen.getByRole('radio', { name: 'High' }));

    expect(localStorage.getItem(QUALITY_STORAGE_KEY)).toBe('high');
    expect(api.updatePreferences).not.toHaveBeenCalled();
    expect(screen.queryByText('Saving…')).not.toBeInTheDocument();
    expect(screen.queryByText('Saved')).not.toBeInTheDocument();
  });

  it('leaves the theme and the language as they are', async () => {
    const user = userEvent.setup();
    await renderPage(null);

    await user.click(screen.getByRole('radio', { name: 'Low' }));

    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
    expect(screen.getByRole('radio', { name: 'Device' })).toBeChecked();
  });
});

describe('PreferencesPage, picked before the account’s settings are read', () => {
  it('saves the pick once they are read, and the read does not undo it', async () => {
    const read = heldRead();
    const user = userEvent.setup();
    await renderPage(ada);
    await vi.waitFor(() => expect(api.getPreferences).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('radio', { name: 'Light' }));

    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(screen.getByText('Saving…')).toBeInTheDocument();
    expect(api.updatePreferences).not.toHaveBeenCalled();

    await act(async () => read.answer(SAVED_EARLIER));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(api.updatePreferences).toHaveBeenCalledExactlyOnceWith({
      uid: 'u1',
      change: { theme: 'light' },
    });
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
  });

  it('waits for the account’s sync too, before the read', async () => {
    const sync = heldSync();
    const user = userEvent.setup();
    api.getPreferences.mockResolvedValue(SAVED_EARLIER);
    await renderPage(ada);
    await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('radio', { name: 'Light' }));

    expect(screen.getByText('Saving…')).toBeInTheDocument();
    expect(api.getPreferences).not.toHaveBeenCalled();

    await act(async () => sync.answer(accountOf('u1')));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(api.updatePreferences).toHaveBeenCalledExactlyOnceWith({
      uid: 'u1',
      change: { theme: 'light' },
    });
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('carries this browser’s other choices with it, in one save, on an account with none', async () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
    const read = heldRead();
    const user = userEvent.setup();
    await renderPage(ada);
    await vi.waitFor(() => expect(api.getPreferences).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('radio', { name: 'Light' }));
    await act(async () => read.answer(NOTHING_SAVED));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(api.updatePreferences).toHaveBeenCalledExactlyOnceWith({
      uid: 'u1',
      change: { language: 'es', theme: 'light' },
    });
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('es');
  });

  it('puts this browser’s value back when the read fails, and says so', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const read = heldRead();
    const user = userEvent.setup();
    await renderPage(ada);
    await vi.waitFor(() => expect(api.getPreferences).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('radio', { name: 'Light' }));
    await act(async () => read.fail(new Error('offline')));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Couldn’t save this to your account, so it’s back as it was.',
    );
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(api.updatePreferences).not.toHaveBeenCalled();
  });

  it('puts this browser’s value back after several picks, when the read fails', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    api.getPreferences.mockRejectedValue(new Error('offline'));
    const read = heldRead();
    const user = userEvent.setup();
    await renderPage(ada);
    await vi.waitFor(() => expect(api.getPreferences).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('radio', { name: 'Light' }));
    await user.click(screen.getByRole('radio', { name: 'Device' }));
    await act(async () => read.fail(new Error('offline')));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(api.updatePreferences).not.toHaveBeenCalled();
  });

  it('puts back each setting picked, when the read fails', async () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    api.getPreferences.mockRejectedValue(new Error('offline'));
    const read = heldRead();
    const user = userEvent.setup();
    await renderPage(ada);
    await vi.waitFor(() => expect(api.getPreferences).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('radio', { name: 'Light' }));
    await user.click(screen.getByRole('radio', { name: 'Русский' }));
    await act(async () => read.fail(new Error('offline')));

    await vi.waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(2));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
    expect(screen.getByRole('radio', { name: 'Dark' })).toBeChecked();
    expect(api.updatePreferences).not.toHaveBeenCalled();
  });

  it('saves two picks of one setting one at a time, in the order they were made', async () => {
    const read = heldRead();
    const user = userEvent.setup();
    await renderPage(ada);
    await vi.waitFor(() => expect(api.getPreferences).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('radio', { name: 'Light' }));
    await user.click(screen.getByRole('radio', { name: 'Device' }));
    const first = heldSave();
    await act(async () => read.answer(SAVED_EARLIER));

    await vi.waitFor(() =>
      expect(api.updatePreferences).toHaveBeenCalledExactlyOnceWith({
        uid: 'u1',
        change: { theme: 'light' },
      }),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(api.updatePreferences).toHaveBeenCalledOnce();

    await act(async () => first.answer(saved({ theme: 'light' })));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(api.updatePreferences).toHaveBeenCalledTimes(2);
    expect(api.updatePreferences).toHaveBeenLastCalledWith({
      uid: 'u1',
      change: { theme: 'system' },
    });
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(screen.getByRole('radio', { name: 'Device' })).toBeChecked();
  });

  it('reads them again for a pick made after a read that failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    api.getPreferences.mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();
    await renderPage(ada);
    await vi.waitFor(() =>
      expect(queryClient.getQueryState(settingsKeys.preferences('u1'))?.status).toBe('error'),
    );

    api.getPreferences.mockResolvedValue(SAVED_EARLIER);
    await user.click(screen.getByRole('radio', { name: 'Light' }));

    expect(await screen.findByText('Saved')).toBeInTheDocument();
    expect(api.getPreferences).toHaveBeenCalledTimes(2);
    expect(api.updatePreferences).toHaveBeenCalledExactlyOnceWith({
      uid: 'u1',
      change: { theme: 'light' },
    });
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('keeps the pick in this browser, and sends nothing, when the player signs out first', async () => {
    const read = heldRead();
    const user = userEvent.setup();
    await renderPage(ada);
    await vi.waitFor(() => expect(api.getPreferences).toHaveBeenCalledOnce());

    await user.click(screen.getByRole('radio', { name: 'Light' }));
    act(() => firebase.report?.(null));
    await act(async () => read.answer(SAVED_EARLIER));

    await vi.waitFor(() => expect(screen.queryByText('Saving…')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(api.updatePreferences).not.toHaveBeenCalled();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked();
  });
});
