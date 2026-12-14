import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isApiError } from '@/lib/apiClient';
import { syncAccount } from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';

// The API stands in: the test says what `PUT /v1/users/accounts/me` answers.
const api = vi.hoisted(() => ({ PUT: vi.fn<(...args: unknown[]) => Promise<unknown>>() }));

vi.mock('@/modules/auth/infra/users.api', () => ({ usersApi: { PUT: api.PUT } }));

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
  };
}

function answers(status: number, body: unknown) {
  const response = new Response(null, { status });

  return response.ok ? { data: body, response } : { error: body, response };
}

beforeEach(() => {
  api.PUT.mockReset();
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
