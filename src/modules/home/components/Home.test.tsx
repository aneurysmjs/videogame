import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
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

// The game itself (three.js) stays out: what matters is whether it is shown, and how.
vi.mock('@/modules/game/components/GameView', () => ({
  GameView: ({ savedTuning, canEdit }: Parameters<typeof GameView>[0]) => (
    <div role="application" aria-label="Game">
      {canEdit ? 'editor' : 'no editor'}, {savedTuning?.drones.count} drones
    </div>
  ),
}));

const saved: Tuning = { ...DEFAULT_TUNING, drones: { ...DEFAULT_TUNING.drones, count: 9 } };

const player = (email: string): AuthUser => ({
  uid: email,
  name: 'Player',
  email,
  emailVerified: true,
  photoUrl: null,
});

beforeEach(() => {
  firebase.report = undefined;
  vi.stubEnv('VITE_ADMIN_EMAIL', 'boss@gmail.com');
});

afterEach(() => vi.unstubAllEnvs());

async function renderHome(user: AuthUser | null) {
  render(
    <AuthProvider>
      <Home savedTuning={saved} />
    </AuthProvider>,
  );
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(user));
}

describe('Home', () => {
  it('shows neither the landing page nor the game until Firebase knows who it is', () => {
    render(
      <AuthProvider>
        <Home savedTuning={saved} />
      </AuthProvider>,
    );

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

  it('goes back to the landing page on signing out', async () => {
    await renderHome(player('ada@gmail.com'));
    act(() => firebase.report?.(null));

    expect(screen.queryByRole('application')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in with Google to play' })).toBeInTheDocument();
  });
});
