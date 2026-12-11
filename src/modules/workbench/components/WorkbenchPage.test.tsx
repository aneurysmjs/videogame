import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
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

beforeEach(() => {
  firebase.report = undefined;
  vi.stubEnv('VITE_ADMIN_EMAIL', 'boss@gmail.com');
});

afterEach(() => vi.unstubAllEnvs());

async function renderPage(user: AuthUser | null) {
  render(
    <AuthProvider>
      <WorkbenchPage />
    </AuthProvider>,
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
});
