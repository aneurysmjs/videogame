import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError } from '@/lib/apiClient';
import { AuthProvider } from '@/modules/auth/components/AuthProvider';
import type {
  ClearHandleParams,
  SetHandleParams,
  SyncAccountParams,
} from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';
import type { AuthUser } from '@/modules/auth/lib/user';
import { HandleSetting } from '@/modules/settings/components/HandleSetting';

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

// The API stands in too: the account's sync, and the name's two calls.
const api = vi.hoisted(() => ({
  syncAccount: vi.fn<(params: SyncAccountParams) => Promise<Account>>(),
  setHandle: vi.fn<(params: SetHandleParams) => Promise<Account>>(),
  clearHandle: vi.fn<(params: ClearHandleParams) => Promise<Account>>(),
}));

vi.mock('@/lib/apiConfig', () => ({
  API_CONFIG: { ok: true, baseUrl: 'https://api.example.com' },
}));
vi.mock('@/modules/auth/infra/account', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/modules/auth/infra/account')>()),
  syncAccount: api.syncAccount,
  setHandle: api.setHandle,
  clearHandle: api.clearHandle,
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn<(message: string) => void>(), error: vi.fn<(message: string) => void>() },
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

let queryClient: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  firebase.report = undefined;
  firebase.watchUser.mockImplementation((onChange) => {
    firebase.report = onChange;
    return () => {};
  });
  api.syncAccount.mockResolvedValue(accountWith(null));
  api.setHandle.mockImplementation(async ({ handle }) => accountWith(handle));
  api.clearHandle.mockResolvedValue(accountWith(null));
  queryClient = new QueryClient();
});

afterEach(() => {
  queryClient.clear();
});

/** The setting, for Ada, once her account is read: gives its field. */
async function renderSetting() {
  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <HandleSetting />
      </AuthProvider>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => expect(firebase.report).toBeDefined());
  act(() => firebase.report?.(ada));
  const field = screen.getByRole('textbox', { name: 'Name on the leaderboard' });
  await vi.waitFor(() => expect(field).toBeEnabled());

  return field;
}

describe('HandleSetting', () => {
  it('keeps the name the player picks, as they typed it, and shows it kept', async () => {
    const user = userEvent.setup();
    const field = await renderSetting();
    expect(field).toHaveValue('');
    expect(field).toHaveAttribute('placeholder', 'Anonymous');

    await user.type(field, '  Ada_99 ');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(api.setHandle).toHaveBeenCalledExactlyOnceWith({ uid: 'u1', handle: 'Ada_99' });
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalledWith('Name saved.'));
    expect(field).toHaveValue('Ada_99');
    // Kept: nothing to save again, and a way to let go of it.
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled();
  });

  it('says a name is taken, until the player types another', async () => {
    api.setHandle.mockRejectedValue(apiError(409, { error: 'another player has this handle' }));
    const user = userEvent.setup();
    const field = await renderSetting();

    await user.type(field, 'ada_99');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('That name is taken. Pick another.');
    expect(field).toHaveAttribute('aria-invalid', 'true');

    await user.type(field, 'x');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says a name the API refuses can’t be used', async () => {
    api.setHandle.mockRejectedValue(apiError(400, { error: 'handle: this name is reserved' }));
    const user = userEvent.setup();
    const field = await renderSetting();

    await user.type(field, 'admin');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'That name can’t be used. Pick another.',
    );
  });

  it('gives the rule for a name of the wrong shape, and sends nothing', async () => {
    const user = userEvent.setup();
    const field = await renderSetting();

    await user.type(field, '_ab');

    expect(screen.getByRole('alert')).toHaveTextContent(
      '3 to 20 characters: letters A–Z, digits, _ or -, starting with a letter or digit.',
    );
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    await user.type(field, '{Enter}');

    expect(api.setHandle).not.toHaveBeenCalled();
  });

  it('lets go of a kept name: the player shows as anonymous', async () => {
    api.syncAccount.mockResolvedValue(accountWith('Ada_99'));
    const user = userEvent.setup();
    const field = await renderSetting();
    await vi.waitFor(() => expect(field).toHaveValue('Ada_99'));

    await user.click(screen.getByRole('button', { name: 'Remove' }));

    expect(api.clearHandle).toHaveBeenCalledExactlyOnceWith({ uid: 'u1' });
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Name removed. You show as Anonymous.'),
    );
    expect(field).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
  });
});
