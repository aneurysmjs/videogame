import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCALE_STORAGE_KEY, readLocale } from '@/lib/locale';
import { AccountMenu } from '@/modules/auth/components/AccountMenu';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import type { AuthUser } from '@/modules/auth/lib/user';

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

vi.mock('sonner', () => ({ toast: { error: vi.fn<(message: string) => void>() } }));

const ada: AuthUser = {
  uid: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@gmail.com',
  emailVerified: true,
  photoUrl: null,
};

afterEach(() => {
  localStorage.clear();
});

beforeEach(() => {
  vi.clearAllMocks();
  firebase.report = undefined;
  firebase.watchUser.mockImplementation((onChange) => {
    firebase.report = onChange;
    return () => {};
  });
  firebase.signInWithGoogle.mockResolvedValue();
  firebase.signOut.mockResolvedValue();
});

async function renderMenu(user: AuthUser | null) {
  render(
    <AuthProvider>
      <AccountMenu />
    </AuthProvider>,
  );
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(user));
}

describe('AccountMenu', () => {
  it('waits for Firebase before offering to sign in', async () => {
    render(
      <AuthProvider>
        <AccountMenu />
      </AuthProvider>,
    );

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

  it('hides itself when Firebase is not configured', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    firebase.watchUser.mockImplementation(() => {
      throw new Error('Firebase is not configured');
    });
    render(
      <AuthProvider>
        <AccountMenu />
      </AuthProvider>,
    );

    await vi.waitFor(() => expect(screen.queryByRole('button')).not.toBeInTheDocument());
  });
});
