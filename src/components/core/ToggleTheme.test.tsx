import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToggleTheme } from '@/components/core/ToggleTheme';
import { ThemeProvider, useStoredTheme } from '@/components/providers/ThemeProvider';
import { DARK_SCHEME_QUERY, THEME_STORAGE_KEY } from '@/lib/theme';
import { AccountSync } from '@/modules/auth/components/AccountSync';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import type { SyncAccountParams } from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';
import { PreferencesSync } from '@/modules/settings/components/PreferencesSync';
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

vi.mock('@/lib/apiConfig', () => ({
  API_CONFIG: { ok: true, baseUrl: 'https://api.example.com' },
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

let queryClient: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  firebase.report = undefined;
  api.syncAccount.mockImplementation(async ({ uid }) => ({
    id: '0f8fad5b-d9cb-469f-a165-70867728950e',
    firebase_uid: uid,
    email: `${uid}@example.com`,
    created_at: '2026-12-13T10:00:00Z',
    updated_at: '2026-12-13T10:00:00Z',
    handle: null,
    role: 'player',
  }));
  api.updatePreferences.mockImplementation(async ({ change }) => ({
    theme: 'system',
    language: 'device',
    ...change,
    updated_at: '2026-12-16T12:00:00+00:00',
  }));
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  localStorage.clear();
  queryClient.clear();
  vi.unstubAllGlobals();
});

/** The theme as the root hands it down. */
function Themed({ children }: PropsWithChildren) {
  return <ThemeProvider theme={useStoredTheme()}>{children}</ThemeProvider>;
}

async function renderToggle(user: AuthUser | null) {
  render(
    <QueryClientProvider client={queryClient}>
      <Themed>
        <AuthProvider>
          <AccountSync />
          <PreferencesSync />
          <ToggleTheme />
        </AuthProvider>
      </Themed>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(user));
}

/** A device whose dark mode is `dark`. */
function deviceIsDark(dark: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === DARK_SCHEME_QUERY && dark,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe('ToggleTheme', () => {
  it('switches between light and dark, kept in this browser', async () => {
    const user = userEvent.setup();
    await renderToggle(null);
    const toggle = screen.getByRole('button', { name: 'Toggle theme' });

    await user.click(toggle);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    await user.click(toggle);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(api.updatePreferences).not.toHaveBeenCalled();
  });

  it('under `system`, switches to the other of what the device shows', async () => {
    deviceIsDark(true);
    const user = userEvent.setup();
    await renderToggle(null);

    await user.click(screen.getByRole('button', { name: 'Toggle theme' }));

    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
  });

  it('keeps the switch on a signed-in player’s account, as the settings page does', async () => {
    api.getPreferences.mockResolvedValue({
      theme: 'dark',
      language: 'device',
      updated_at: '2026-12-16T11:00:00+00:00',
    });
    const user = userEvent.setup();
    await renderToggle(ada);
    await vi.waitFor(() => expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark'));

    await user.click(screen.getByRole('button', { name: 'Toggle theme' }));

    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(api.updatePreferences).toHaveBeenCalledWith({ uid: 'u1', change: { theme: 'light' } });
  });
});
