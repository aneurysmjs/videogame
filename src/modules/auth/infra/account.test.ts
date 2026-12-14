import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isApiError } from '@/lib/apiClient';
import { deleteAccount, syncAccount } from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';

// The API stands in: the test says what `PUT` and `DELETE /v1/users/accounts/me` answer.
const api = vi.hoisted(() => ({
  PUT: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  DELETE: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/modules/auth/infra/users.api', () => ({
  usersApi: { PUT: api.PUT, DELETE: api.DELETE },
}));

function accountOf(uid: string): Account {
  return {
    id: '0f8fad5b-d9cb-469f-a165-70867728950e',
    firebase_uid: uid,
    email: `${uid}@example.com`,
    display_name: null,
    photo_url: null,
    last_login_at: '2026-12-13T10:00:00Z',
    created_at: '2026-12-13T10:00:00Z',
    updated_at: '2026-12-13T10:00:00Z',
    role: 'player',
  };
}

function answers(status: number, body: unknown) {
  const response = new Response(null, { status });

  return response.ok ? { data: body, response } : { error: body, response };
}

beforeEach(() => {
  api.PUT.mockReset();
  api.DELETE.mockReset();
});

describe('syncAccount', () => {
  it('makes or refreshes the signed-in player’s account', async () => {
    const signal = new AbortController().signal;
    api.PUT.mockResolvedValue(answers(201, accountOf('u1')));

    await expect(syncAccount({ uid: 'u1', signal })).resolves.toEqual(accountOf('u1'));
    expect(api.PUT).toHaveBeenCalledWith('/v1/users/accounts/me', { signal });
  });

  it('refuses an account that is not the signed-in player’s', async () => {
    api.PUT.mockResolvedValue(answers(200, accountOf('u2')));

    await expect(syncAccount({ uid: 'u1' })).rejects.toThrow(/not the signed-in player/);
  });

  it('throws what the API refused, with its status', async () => {
    api.PUT.mockResolvedValue(answers(401, { error: 'invalid Firebase ID token' }));

    const thrown = await syncAccount({ uid: 'u1' }).catch((error: unknown) => error);

    expect(isApiError(thrown)).toBe(true);
    expect(thrown).toMatchObject({ status: 401, message: 'invalid Firebase ID token' });
  });
});

describe('deleteAccount', () => {
  it('deletes the signed-in player’s account', async () => {
    api.DELETE.mockResolvedValue(answers(204, undefined));

    await expect(deleteAccount()).resolves.toBeUndefined();
    expect(api.DELETE).toHaveBeenCalledWith('/v1/users/accounts/me');
  });

  it('counts an account already gone as deleted', async () => {
    api.DELETE.mockResolvedValue(answers(404, { error: 'this sign-in has no account yet' }));

    await expect(deleteAccount()).resolves.toBeUndefined();
  });

  it('throws any other failure, with its status', async () => {
    api.DELETE.mockResolvedValue(answers(500, { error: 'internal server error' }));

    await expect(deleteAccount()).rejects.toMatchObject({ status: 500 });
  });
});
