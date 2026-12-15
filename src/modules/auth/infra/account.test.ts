import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, isApiError } from '@/lib/apiClient';
import {
  clearHandle,
  deleteAccount,
  deletedNothing,
  setHandle,
  syncAccount,
} from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';

// The API stands in: the test says what `PUT` and `DELETE /v1/users/accounts/me` (and its
// `/handle`) answer.
const api = vi.hoisted(() => ({
  PUT: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  DELETE: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('@/modules/auth/infra/users.api', () => ({
  usersApi: { PUT: api.PUT, DELETE: api.DELETE },
}));

// Firebase stands in too: the test says who is signed in, and what their token is.
interface SignedIn {
  uid: string;
  getIdToken: () => Promise<string>;
}

const firebase = vi.hoisted(() => ({ currentUser: null as SignedIn | null }));

vi.mock('@/lib/firebase', () => ({
  getFirebaseAuth: () => ({ currentUser: firebase.currentUser }),
}));

/** The player `uid`, signed in, whose token is `token-of-<uid>`. */
function signedIn(uid: string): SignedIn {
  return { uid, getIdToken: vi.fn<() => Promise<string>>(async () => `token-of-${uid}`) };
}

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
    handle: null,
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
  firebase.currentUser = signedIn('u1');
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

describe('setHandle and clearHandle', () => {
  it('picks the player’s name with their token, and gives their account as it is now', async () => {
    api.PUT.mockResolvedValue(answers(200, { ...accountOf('u1'), handle: 'Ada_99' }));

    await expect(setHandle({ uid: 'u1', handle: 'Ada_99' })).resolves.toMatchObject({
      handle: 'Ada_99',
    });
    expect(api.PUT).toHaveBeenCalledExactlyOnceWith('/v1/users/accounts/me/handle', {
      headers: { Authorization: 'Bearer token-of-u1' },
      body: { handle: 'Ada_99' },
    });
  });

  it('lets go of it with their token', async () => {
    api.DELETE.mockResolvedValue(answers(200, accountOf('u1')));

    await expect(clearHandle({ uid: 'u1' })).resolves.toMatchObject({ handle: null });
    expect(api.DELETE).toHaveBeenCalledExactlyOnceWith('/v1/users/accounts/me/handle', {
      headers: { Authorization: 'Bearer token-of-u1' },
    });
  });

  it('sends nothing once someone else is signed in', async () => {
    firebase.currentUser = signedIn('u2');

    await expect(setHandle({ uid: 'u1', handle: 'Ada_99' })).rejects.toThrow(
      /not the one signed in/,
    );
    await expect(clearHandle({ uid: 'u1' })).rejects.toThrow(/not the one signed in/);
    expect(api.PUT).not.toHaveBeenCalled();
    expect(api.DELETE).not.toHaveBeenCalled();
  });

  it('throws a name another player holds as a 409', async () => {
    api.PUT.mockResolvedValue(answers(409, { error: 'another player has this handle' }));

    await expect(setHandle({ uid: 'u1', handle: 'ada_99' })).rejects.toMatchObject({
      status: 409,
    });
  });
});

describe('deleteAccount', () => {
  it('deletes the account of the player who asked, with their token', async () => {
    api.DELETE.mockResolvedValue(answers(204, undefined));

    await expect(deleteAccount({ uid: 'u1' })).resolves.toBeUndefined();
    expect(api.DELETE).toHaveBeenCalledWith('/v1/users/accounts/me', {
      headers: { Authorization: 'Bearer token-of-u1' },
    });
  });

  it('sends nothing once someone else is signed in, whose account `/me` would be', async () => {
    firebase.currentUser = signedIn('u2');

    const rejected = deleteAccount({ uid: 'u1' });

    await expect(rejected).rejects.toThrow(/not the one signed in now/);
    expect(deletedNothing(await rejected.catch((error: unknown) => error))).toBe(true);
    expect(api.DELETE).not.toHaveBeenCalled();
    expect(firebase.currentUser.getIdToken).not.toHaveBeenCalled();
  });

  it('sends nothing with nobody signed in, nor when Firebase gives no token', async () => {
    firebase.currentUser = null;
    const nobody = await deleteAccount({ uid: 'u1' }).catch((error: unknown) => error);

    firebase.currentUser = signedIn('u1');
    vi.mocked(firebase.currentUser.getIdToken).mockRejectedValue(new Error('network'));
    const noToken = await deleteAccount({ uid: 'u1' }).catch((error: unknown) => error);

    expect([deletedNothing(nobody), deletedNothing(noToken)]).toEqual([true, true]);
    expect(api.DELETE).not.toHaveBeenCalled();
  });

  it('counts an account already gone as deleted', async () => {
    api.DELETE.mockResolvedValue(answers(404, { error: 'this sign-in has no account yet' }));

    await expect(deleteAccount({ uid: 'u1' })).resolves.toBeUndefined();
  });

  it('throws a 404 the API did not give, which deleted nothing', async () => {
    // A proxy's, or a path the API does not have (a wrong `VITE_API_URL`): it never got there.
    for (const body of ['', '<html>Not Found</html>']) {
      api.DELETE.mockResolvedValueOnce(answers(404, body));

      const error = await deleteAccount({ uid: 'u1' }).catch((thrown: unknown) => thrown);

      expect(error).toMatchObject({ name: 'ApiError', status: 404 });
      expect(deletedNothing(error)).toBe(true);
    }
  });

  it('throws a 404 with an `error` beside other keys, a framework’s, not the API’s', async () => {
    // What a server other than the API answers a path it does not have: Fastify, then Spring.
    const notTheApis = [
      {
        message: 'Route DELETE:/v1/users/accounts/me not found',
        error: 'Not Found',
        statusCode: 404,
      },
      {
        timestamp: '2026-12-14T16:00:00Z',
        status: 404,
        error: 'Not Found',
        path: '/v1/users/accounts/me',
      },
    ];

    for (const body of notTheApis) {
      api.DELETE.mockResolvedValueOnce(answers(404, body));

      const error = await deleteAccount({ uid: 'u1' }).catch((thrown: unknown) => thrown);

      expect(error).toMatchObject({ name: 'ApiError', status: 404 });
      expect(deletedNothing(error)).toBe(true);
    }
  });

  it('throws any other failure, with its status', async () => {
    api.DELETE.mockResolvedValue(answers(500, { error: 'internal server error' }));

    await expect(deleteAccount({ uid: 'u1' })).rejects.toMatchObject({ status: 500 });
  });
});

describe('deletedNothing', () => {
  it('is sure of a refusal the API itself gave', () => {
    expect(deletedNothing(apiError(403, { error: 'not yours' }))).toBe(true);
    expect(deletedNothing(apiError(500, { error: 'internal server error' }))).toBe(true);
    expect(deletedNothing(apiError(413, '<html>Too large</html>'))).toBe(true);
  });

  it('is sure of a 4xx from in front of the API, given before the request was passed on', () => {
    expect(deletedNothing(apiError(404, ''))).toBe(true);
    expect(deletedNothing(apiError(429, '<html>Too Many Requests</html>'))).toBe(true);
  });

  it('is not sure when no answer came back, or a gateway’s, after which it may have been', () => {
    expect(deletedNothing(new TypeError('Failed to fetch'))).toBe(false);
    expect(deletedNothing(apiError(502, undefined))).toBe(false);
    expect(deletedNothing(apiError(504, '<html>Gateway Timeout</html>'))).toBe(false);
  });

  it('is not sure of a gateway’s 5xx with an `error` beside other keys', () => {
    // Spring Cloud Gateway's, when the API took too long: it may have deleted it meanwhile.
    const timedOut = {
      timestamp: '2026-12-14T16:00:00Z',
      path: '/v1/users/accounts/me',
      status: 504,
      error: 'Gateway Timeout',
      requestId: '5e1c2a7b-1',
    };

    expect(deletedNothing(apiError(504, timedOut))).toBe(false);
  });
});
