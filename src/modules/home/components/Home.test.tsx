import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import type { SyncAccountParams } from '@/modules/auth/infra/account';
import type { Account, AccountRole } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';
import type { GameView } from '@/modules/game/components/GameView';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import { Home } from '@/modules/home/components/Home';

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

// The game itself (three.js) stays out: what matters is whether it is shown, and how, and how many
// times a game was started (`mounts`).
const games = vi.hoisted(() => ({ mounts: 0 }));

vi.mock('@/modules/game/components/GameView', async () => {
  const { useState } = await import('react');

  return {
    GameView: ({ savedTuning, canEdit }: Parameters<typeof GameView>[0]) => {
      const [game] = useState(() => ++games.mounts);

      return (
        <div role="application" aria-label="Game">
          game {game}: {canEdit ? 'editor' : 'no editor'}, {savedTuning?.drones.count} drones
        </div>
      );
    },
  };
});

const saved: Tuning = { ...DEFAULT_TUNING, drones: { ...DEFAULT_TUNING.drones, count: 9 } };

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
  role,
});

let queryClient: QueryClient;

beforeEach(() => {
  firebase.report = undefined;
  games.mounts = 0;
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

function page() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <Home savedTuning={saved} />
      </AuthProvider>
    </QueryClientProvider>
  );
}

async function renderHome(user: AuthUser | null) {
  render(page());
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(user));
}

describe('Home', () => {
  it('shows neither the landing page nor the game until Firebase knows who it is', () => {
    render(page());

    expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
  });

  it('shows the landing page, with the way in, to a visitor', async () => {
    await renderHome(null);

    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Google to play' })).toBeEnabled();
    expect(screen.queryByRole('application')).not.toBeInTheDocument();
  });

  it('lets a signed-in player play, with the default settings and no editor', async () => {
    await renderHome(player('ada@gmail.com'));

    expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent(
      `no editor, ${DEFAULT_TUNING.drones.count} drones`,
    );
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('gives the admin the editor and their saved settings', async () => {
    await renderHome(player('Boss@gmail.com'));

    expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent('editor, 9 drones');
  });

  it('gives the editor to each admin of a list', async () => {
    vi.stubEnv('VITE_ADMIN_EMAIL', 'boss@gmail.com, Second@example.org');
    await renderHome(player('second@example.org'));

    expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent('editor, 9 drones');
  });

  describe('with an API', () => {
    it('takes the account’s role, not the env’s list', async () => {
      withApi(async () => accountOf(player('ada@gmail.com'), 'admin'));
      await renderHome(player('ada@gmail.com'));

      expect(await screen.findByText(/: editor, 9 drones/)).toBeInTheDocument();
    });

    it('keeps the editor from someone on the env’s list whose account is a player’s', async () => {
      withApi(async () => accountOf(player('boss@gmail.com'), 'player'));
      await renderHome(player('boss@gmail.com'));

      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalled());
      expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent(
        `game 1: no editor, ${DEFAULT_TUNING.drones.count} drones`,
      );
    });

    it('never holds a player’s game for the account', async () => {
      withApi(() => new Promise<Account>(() => {}));
      await renderHome(player('ada@gmail.com'));

      expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent(
        `game 1: no editor, ${DEFAULT_TUNING.drones.count} drones`,
      );
    });

    it('starts the admin’s game again, as theirs, once the account says so', async () => {
      let answer: (account: Account) => void = () => {};
      withApi(() => new Promise<Account>((resolve) => (answer = resolve)));
      await renderHome(player('ada@gmail.com'));
      expect(screen.getByRole('application', { name: 'Game' })).toHaveTextContent(
        'game 1: no editor',
      );

      act(() => answer(accountOf(player('ada@gmail.com'), 'admin')));

      expect(await screen.findByText('game 2: editor, 9 drones')).toBeInTheDocument();
    });
  });

  it('goes back to the landing page on signing out', async () => {
    await renderHome(player('ada@gmail.com'));
    act(() => firebase.report?.(null));

    expect(screen.queryByRole('application')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Google to play' })).toBeInTheDocument();
  });
});
