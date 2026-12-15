import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/lib/apiClient';
import { AccountSync } from '@/modules/auth/components/AccountSync';
import { AuthProvider, useAuth } from '@/modules/auth/components/AuthProvider';
import { useAccount } from '@/modules/auth/hooks/useAccount';
import { useAdminStatus } from '@/modules/auth/hooks/useAdminStatus';
import type { SyncAccountParams } from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';

// Firebase and the API stand in: the test plays the session (`report`), says where the API is
// (`config`), and watches what is synced.
const fakes = vi.hoisted(() => ({
  report: undefined as ((user: AuthUser | null) => void) | undefined,
  watchUser: vi.fn<(onChange: (user: AuthUser | null) => void) => () => void>(),
  config: { ok: true, baseUrl: 'https://api.example.com' } as {
    ok: boolean;
    baseUrl?: string;
    reason?: 'unset' | 'invalid';
  },
  syncAccount: vi.fn<(params: SyncAccountParams) => Promise<Account>>(),
}));

vi.mock('@/modules/auth/infra/auth', () => ({
  watchUser: fakes.watchUser,
  signInWithGoogle: vi.fn<() => Promise<void>>(),
  signOut: vi.fn<() => Promise<void>>(),
}));
vi.mock('@/lib/apiConfig', () => ({ API_CONFIG: fakes.config }));
vi.mock('@/modules/auth/infra/account', () => ({ syncAccount: fakes.syncAccount }));

function userCalled(uid: string): AuthUser {
  return {
    uid,
    name: `Player ${uid}`,
    email: `${uid}@example.com`,
    emailVerified: true,
    photoUrl: null,
  };
}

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

/** What the page knows: who is signed in, and how their account's sync went. */
function Probe() {
  const { state } = useAuth();
  const account = useAccount();

  return (
    <p>
      {state.status} / {account.status} / {account.data?.firebase_uid ?? 'none'}
    </p>
  );
}

/** Whether the page takes the player for an admin, from their account's role. */
function AdminProbe() {
  const { isAdmin, pending } = useAdminStatus();

  return <p>admin: {pending ? 'pending' : String(isAdmin)}</p>;
}

let queryClient: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  fakes.report = undefined;
  fakes.watchUser.mockImplementation((onChange) => {
    fakes.report = onChange;
    return () => {};
  });
  Object.assign(fakes.config, { ok: true, baseUrl: 'https://api.example.com', reason: undefined });
  fakes.syncAccount.mockImplementation(async ({ uid }) => accountOf(uid));
  queryClient = new QueryClient();
});

afterEach(() => {
  queryClient.clear();
});

async function renderAs(user: AuthUser | null) {
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AccountSync />
        <Probe />
        <AdminProbe />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(fakes.report).toBeDefined());
  act(() => fakes.report?.(user));
}

