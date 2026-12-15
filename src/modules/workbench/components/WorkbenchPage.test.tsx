import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/lib/apiClient';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import type { SyncAccountParams } from '@/modules/auth/infra/account';
import type { Account, AccountRole } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';
import { WorkbenchPage } from '@/modules/workbench/components/WorkbenchPage';

// Firebase stands in: the test plays the session.
const firebase = vi.hoisted(() => ({
  report: undefined as ((user: AuthUser | null) => void) | undefined,
}));

vi.mock('@/modules/auth/infra/auth', () => ({
  watchUser: (onChange: (user: AuthUser | null) => void) => {
    firebase.report = onChange;
    return () => {};
  },
  signInWithGoogle: async () => {},
  signOut: async () => {},
}));

// The API stands in: no API unless a test sets one up (`config`), and the account its sync answers.
const api = vi.hoisted(() => ({
  config: { ok: false, reason: 'unset' } as {
    ok: boolean;
    baseUrl?: string;
    reason?: 'unset' | 'invalid';
  },
  syncAccount: vi.fn<(params: SyncAccountParams) => Promise<Account>>(),
}));

vi.mock('@/lib/apiConfig', () => ({ API_CONFIG: api.config }));
vi.mock('@/modules/auth/infra/account', () => ({ syncAccount: api.syncAccount }));

// The workbench itself stays out: what matters is who it is shown to.
vi.mock('@/modules/workbench/components/Workbench', () => ({
  Workbench: () => <h1>Workbench</h1>,
}));

const player = (email: string): AuthUser => ({
  uid: email,
  name: 'Player',
  email,
  emailVerified: true,
  photoUrl: null,
});

/** The account the API keeps for `user`, with `role`. */
const accountOf = (user: AuthUser, role: AccountRole): Account => ({
  id: '0f8fad5b-d9cb-469f-a165-70867728950e',
  firebase_uid: user.uid,
  email: user.email ?? '',
  created_at: '2026-12-13T10:00:00Z',
  updated_at: '2026-12-13T10:00:00Z',
  handle: null,
  role,
});

let queryClient: QueryClient;

beforeEach(() => {
  firebase.report = undefined;
  Object.assign(api.config, { ok: false, baseUrl: undefined, reason: 'unset' });
  api.syncAccount.mockReset();
  queryClient = new QueryClient();
  vi.stubEnv('VITE_ADMIN_EMAIL', 'boss@gmail.com');
});

afterEach(() => {
  queryClient.clear();
  vi.unstubAllEnvs();
});

/** A build that calls the API, which syncs each account as `sync` says. */
function withApi(sync: (params: SyncAccountParams) => Promise<Account>) {
  Object.assign(api.config, { ok: true, baseUrl: 'https://api.example.com', reason: undefined });
  api.syncAccount.mockImplementation(sync);
}

async function renderPage(user: AuthUser | null) {
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <WorkbenchPage />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(user));
}

describe('WorkbenchPage', () => {
  it('opens the workbench for the admin', async () => {
    await renderPage(player('Boss@gmail.com'));

    expect(screen.getByRole('heading', { name: 'Workbench' })).toBeInTheDocument();
  });

  it('tells another player it is not for them, with no way in', async () => {
    await renderPage(player('someone@gmail.com'));

    expect(
      screen.getByRole('heading', { name: 'The workbench is for the admin' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Workbench' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Sign in/ })).not.toBeInTheDocument();
  });

  it('offers to sign in to someone signed out', async () => {
    await renderPage(null);

    expect(
      screen.getByRole('heading', { name: 'The workbench is for the admin' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign in with Google/ })).toBeInTheDocument();
  });

  it('keeps it from an admin whose email is not verified', async () => {
    await renderPage({ ...player('boss@gmail.com'), emailVerified: false });

    expect(screen.queryByRole('heading', { name: 'Workbench' })).not.toBeInTheDocument();
  });

  describe('with an API', () => {
    it('waits for the account, then opens the workbench if its role is the admin’s', async () => {
      let answer: (account: Account) => void = () => {};
      withApi(() => new Promise<Account>((resolve) => (answer = resolve)));
      await renderPage(player('ada@gmail.com'));

      expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
      expect(screen.queryByRole('heading')).not.toBeInTheDocument();

      act(() => answer(accountOf(player('ada@gmail.com'), 'admin')));

      expect(await screen.findByRole('heading', { name: 'Workbench' })).toBeInTheDocument();
    });

    it('tells a player it is not for them, whatever the env’s list says', async () => {
      withApi(async () => accountOf(player('boss@gmail.com'), 'player'));
      await renderPage(player('boss@gmail.com'));

      expect(
        await screen.findByRole('heading', { name: 'The workbench is for the admin' }),
      ).toBeInTheDocument();
    });

    it('keeps it from everyone when the account cannot be had', async () => {
      withApi(async () => {
        throw apiError(403, { error: 'this sign-in has no email address' });
      });
      await renderPage(player('ada@gmail.com'));

      expect(
        await screen.findByRole('heading', { name: 'The workbench is for the admin' }),
      ).toBeInTheDocument();
    });
  });
});
