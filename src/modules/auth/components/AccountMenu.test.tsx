import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/lib/apiClient';
import type { ApiConfig } from '@/lib/apiConfig';
import { LOCALE_STORAGE_KEY, readLocale } from '@/lib/locale';
import { AccountMenu } from '@/modules/auth/components/AccountMenu';
import { AccountSync } from '@/modules/auth/components/AccountSync';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import { authKeys } from '@/modules/auth/hooks/authKeys';
import { useAccount } from '@/modules/auth/hooks/useAccount';
import { useAdminStatus } from '@/modules/auth/hooks/useAdminStatus';
import { SYNC_WAIT } from '@/modules/auth/hooks/useDeleteAccount';
import type { DeleteAccountParams, SyncAccountParams } from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';

// Firebase stands in: the test plays the session (`report`) and watches the calls.
const firebase = vi.hoisted(() => ({
  report: undefined as ((user: AuthUser | null) => void) | undefined,
  watchUser: vi.fn<(onChange: (user: AuthUser | null) => void) => () => void>(),
  signInWithGoogle: vi.fn<() => Promise<void>>(),
  signOut: vi.fn<() => Promise<void>>(),
  reauthenticate: vi.fn<() => Promise<void>>(),
  deleteSignedInUser: vi.fn<(uid: string) => Promise<void>>(),
}));

vi.mock('@/modules/auth/infra/auth', () => ({
  watchUser: firebase.watchUser,
  signInWithGoogle: firebase.signInWithGoogle,
  signOut: firebase.signOut,
  reauthenticate: firebase.reauthenticate,
  deleteSignedInUser: firebase.deleteSignedInUser,
}));

// The API stands in too: its account sync and its delete.
const api = vi.hoisted(() => ({
  syncAccount: vi.fn<(params: SyncAccountParams) => Promise<Account>>(),
  deleteAccount: vi.fn<(params: DeleteAccountParams) => Promise<void>>(),
}));

const apiConfig = vi.hoisted(() => ({
  current: { ok: true, baseUrl: 'https://api.example.com' } as ApiConfig,
}));

vi.mock('@/lib/apiConfig', () => ({
  get API_CONFIG() {
    return apiConfig.current;
  },
}));
// Its calls stand in; what a failed delete means (`deletedNothing`) is the real rule.
vi.mock('@/modules/auth/infra/account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/auth/infra/account')>()),
  syncAccount: api.syncAccount,
  deleteAccount: api.deleteAccount,
}));

// The router stands in: the menu only asks it to open a page.
const router = vi.hoisted(() => ({ navigate: vi.fn<(options: unknown) => Promise<void>>() }));

vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => router.navigate,
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn<(message: string) => void>(),
    success: vi.fn<(message: string) => void>(),
    warning: vi.fn<(message: string) => void>(),
  },
}));

const ada: AuthUser = {
  uid: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@gmail.com',
  emailVerified: true,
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

/** The player's account, as anything on the page that shows it reads it. */
function AccountProbe() {
  const account = useAccount();

  return <p>account: {account.data?.firebase_uid ?? 'none'}</p>;
}

/** Whether the player is an admin, as the workbench reads it: `pending` is a spinner there. */
function AdminProbe() {
  const { isAdmin, pending } = useAdminStatus();

  return <p>admin: {pending ? 'pending' : String(isAdmin)}</p>;
}

let queryClient: QueryClient;

afterEach(() => {
  vi.useRealTimers();
  onlineManager.setOnline(true);
  localStorage.clear();
  queryClient.clear();
});

beforeEach(() => {
  vi.clearAllMocks();
  apiConfig.current = { ok: true, baseUrl: 'https://api.example.com' };
  firebase.report = undefined;
  firebase.watchUser.mockImplementation((onChange) => {
    firebase.report = onChange;
    return () => {};
  });
  firebase.signInWithGoogle.mockResolvedValue();
  firebase.signOut.mockResolvedValue();
  firebase.reauthenticate.mockResolvedValue();
  firebase.deleteSignedInUser.mockResolvedValue();
  api.syncAccount.mockImplementation(async ({ uid }) => accountOf(uid));
  api.deleteAccount.mockResolvedValue();
  queryClient = new QueryClient();
});

function withProviders(children: ReactNode) {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>{children}</AuthProvider>
    </QueryClientProvider>
  );
}

async function renderMenu(user: AuthUser | null, children: ReactNode = <AccountMenu />) {
  render(withProviders(children));
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(user));
}

