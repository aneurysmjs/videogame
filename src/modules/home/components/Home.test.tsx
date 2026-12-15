import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/lib/apiClient';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import { authKeys } from '@/modules/auth/hooks/authKeys';
import type { SyncAccountParams } from '@/modules/auth/infra/account';
import type { Account, AccountRole } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';
import type { GameView } from '@/modules/game/components/GameView';
import type { GameRuns } from '@/modules/game/hooks/useGameRuns';
import { DEFAULT_TUNING, GAME_LEVEL } from '@/modules/game/infra/content';
import type { StartedRun, StartRunParams } from '@/modules/game/infra/runsRepository';
import {
  loadDraftMark,
  loadTuning,
  saveTuning,
  TUNING_STORAGE_KEY,
} from '@/modules/game/infra/tuning.storage';
import type {
  GetTuningDraftParams,
  SendTuningDraftParams,
} from '@/modules/game/infra/tuningDraftRepository';
import type { Tuning } from '@/modules/game/lib/tuning';
import type { AccountDraft } from '@/modules/game/lib/tuningDraft';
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
  getTuningDraft: vi.fn<(params: GetTuningDraftParams) => Promise<AccountDraft>>(),
  sendTuningDraft: vi.fn<(params: SendTuningDraftParams) => Promise<AccountDraft>>(),
  startRun: vi.fn<(params: StartRunParams) => Promise<StartedRun>>(),
}));

vi.mock('@/lib/apiConfig', () => ({ API_CONFIG: api.config }));
vi.mock('@/modules/auth/infra/account', () => ({ syncAccount: api.syncAccount }));
vi.mock('@/modules/game/infra/tuningDraftRepository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/game/infra/tuningDraftRepository')>()),
  getTuningDraft: api.getTuningDraft,
  sendTuningDraft: api.sendTuningDraft,
}));
vi.mock('@/modules/game/infra/runsRepository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/game/infra/runsRepository')>()),
  startRun: api.startRun,
}));

// The game itself (three.js) stays out: what matters is whether it is shown, and how, and how many
// times a game was started (`mounts`).
const games = vi.hoisted(() => ({ mounts: 0, runs: undefined as GameRuns | undefined }));

vi.mock('@/modules/game/components/GameView', async () => {
  const { useState } = await import('react');

  return {
    GameView: ({ savedTuning, canEdit, runs }: Parameters<typeof GameView>[0]) => {
      const [game] = useState(() => ++games.mounts);
      games.runs = runs;

      return (
        <div role="application" aria-label="Game">
          game {game}: {canEdit ? 'editor' : 'no editor'}, {savedTuning?.drones.count} drones
        </div>
      );
    },
  };
});

/** The draft this browser holds: an admin's game starts from it. */
const saved: Tuning = { ...DEFAULT_TUNING, drones: { ...DEFAULT_TUNING.drones, count: 9 } };

/** The admin's account's copy, with `count` drones. */
const onTheAccount = (count: number): AccountDraft => ({
  tuning: { ...DEFAULT_TUNING, drones: { ...DEFAULT_TUNING.drones, count } },
  updatedAt: '2026-12-17T12:00:00+00:00',
});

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
  games.mounts = 0;
  games.runs = undefined;
  Object.assign(api.config, { ok: false, baseUrl: undefined, reason: 'unset' });
  api.syncAccount.mockReset();
  api.getTuningDraft.mockReset().mockResolvedValue({ tuning: null, updatedAt: null });
  api.sendTuningDraft.mockReset().mockResolvedValue(onTheAccount(9));
  api.startRun.mockReset().mockResolvedValue({ id: 'run-1' });
  queryClient = new QueryClient();
  vi.stubEnv('VITE_ADMIN_EMAIL', 'boss@gmail.com');
  saveTuning(saved);
});

afterEach(() => {
  queryClient.clear();
  vi.unstubAllEnvs();
  localStorage.clear();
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
        <Home />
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
    /** A game begins in the view Home shows (the mouse first taken). */
    const beginAGame = () =>
      games.runs?.begin({
        level: GAME_LEVEL,
        tuningChanged: false,
        played: () => ({ enemiesDown: 0, deaths: 0, gameSeconds: 0 }),
      });

    it('keeps a player’s game as a run once their account is synced', async () => {
      withApi(async () => accountOf(player('ada@example.com'), 'player'));
      await renderHome(player('ada@example.com'));
      await vi.waitFor(() =>
        expect(queryClient.getQueryData(authKeys.account('ada@example.com'))).toBeDefined(),
      );
      await screen.findByRole('application', { name: 'Game' });

      beginAGame();

      await vi.waitFor(() =>
        expect(api.startRun).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ uid: 'ada@example.com', level: GAME_LEVEL }),
        ),
      );
    });

    it('keeps no run of a game begun before the account is synced', async () => {
      withApi(() => new Promise<Account>(() => {}));
      await renderHome(player('ada@example.com'));
      await screen.findByRole('application', { name: 'Game' });

      beginAGame();
      await act(() => new Promise((done) => setTimeout(done, 0)));

      expect(api.startRun).not.toHaveBeenCalled();
    });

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
      // A player's game never asks for the admin's draft.
      expect(api.getTuningDraft).not.toHaveBeenCalled();
    });

    it('holds the admin’s game until their draft is read, then starts it from the account’s', async () => {
      let answer: (draft: AccountDraft) => void = () => {};
      api.getTuningDraft.mockImplementation(
        () => new Promise<AccountDraft>((resolve) => (answer = resolve)),
      );
      withApi(async () => accountOf(player('ada@example.com'), 'admin'));
      await renderHome(player('ada@example.com'));

      await vi.waitFor(() => expect(api.getTuningDraft).toHaveBeenCalled());
      // Nothing to change before the read: the admin's game, and its editor, are not there yet.
      expect(screen.queryByRole('application')).not.toBeInTheDocument();
      expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();

      act(() => answer(onTheAccount(4)));

      expect(await screen.findByText(/^game \d+: editor, 4 drones$/)).toBeInTheDocument();
      expect(loadTuning().drones.count).toBe(4);
      expect(api.sendTuningDraft).not.toHaveBeenCalled();
    });

    it('sends this browser’s draft up to an account that has none, and plays it', async () => {
      withApi(async () => accountOf(player('ada@example.com'), 'admin'));
      await renderHome(player('ada@example.com'));

      expect(await screen.findByText(/: editor, 9 drones/)).toBeInTheDocument();
      await vi.waitFor(() =>
        expect(api.sendTuningDraft).toHaveBeenCalledExactlyOnceWith({
          uid: 'ada@example.com',
          tuning: saved,
        }),
      );
      await vi.waitFor(() => expect(loadDraftMark()?.state).toBe('synced'));
    });

    it('starts the admin’s game from this browser’s draft when the account refuses the read', async () => {
      api.getTuningDraft.mockRejectedValue(apiError(403, { error: 'only an admin may do this' }));
      withApi(async () => accountOf(player('ada@example.com'), 'admin'));
      await renderHome(player('ada@example.com'));

      expect(await screen.findByText(/: editor, 9 drones/)).toBeInTheDocument();
      // Refused, so not tried again, and the draft is left as it was, never synced.
      expect(api.getTuningDraft).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem(TUNING_STORAGE_KEY)).not.toBeNull();
      expect(loadDraftMark()).toBeNull();
      expect(api.sendTuningDraft).not.toHaveBeenCalled();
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
