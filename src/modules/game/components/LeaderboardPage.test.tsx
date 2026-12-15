import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import type { SyncAccountParams } from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';
import { LeaderboardPage } from '@/modules/game/components/LeaderboardPage';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import type { Leaderboard, LeaderboardEntry } from '@/modules/game/infra/runs.types';
import type { ReadLeaderboardParams } from '@/modules/game/infra/runsRepository';
import { contentVersion } from '@/modules/game/lib/contentVersion';

// Firebase stands in: the test plays the session (`report`).
const firebase = vi.hoisted(() => ({
  report: undefined as ((user: AuthUser | null) => void) | undefined,
  watchUser: vi.fn<(onChange: (user: AuthUser | null) => void) => () => void>(),
}));

vi.mock('@/modules/auth/infra/auth', () => ({
  watchUser: firebase.watchUser,
  signInWithGoogle: vi.fn<() => Promise<void>>(),
  signOut: vi.fn<() => Promise<void>>(),
}));

// The API stands in too: the account's sync, and the board's read.
const api = vi.hoisted(() => ({
  syncAccount: vi.fn<(params: SyncAccountParams) => Promise<Account>>(),
  readLeaderboard: vi.fn<(params: ReadLeaderboardParams) => Promise<Leaderboard>>(),
}));

vi.mock('@/lib/apiConfig', () => ({
  API_CONFIG: { ok: true, baseUrl: 'https://api.example.com' },
}));
vi.mock('@/modules/auth/infra/account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/auth/infra/account')>()),
  syncAccount: api.syncAccount,
}));
vi.mock('@/modules/game/infra/runsRepository', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/game/infra/runsRepository')>()),
  readLeaderboard: api.readLeaderboard,
}));

const ada: AuthUser = {
  uid: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  emailVerified: true,
  photoUrl: null,
};

/** Ada's account, as the API keeps it, with `handle`. */
function accountWith(handle: string | null): Account {
  return {
    id: '0f8fad5b-d9cb-469f-a165-70867728950e',
    firebase_uid: 'u1',
    email: 'ada@example.com',
    created_at: '2026-12-13T10:00:00Z',
    updated_at: '2026-12-13T10:00:00Z',
    handle,
    role: 'player',
  };
}

/** A row of the board: another player's, unless `isYou`. */
interface Row {
  rank: number;
  handle: string | null;
  enemiesDown: number;
  isYou?: boolean;
}

function entry({ rank, handle, enemiesDown, isYou = false }: Row): LeaderboardEntry {
  return { rank, handle, is_you: isYou, enemies_down: enemiesDown, game_seconds: 184.25 };
}

/** The board of the game's level with `entries` and Ada's row, of `players` in all. */
function boardOf(
  entries: LeaderboardEntry[],
  you: LeaderboardEntry | null,
  players = entries.length,
): Leaderboard {
  return {
    level: GAME_LEVEL,
    content_version: contentVersion(CONTENT, GAME_LEVEL),
    players,
    entries,
    you,
  };
}

let queryClient: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  firebase.report = undefined;
  firebase.watchUser.mockImplementation((onChange) => {
    firebase.report = onChange;
    return () => {};
  });
  api.syncAccount.mockResolvedValue(accountWith('Ada_99'));
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  queryClient.clear();
});

/** The page at `/leaderboard`, for Ada, with the pages it links to. */
async function renderPage() {
  const root = createRootRoute();
  const pages = [
    createRoute({ getParentRoute: () => root, path: '/leaderboard', component: LeaderboardPage }),
    createRoute({ getParentRoute: () => root, path: '/', component: () => null }),
    createRoute({ getParentRoute: () => root, path: '/settings/account', component: () => null }),
  ];
  const router = createRouter({
    routeTree: root.addChildren(pages),
    history: createMemoryHistory({ initialEntries: ['/leaderboard'] }),
  });

  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(ada));
  await screen.findByRole('heading', { name: 'Leaderboard' });

  return router;
}

/** Each row of the board's body, as its cells' text. */
function rowsOf(table: HTMLElement) {
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) =>
      within(row)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    );
}