describe('AccountMenu', () => {
  it('waits for Firebase before offering to sign in', async () => {
    render(withProviders(<AccountMenu />));

    expect(screen.getByRole('button', { name: /Sign in with Google/ })).toBeDisabled();

    await vi.waitFor(() => expect(firebase.report).toBeDefined());
    act(() => firebase.report?.(null));

    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeEnabled();
  });

  it('signs in with Google', async () => {
    const user = userEvent.setup();
    await renderMenu(null);

    await user.click(screen.getByRole('button', { name: 'Sign in with Google' }));

    expect(firebase.signInWithGoogle).toHaveBeenCalledOnce();
  });

  it('explains a blocked popup, and stays quiet when the player closes it', async () => {
    const user = userEvent.setup();
    await renderMenu(null);
    const button = screen.getByRole('button', { name: 'Sign in with Google' });

    firebase.signInWithGoogle.mockRejectedValueOnce({ code: 'auth/popup-closed-by-user' });
    await user.click(button);
    expect(toast.error).not.toHaveBeenCalled();

    firebase.signInWithGoogle.mockRejectedValueOnce({ code: 'auth/popup-blocked' });
    await user.click(button);
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/pop-ups/));
  });

  it('shows who is signed in, and signs them out', async () => {
    const user = userEvent.setup();
    await renderMenu(ada);

    expect(screen.queryByRole('button', { name: /Sign in/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Account: Ada Lovelace' }));
    expect(await screen.findByText('ada@gmail.com')).toBeInTheDocument();

    await user.click(screen.getByRole('menuitem', { name: 'Sign out' }));
    expect(firebase.signOut).toHaveBeenCalledOnce();

    act(() => firebase.report?.(null));
    expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
  });

  it('picks the language, kept for the next visit', async () => {
    const user = userEvent.setup();
    await renderMenu(ada);

    await user.click(screen.getByRole('button', { name: 'Account: Ada Lovelace' }));
    // Each language is named in itself, whatever the page is in.
    expect(await screen.findByRole('menuitemradio', { name: 'English' })).toBeChecked();

    await user.click(screen.getByRole('menuitemradio', { name: 'Русский' }));

    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ru');
    expect(readLocale()).toBe('ru');
    expect(screen.getByRole('menuitemradio', { name: 'Русский' })).toBeChecked();
    expect(screen.getByRole('menuitemradio', { name: 'Русский' })).toHaveAttribute('lang', 'ru');
  });

  it('opens the settings', async () => {
    const user = userEvent.setup();
    await renderMenu(ada);

    await user.click(screen.getByRole('button', { name: 'Account: Ada Lovelace' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Settings' }));

    expect(router.navigate).toHaveBeenCalledWith({ to: '/settings/preferences' });
  });

  it('opens the leaderboard', async () => {
    const user = userEvent.setup();
    await renderMenu(ada);

    await user.click(screen.getByRole('button', { name: 'Account: Ada Lovelace' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Leaderboard' }));

    expect(router.navigate).toHaveBeenCalledWith({ to: '/leaderboard' });
  });

  it('has no leaderboard in a build with no API, which keeps it', async () => {
    apiConfig.current = { ok: false, reason: 'unset' };
    const user = userEvent.setup();
    await renderMenu(ada);

    await user.click(screen.getByRole('button', { name: 'Account: Ada Lovelace' }));

    expect(await screen.findByRole('menuitem', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Leaderboard' })).not.toBeInTheDocument();
  });

  it('hides itself when Firebase is not configured', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    firebase.watchUser.mockImplementation(() => {
      throw new Error('Firebase is not configured');
    });
    render(withProviders(<AccountMenu />));

    await vi.waitFor(() => expect(screen.queryByRole('button')).not.toBeInTheDocument());
  });

  describe('deleting the account', () => {
    /** Opens the menu, picks "Delete account", and gives the dialog that asks. */
    async function askToDelete(user: ReturnType<typeof userEvent.setup>) {
      await user.click(screen.getByRole('button', { name: 'Account: Ada Lovelace' }));
      await user.click(await screen.findByRole('menuitem', { name: 'Delete account' }));

      return screen.findByRole('dialog', { name: 'Delete your account?' });
    }

    it('asks Google first, then deletes the account, then the Firebase user', async () => {
      const user = userEvent.setup();
      await renderMenu(ada);

      const dialog = await askToDelete(user);
      expect(firebase.reauthenticate).not.toHaveBeenCalled();
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

      await vi.waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith('Your account was deleted.'),
      );
      const order = [firebase.reauthenticate, api.deleteAccount, firebase.deleteSignedInUser].map(
        (step) => step.mock.invocationCallOrder[0],
      );
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(firebase.signOut).not.toHaveBeenCalled();
      // Both deletions are for the player who asked, and nobody else.
      expect(api.deleteAccount).toHaveBeenCalledWith({ uid: ada.uid });
      expect(firebase.deleteSignedInUser).toHaveBeenCalledWith(ada.uid);
    });

    it('deletes nothing when the player closes Google’s popup, and says nothing', async () => {
      const user = userEvent.setup();
      await renderMenu(ada);
      firebase.reauthenticate.mockRejectedValueOnce({ code: 'auth/popup-closed-by-user' });

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

      await vi.waitFor(() =>
        expect(within(dialog).getByRole('button', { name: 'Delete my account' })).toBeEnabled(),
      );
      expect(api.deleteAccount).not.toHaveBeenCalled();
      expect(firebase.deleteSignedInUser).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('keeps the Firebase user, and syncs as before, when the API could not delete the account', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const user = userEvent.setup();
      await renderMenu(
        ada,
        <>
          <AccountSync />
          <AccountMenu />
        </>,
      );
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledOnce());
      api.deleteAccount.mockRejectedValueOnce(apiError(500, { error: 'internal server error' }));

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/nothing was deleted/)),
      );
      expect(firebase.deleteSignedInUser).not.toHaveBeenCalled();
      expect(firebase.signOut).not.toHaveBeenCalled();
      // Nothing was deleted, so the sync is not held any more.
      await act(() => queryClient.invalidateQueries());
      expect(api.syncAccount).toHaveBeenCalledTimes(2);
    });

    it('keeps the sync held, and says it cannot tell, when no answer to the delete came back', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const user = userEvent.setup();
      await renderMenu(
        ada,
        <>
          <AccountSync />
          <AccountMenu />
        </>,
      );
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledOnce());
      api.deleteAccount.mockRejectedValueOnce(new TypeError('Failed to fetch'));

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          expect.stringMatching(/Couldn’t tell whether your account was deleted/),
        ),
      );
      expect(firebase.deleteSignedInUser).not.toHaveBeenCalled();
      expect(firebase.signOut).not.toHaveBeenCalled();
      // The API may have deleted it before the answer was lost: a sync would make it again.
      await act(() => queryClient.invalidateQueries());
      expect(api.syncAccount).toHaveBeenCalledOnce();
    });

    it('signs nobody out when someone else signed in on the way', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const user = userEvent.setup();
      await renderMenu(ada);
      firebase.deleteSignedInUser.mockRejectedValueOnce({ code: 'auth/user-mismatch' });

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

      await vi.waitFor(() =>
        expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/You’ve been signed out/)),
      );
      expect(firebase.signOut).not.toHaveBeenCalled();
    });

    it('signs the player out, and says so, when Firebase would not delete them', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const user = userEvent.setup();
      await renderMenu(ada);
      firebase.deleteSignedInUser.mockRejectedValueOnce({ code: 'auth/network-request-failed' });

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

      await vi.waitFor(() =>
        expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/signed out/)),
      );
      expect(api.deleteAccount).toHaveBeenCalledOnce();
      expect(firebase.signOut).toHaveBeenCalledOnce();
    });

    it('ends signed out, with nothing synced again, as Firebase reports the user gone', async () => {
      const user = userEvent.setup();
      await renderMenu(
        ada,
        <>
          <AccountSync />
          <AccountMenu />
        </>,
      );
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledOnce());
      // As Firebase does: deleting the user signs them out before the call returns.
      firebase.deleteSignedInUser.mockImplementationOnce(async () => {
        act(() => firebase.report?.(null));
      });

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

      await vi.waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith('Your account was deleted.'),
      );
      expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(queryClient.getQueryData(authKeys.account(ada.uid))).toBeUndefined();
      expect(api.syncAccount).toHaveBeenCalledOnce();
    });

    it('ends signed out too when Firebase would not delete the user', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const user = userEvent.setup();
      await renderMenu(
        ada,
        <>
          <AccountSync />
          <AccountMenu />
        </>,
      );
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledOnce());
      firebase.deleteSignedInUser.mockRejectedValueOnce({ code: 'auth/network-request-failed' });
      firebase.signOut.mockImplementationOnce(async () => {
        act(() => firebase.report?.(null));
      });

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

      await vi.waitFor(() => expect(toast.warning).toHaveBeenCalled());
      expect(screen.getByRole('button', { name: 'Sign in with Google' })).toBeInTheDocument();
      expect(api.syncAccount).toHaveBeenCalledOnce();
    });

    it('syncs no account while it deletes, or the API would make it again', async () => {
      const user = userEvent.setup();
      await renderMenu(
        ada,
        <>
          <AccountSync />
          <AccountMenu />
        </>,
      );
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledOnce());
      let deleted: () => void = () => {};
      api.deleteAccount.mockImplementationOnce(
        () => new Promise<void>((resolve) => (deleted = resolve)),
      );

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));
      await vi.waitFor(() => expect(api.deleteAccount).toHaveBeenCalledOnce());
      await act(() => queryClient.invalidateQueries());

      expect(api.syncAccount).toHaveBeenCalledOnce();
      act(() => deleted());
      await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
    });

    it('keeps showing the account while it deletes, so nothing that shows it starts over', async () => {
      const user = userEvent.setup();
      await renderMenu(
        ada,
        <>
          <AccountSync />
          <AccountMenu />
          <AccountProbe />
        </>,
      );
      expect(await screen.findByText('account: u1')).toBeInTheDocument();
      let deleted: () => void = () => {};
      api.deleteAccount.mockImplementationOnce(
        () => new Promise<void>((resolve) => (deleted = resolve)),
      );

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));
      await vi.waitFor(() => expect(api.deleteAccount).toHaveBeenCalledOnce());

      expect(screen.getByText('account: u1')).toBeInTheDocument();
      act(() => deleted());
      await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
    });

    it('syncs nothing more while a player who could not be signed out stays in, then afresh', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const user = userEvent.setup();
      await renderMenu(
        ada,
        <>
          <AccountSync />
          <AccountMenu />
        </>,
      );
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledOnce());
      firebase.deleteSignedInUser.mockRejectedValueOnce({ code: 'auth/network-request-failed' });
      firebase.signOut.mockRejectedValueOnce({ code: 'auth/network-request-failed' });

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));

      await vi.waitFor(() => expect(toast.warning).toHaveBeenCalledOnce());
      await act(() => queryClient.invalidateQueries());

      expect(api.syncAccount).toHaveBeenCalledOnce();
      expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/couldn’t be signed out/));
      expect(toast.error).toHaveBeenCalledWith('Couldn’t sign out. Try again.');

      // They sign out, and in again: a new account is made, which they can delete.
      act(() => firebase.report?.(null));
      act(() => firebase.report?.(ada));
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledTimes(2));
    });

    it('waits for a sync already on its way, whose PUT could make the account again', async () => {
      const user = userEvent.setup();
      await renderMenu(
        ada,
        <>
          <AccountSync />
          <AccountMenu />
        </>,
      );
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledOnce());
      let synced: () => void = () => {};
      api.syncAccount.mockImplementationOnce(
        ({ uid }) => new Promise<Account>((resolve) => (synced = () => resolve(accountOf(uid)))),
      );
      act(() => {
        void queryClient.refetchQueries({ queryKey: authKeys.account(ada.uid) });
      });
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledTimes(2));

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));
      await vi.waitFor(() => expect(firebase.reauthenticate).toHaveBeenCalledOnce());
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

      expect(api.deleteAccount).not.toHaveBeenCalled();
      act(() => synced());
      await vi.waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith('Your account was deleted.'),
      );
      expect(api.deleteAccount).toHaveBeenCalledOnce();
      expect(api.syncAccount).toHaveBeenCalledTimes(2);
    });

    it('gives up on a sync that never answers, and sends no delete', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await renderMenu(
        ada,
        <>
          <AccountSync />
          <AccountMenu />
        </>,
      );
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledOnce());
      api.syncAccount.mockImplementationOnce(() => new Promise<Account>(() => {}));
      act(() => {
        void queryClient.refetchQueries({ queryKey: authKeys.account(ada.uid) });
      });
      await vi.waitFor(() => expect(api.syncAccount).toHaveBeenCalledTimes(2));

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));
      await vi.waitFor(() => expect(firebase.reauthenticate).toHaveBeenCalledOnce());
      await act(() => vi.advanceTimersByTimeAsync(SYNC_WAIT));

      expect(toast.error).toHaveBeenCalledWith(
        'Couldn’t delete your account, and nothing was deleted. Try again.',
      );
      expect(api.deleteAccount).not.toHaveBeenCalled();
      expect(firebase.deleteSignedInUser).not.toHaveBeenCalled();
      expect(within(dialog).getByRole('button', { name: 'Delete my account' })).toBeEnabled();
    });

    // Offline, the first sync and the delete both wait to be sent. Back online, the delete goes
    // first, drops the sync and gets no answer: the account was never read, and is not read while
    // the hold lasts.
    it('does not wait for an account it holds the sync of and never read', async () => {
      onlineManager.setOnline(false);
      api.deleteAccount.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const user = userEvent.setup();
      await renderMenu(
        ada,
        <>
          <AccountSync />
          <AccountMenu />
          <AdminProbe />
        </>,
      );
      expect(await screen.findByText('admin: pending')).toBeInTheDocument();

      const dialog = await askToDelete(user);
      await user.click(within(dialog).getByRole('button', { name: 'Delete my account' }));
      await vi.waitFor(() => expect(firebase.reauthenticate).toHaveBeenCalledOnce());
      act(() => onlineManager.setOnline(true));
      await vi.waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Couldn’t tell/)),
      );

      expect(await screen.findByText('admin: false')).toBeInTheDocument();
      expect(api.syncAccount).not.toHaveBeenCalled();
    });
  });
});
