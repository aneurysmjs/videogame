import { describe, expect, it, vi } from 'vitest';
import { apiError, createApiClient, idTokenOf, isApiError, unwrap } from '@/lib/apiClient';
import { type ApiConfig, readApiConfig } from '@/lib/apiConfig';

/** A spec of one path, as `openapi-typescript` writes one. */
interface TestPaths {
  '/v1/thing': {
    parameters: { query?: never; header?: never; path?: never; cookie?: never };
    get: {
      parameters: { query?: never; header?: never; path?: never; cookie?: never };
      requestBody?: never;
      responses: {
        200: { headers: Record<string, unknown>; content: { 'application/json': { n: number } } };
      };
    };
  };
}

const API: ApiConfig = { ok: true, baseUrl: 'https://api.example.com' };

// Firebase stands in for `idTokenOf`: the test says who is signed in.
interface SignedIn {
  uid: string;
  getIdToken: () => Promise<string>;
}

const firebase = vi.hoisted(() => ({ currentUser: null as SignedIn | null }));

vi.mock('@/lib/firebase', () => ({
  getFirebaseAuth: () => ({ currentUser: firebase.currentUser }),
}));

interface ClientParams {
  config?: ApiConfig;
  token?: string | null;
}

/** A client over a fake network that answers `{ n: 1 }` and keeps every request it was sent. */
function clientOver({ config = API, token = 'id-token' }: ClientParams = {}) {
  const sent: Request[] = [];
  const fetch = vi.fn<(request: Request) => Promise<Response>>(async (request) => {
    sent.push(request);
    return Response.json({ n: 1 });
  });
  const client = createApiClient<TestPaths>({ config, idToken: async () => token, fetch });

  return { client, sent };
}

describe('createApiClient', () => {
  it('sends the signed-in player’s ID token to the API', async () => {
    const { client, sent } = clientOver();

    const result = await client.GET('/v1/thing');

    expect(unwrap(result)).toEqual({ n: 1 });
    expect(sent.map((request) => request.url)).toEqual(['https://api.example.com/v1/thing']);
    expect(sent[0].headers.get('authorization')).toBe('Bearer id-token');
  });

  it('sends no token for nobody', async () => {
    const { client, sent } = clientOver({ token: null });

    await client.GET('/v1/thing');

    expect(sent[0].headers.has('authorization')).toBe(false);
  });

  it('sends the call without a token when Firebase cannot renew it, and the API answers it', async () => {
    const renewal = Object.assign(new Error('Firebase: Error (auth/network-request-failed).'), {
      code: 'auth/network-request-failed',
    });
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const sent: Request[] = [];
    const client = createApiClient<TestPaths>({
      config: API,
      idToken: () => Promise.reject(renewal),
      fetch: async (request) => {
        sent.push(request);
        return Response.json({ error: 'missing token' }, { status: 401 });
      },
    });

    const result = await client.GET('/v1/thing');

    expect(sent).toHaveLength(1);
    expect(sent[0].headers.has('authorization')).toBe(false);
    expect(result.response.status).toBe(401);
    expect(() => unwrap(result)).toThrow('missing token');
    expect(warned).toHaveBeenCalledWith(expect.any(String), renewal);
  });

  it('keeps the token a call brings for its player, rather than read who is signed in again', async () => {
    const idToken = vi.fn<() => Promise<string | null>>(async () => 'someone-else');
    const sent: Request[] = [];
    const client = createApiClient<TestPaths>({
      config: API,
      idToken,
      fetch: async (request) => {
        sent.push(request);
        return Response.json({ n: 1 });
      },
    });

    await client.GET('/v1/thing', { headers: { Authorization: 'Bearer token-of-u1' } });

    expect(sent[0].headers.get('authorization')).toBe('Bearer token-of-u1');
    expect(idToken).not.toHaveBeenCalled();
  });

  it('sends a call under the path the API’s address has, as VITE_API_URL gives it', async () => {
    const config = readApiConfig({ VITE_API_URL: 'https://api.example.com/game-api/' });
    const { client, sent } = clientOver({ config });

    await client.GET('/v1/thing');

    expect(sent.map((request) => request.url)).toEqual([
      'https://api.example.com/game-api/v1/thing',
    ]);
  });

  it('sends nothing when there is no API, rather than ask this site', async () => {
    const { client, sent } = clientOver({ config: { ok: false, reason: 'unset' } });

    await expect(client.GET('/v1/thing')).rejects.toThrow(/VITE_API_URL/);
    expect(sent).toEqual([]);
  });
});

describe('idTokenOf', () => {
  it('gives the token of the player asked for while they are the one signed in', async () => {
    firebase.currentUser = { uid: 'u1', getIdToken: async () => 'token-of-u1' };

    await expect(idTokenOf('u1')).resolves.toBe('token-of-u1');
  });

  it('gives none once someone else is signed in, nor with nobody', async () => {
    const getIdToken = vi.fn<() => Promise<string>>(async () => 'token-of-u2');
    firebase.currentUser = { uid: 'u2', getIdToken };

    await expect(idTokenOf('u1')).resolves.toBeNull();
    expect(getIdToken).not.toHaveBeenCalled();

    firebase.currentUser = null;
    await expect(idTokenOf('u1')).resolves.toBeNull();
  });
});

describe('unwrap', () => {
  it('throws the API’s own message for a failure it explains', () => {
    const response = new Response(null, { status: 403 });
    const error = { error: 'this sign-in has no account yet' };

    expect(() => unwrap({ error, response })).toThrow('this sign-in has no account yet');
  });

  it('throws for a failure with no body, which openapi-fetch leaves without an error', () => {
    let thrown: unknown;

    try {
      unwrap({ response: new Response(null, { status: 502 }) });
    } catch (error) {
      thrown = error;
    }

    expect(isApiError(thrown)).toBe(true);
    expect(thrown).toMatchObject({ status: 502, message: 'The videogame API answered 502.' });
  });

  it('says what the API answered when its message is blank', () => {
    const response = new Response(null, { status: 500 });

    for (const said of ['', '  ']) {
      expect(() => unwrap({ error: { error: said }, response })).toThrow(
        'The videogame API answered 500.',
      );
    }
  });

  it('is told apart from any other error', () => {
    expect(isApiError(apiError(401, undefined))).toBe(true);
    expect(isApiError(new Error('offline'))).toBe(false);
    expect(isApiError({ name: 'ApiError' })).toBe(false);
  });
});