describe('AccountSync', () => {
  it('syncs the account of whoever signs in', async () => {
    await renderAs(userCalled('u1'));

    expect(await screen.findByText('signed-in / success / u1')).toBeInTheDocument();
    expect(fakes.syncAccount).toHaveBeenCalledTimes(1);
    expect(fakes.syncAccount).toHaveBeenCalledWith(expect.objectContaining({ uid: 'u1' }));
  });

  it('syncs the next player’s account when someone else signs in', async () => {
    await renderAs(userCalled('u1'));
    await screen.findByText('signed-in / success / u1');

    act(() => fakes.report?.(null));
    act(() => fakes.report?.(userCalled('u2')));

    expect(await screen.findByText('signed-in / success / u2')).toBeInTheDocument();
    expect(fakes.syncAccount.mock.calls.map(([{ uid }]) => uid)).toEqual(['u1', 'u2']);
  });

  it('syncs the account again when the same player signs out and back in, however soon', async () => {
    await renderAs(userCalled('u1'));
    await screen.findByText('signed-in / success / u1');

    act(() => fakes.report?.(null));
    act(() => fakes.report?.(userCalled('u1')));

    // Shown at once, as it was, and synced again.
    expect(screen.getByText('signed-in / success / u1')).toBeInTheDocument();
    await vi.waitFor(() => expect(fakes.syncAccount).toHaveBeenCalledTimes(2));
  });

  it('syncs nothing for nobody', async () => {
    await renderAs(null);

    expect(screen.getByText('signed-out / pending / none')).toBeInTheDocument();
    expect(fakes.syncAccount).not.toHaveBeenCalled();
  });

  it('syncs nothing in a build with no API', async () => {
    Object.assign(fakes.config, { ok: false, baseUrl: undefined, reason: 'unset' });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderAs(userCalled('u1'));

    expect(screen.getByText('signed-in / pending / none')).toBeInTheDocument();
    expect(fakes.syncAccount).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });

  it('says so once when the API address is not a URL', async () => {
    Object.assign(fakes.config, { ok: false, baseUrl: undefined, reason: 'invalid' });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderAs(userCalled('u1'));

    expect(fakes.syncAccount).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith(expect.stringMatching(/VITE_API_URL/));
  });

  it('tries a sync that fails for a reason that may pass three times in all, then gives up', async () => {
    queryClient.setDefaultOptions({ queries: { retryDelay: 0 } });
    fakes.syncAccount.mockRejectedValue(apiError(503, { error: 'try again later' }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await renderAs(userCalled('u1'));

    expect(await screen.findByText('signed-in / error / none')).toBeInTheDocument();
    expect(fakes.syncAccount).toHaveBeenCalledTimes(3);
  });

  it('tries a sync the API answered 401 again, with the token asked for anew', async () => {
    queryClient.setDefaultOptions({ queries: { retryDelay: 0 } });
    // A token Firebase could not renew for a moment: the call went without one.
    fakes.syncAccount
      .mockRejectedValueOnce(apiError(401, { error: 'missing token' }))
      .mockImplementation(async ({ uid }) => accountOf(uid));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await renderAs(userCalled('u1'));

    expect(await screen.findByText('signed-in / success / u1')).toBeInTheDocument();
    expect(fakes.syncAccount).toHaveBeenCalledTimes(2);
  });

  // Not the API's answers (it sends neither), but those of whatever comes to stand in front of it.
  it.each([
    [408, 'Request Timeout'],
    [429, 'Too Many Requests'],
  ])('tries a sync turned away with a %i (%s) again, which says to try later', async (status) => {
    queryClient.setDefaultOptions({ queries: { retryDelay: 0 } });
    fakes.syncAccount
      .mockRejectedValueOnce(apiError(status, ''))
      .mockImplementation(async ({ uid }) => accountOf(uid));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await renderAs(userCalled('u1'));

    expect(await screen.findByText('signed-in / success / u1')).toBeInTheDocument();
    expect(fakes.syncAccount).toHaveBeenCalledTimes(2);
  });

  // What anything that needs the account waits for is its `data`: `isSuccess` turns false.
  it('keeps the account it synced through a re-sync that failed', async () => {
    await renderAs(userCalled('u1'));
    await screen.findByText('signed-in / success / u1');
    fakes.syncAccount.mockRejectedValue(apiError(403, { error: 'refused this once' }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await act(() => queryClient.refetchQueries());

    expect(await screen.findByText('signed-in / error / u1')).toBeInTheDocument();
    expect(fakes.syncAccount).toHaveBeenCalledTimes(2);
  });

  // The admin status reads the role from the account's `data`, which the failed re-sync left.
  it('keeps an admin an admin through a re-sync that failed', async () => {
    fakes.syncAccount.mockImplementation(async ({ uid }) => ({ ...accountOf(uid), role: 'admin' }));
    await renderAs(userCalled('u1'));
    expect(await screen.findByText('admin: true')).toBeInTheDocument();
    fakes.syncAccount.mockRejectedValue(apiError(403, { error: 'refused this once' }));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await act(() => queryClient.refetchQueries());

    expect(await screen.findByText('signed-in / error / u1')).toBeInTheDocument();
    expect(screen.getByText('admin: true')).toBeInTheDocument();
  });

  it('keeps the player signed in when the API refuses, and does not ask again', async () => {
    const refused = apiError(403, { error: 'this sign-in has no account yet' });
    fakes.syncAccount.mockRejectedValue(refused);
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await renderAs(userCalled('u1'));

    expect(await screen.findByText('signed-in / error / none')).toBeInTheDocument();
    expect(fakes.syncAccount).toHaveBeenCalledTimes(1);
    expect(warned).toHaveBeenCalledWith(expect.any(String), refused);
  });
});
