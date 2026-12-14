import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import type { AuthUser } from '@/modules/auth/lib/user';
import { AccountPage } from '@/modules/settings/components/AccountPage';
import { SignedInOnly } from '@/modules/settings/components/SignedInOnly';

// Firebase stands in: the test plays the session (`report`) and watches the calls.
const firebase = vi.hoisted(() => ({
  report: undefined as ((user: AuthUser | null) => void) | undefined,
  watchUser: vi.fn<(onChange: (user: AuthUser | null) => void) => () => void>(),
  signInWithGoogle: vi.fn<() => Promise<void>>(),
  signOut: vi.fn<() => Promise<void>>(),
}));

vi.mock('@/modules/auth/infra/auth', () => ({
  watchUser: firebase.watchUser,
  signInWithGoogle: firebase.signInWithGoogle,
  signOut: firebase.signOut,
}));

// No API: nothing here calls it, and the account's sync stays off.
vi.mock('@/lib/apiConfig', () => ({ API_CONFIG: { ok: false, reason: 'unset' } }));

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
  firebase.watchUser.mockImplementation((onChange) => {
    firebase.report = onChange;
    return () => {};
  });
  firebase.signOut.mockResolvedValue();
  queryClient = new QueryClient();
});

afterEach(() => {
  queryClient.clear();
});

/** The account page as the settings route shows it, behind `SignedInOnly`. */
function renderPage() {
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <SignedInOnly>
          <AccountPage />
        </SignedInOnly>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

async function signedInAs(user: AuthUser | null) {
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(user));
}

describe('SignedInOnly', () => {
  it('waits to know who this is', () => {
    renderPage();

    expect(screen.queryByText('Ada Lovelace')).not.toBeInTheDocument();
    expect(screen.queryByText('Sign in to see your settings')).not.toBeInTheDocument();
  });

  it('asks someone signed out to sign in', async () => {
    renderPage();
    await signedInAs(null);

    expect(screen.getByRole('heading', { name: 'Sign in to see your settings' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeEnabled();
  });
});

describe('AccountPage', () => {
  it('shows the Google account the player signs in with', async () => {
    renderPage();
    await signedInAs(ada);

    expect(screen.getByRole('heading', { name: 'Account' })).toBeVisible();
    expect(screen.getByText('Ada Lovelace')).toBeVisible();
    expect(screen.getByText('ada@example.com')).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('signs the player out', async () => {
    const user = userEvent.setup();
    renderPage();
    await signedInAs(ada);

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(firebase.signOut).toHaveBeenCalledOnce();
  });

  it('asks before deleting the account', async () => {
    const user = userEvent.setup();
    renderPage();
    await signedInAs(ada);

    await user.click(screen.getByRole('button', { name: 'Delete account' }));

    expect(await screen.findByRole('dialog', { name: 'Delete your account?' })).toBeVisible();
  });
});