describe('LeaderboardPage', () => {
  it('reads the board of this build’s level and content for the player, once their account is', async () => {
    const ana = entry({ rank: 1, handle: 'Ana_1', enemiesDown: 14 });
    const mine = entry({ rank: 2, handle: 'Ada_99', enemiesDown: 12, isYou: true });
    api.readLeaderboard.mockResolvedValue(
      boardOf([ana, mine, entry({ rank: 2, handle: null, enemiesDown: 12 })], mine),
    );

    await renderPage();
    const table = await screen.findByRole('table', { name: 'Leaderboard' });

    expect(api.readLeaderboard).toHaveBeenCalledExactlyOnceWith({
      uid: 'u1',
      level: GAME_LEVEL,
      contentVersion: contentVersion(CONTENT, GAME_LEVEL),
      signal: expect.any(AbortSignal),
    });
    expect(api.syncAccount.mock.invocationCallOrder[0]).toBeLessThan(
      api.readLeaderboard.mock.invocationCallOrder[0],
    );
    expect(rowsOf(table)).toEqual([
      ['1', 'Ana_1', '14', '3:04'],
      ['2', 'Ada_99(you)', '12', '3:04'],
      ['2', 'Anonymous', '12', '3:04'],
    ]);
    expect(within(table).getAllByRole('row')[2]).toHaveAttribute('aria-current', 'true');
    expect(screen.getByText('3 players on the board')).toBeInTheDocument();
  });

  it('shows the player’s own row under the top when they are not in it', async () => {
    const top = Array.from({ length: 10 }, (_, at) =>
      entry({ rank: at + 1, handle: `P_${at + 1}`, enemiesDown: 30 - at }),
    );
    api.readLeaderboard.mockResolvedValue(
      boardOf(top, entry({ rank: 12, handle: 'Ada_99', enemiesDown: 3, isYou: true }), 13),
    );

    await renderPage();
    const table = await screen.findByRole('table', { name: 'Leaderboard' });

    const rows = rowsOf(table);
    expect(rows).toHaveLength(11);
    expect(rows[10]).toEqual(['12', 'Ada_99(you)', '3', '3:04']);
    expect(screen.getByText('13 players on the board')).toBeInTheDocument();
  });

  it('says so of a board with no one on it, with the way to play', async () => {
    api.readLeaderboard.mockResolvedValue(boardOf([], null));

    const router = await renderPage();
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Play' }));

    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
  });

  it('says a board that could not be read was not, and reads it again when asked', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    api.readLeaderboard.mockRejectedValueOnce(new Error('offline'));
    api.readLeaderboard.mockResolvedValue(
      boardOf([entry({ rank: 1, handle: 'Ana_1', enemiesDown: 14 })], null),
    );

    await renderPage();
    expect(await screen.findByText('Couldn’t load the leaderboard.')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('table', { name: 'Leaderboard' })).toBeInTheDocument();
    expect(api.readLeaderboard).toHaveBeenCalledTimes(2);
  });

  it('tells a player with no name where to pick one', async () => {
    api.syncAccount.mockResolvedValue(accountWith(null));
    api.readLeaderboard.mockResolvedValue(boardOf([], null));

    const router = await renderPage();
    const pick = await screen.findByRole('link', { name: 'Pick a name' });
    expect(pick.parentElement).toHaveTextContent(
      'You show as Anonymous. Pick a name to show on the board.',
    );
    await userEvent.setup().click(pick);

    expect(router.state.location.pathname).toBe('/settings/account');
  });

  it('shows a name changed while it was away, never the old one first', async () => {
    const before = entry({ rank: 1, handle: 'Ada_99', enemiesDown: 14, isYou: true });
    api.readLeaderboard.mockResolvedValueOnce(boardOf([before], before));
    const router = await renderPage();
    expect(await screen.findByText('Ada_99')).toBeInTheDocument();

    // Off to the settings, where the name is changed: the board is not kept meanwhile.
    await act(() => router.navigate({ to: '/settings/account' }));
    await vi.waitFor(() =>
      expect(queryClient.getQueryCache().findAll({ queryKey: ['game', 'leaderboard'] })).toEqual(
        [],
      ),
    );
    let answer: (board: Leaderboard) => void = () => {};
    api.readLeaderboard.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));

    await act(() => router.navigate({ to: '/leaderboard' }));
    await vi.waitFor(() => expect(api.readLeaderboard).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Ada_99')).not.toBeInTheDocument();
    const after = entry({ rank: 1, handle: 'Ada_100', enemiesDown: 14, isYou: true });
    act(() => answer(boardOf([after], after)));

    expect(await screen.findByText('Ada_100')).toBeInTheDocument();
  });

  it('says nothing of a name to a player who has one', async () => {
    const mine = entry({ rank: 1, handle: 'Ada_99', enemiesDown: 14, isYou: true });
    api.readLeaderboard.mockResolvedValue(boardOf([mine], mine));

    await renderPage();
    await screen.findByRole('table', { name: 'Leaderboard' });

    expect(screen.queryByRole('link', { name: 'Pick a name' })).not.toBeInTheDocument();
  });
});
