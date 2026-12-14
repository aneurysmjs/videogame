import createClient, { type Client, type Middleware } from 'openapi-fetch';
import { API_CONFIG, type ApiConfig } from '@/lib/apiConfig';

/**
 * The transport for every call to the videogame API: one typed client a module, built from that
 * module's generated types (`<module>.generated.ts`, see `scripts/generate-api-types.mts`), so the
 * path, its parameters, the body and the answer are all checked against the API's spec.
 *
 * Every request carries the signed-in player's Firebase ID token as `Authorization: Bearer …`,
 * which the API checks. The token is already in the browser (the Firebase SDK keeps it and renews
 * it), and the API mints no credential of its own, so there is nothing here an XSS could take that
 * Firebase does not already hold.
 */

/** A call the API answered with something other than a success. */
export interface ApiError extends Error {
  name: 'ApiError';
  status: number;
  /** What it answered: the API's `{ "error": "…" }`, or nothing (a gateway's 502). */
  body: unknown;
}

/** An `ApiError`, with the API's own message when it gave one (a blank one is none). */
export function apiError(status: number, body: unknown): ApiError {
  const said =
    typeof body === 'object' &&
    body !== null &&
    'error' in body &&
    typeof body.error === 'string' &&
    body.error.trim() !== ''
      ? body.error
      : null;

  return Object.assign(new Error(said ?? `The videogame API answered ${status}.`), {
    name: 'ApiError' as const,
    status,
    body,
  });
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof Error && value.name === 'ApiError';
}

/** What a call through an openapi-fetch client resolves to. */
export interface ApiResult<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/**
 * The answer's body, or an `ApiError` thrown. Decided by `response.ok`, not by whether an error
 * body was parsed: openapi-fetch leaves `error` undefined for a non-2xx with no body (a gateway's
 * 502), which would otherwise pass as a success with no data.
 */
export function unwrap<T>(result: ApiResult<T>): T {
  if (!result.response.ok) {
    throw apiError(result.response.status, result.error);
  }

  return result.data as T;
}

/** Where a request's token comes from: the signed-in player's, or none. */
export type IdTokenSource = () => Promise<string | null>;

/**
 * The signed-in player's Firebase ID token (renewed by Firebase when it is close to expiring), or
 * null. Firebase is loaded with `import()`, as `AuthProvider` loads it, so it stays out of the
 * first bundle.
 */
export async function currentIdToken(): Promise<string | null> {
  const { getFirebaseAuth } = await import('@/lib/firebase');
  const user = getFirebaseAuth().currentUser;

  return user ? user.getIdToken() : null;
}

/**
 * The ID token of the player `uid` while they are the one signed in, or null when they are not
 * (someone else signed in on the way, or nobody is): what a call made for one player sends
 * (`deleteAccount`), so it never goes out as another's. Who is signed in and the token come from
 * the one user object, so a sign-in in between cannot slip in. Firebase is loaded with `import()`,
 * as in `currentIdToken`.
 */
export async function idTokenOf(uid: string): Promise<string | null> {
  const { getFirebaseAuth } = await import('@/lib/firebase');
  const user = getFirebaseAuth().currentUser;

  return user?.uid === uid ? user.getIdToken() : null;
}

export interface CreateApiClientParams {
  /** Where the API is; the build's (`API_CONFIG`) unless a test gives another. */
  config?: ApiConfig;
  idToken?: IdTokenSource;
  /** For tests: what sends the request. */
  fetch?: (request: Request) => Promise<Response>;
}

/**
 * Where an unconfigured client builds its requests: a name that never resolves (RFC 2606's
 * `.invalid`). With no base URL at all a request's path would resolve against this site.
 * `signedRequests` refuses it before it is sent anyway.
 */
const NO_API = 'https://videogame-api.invalid';

/** A typed client for one API module's paths, sending the player's token with every request. */
export function createApiClient<Paths extends object>({
  config = API_CONFIG,
  idToken = currentIdToken,
  fetch,
}: CreateApiClientParams = {}): Client<Paths> {
  const client = createClient<Paths>({
    baseUrl: config.ok ? config.baseUrl : NO_API,
    ...(fetch && { fetch }),
  });

  client.use(signedRequests(config, idToken));

  return client;
}

/**
 * The token to send, or none when Firebase cannot renew it (offline, or the session was revoked).
 * The request then goes without one, and the API answers it: a route that needs a player says 401,
 * an `ApiError` like any other refusal, rather than every call failing with Firebase's error.
 */
async function tokenToSend(idToken: IdTokenSource): Promise<string | null> {
  try {
    return await idToken();
  } catch (error) {
    console.warn('Could not renew the ID token, so this call goes without one:', error);

    return null;
  }
}

/**
 * Adds the token to every request, and refuses to send one when there is no API: sent to this
 * site instead, any path would get the app's page and a 200 from its hosting. A request that
 * brings its own token, one player's (`idTokenOf`), keeps it: read again here, the token could be
 * someone else's who signed in meanwhile.
 */
function signedRequests(config: ApiConfig, idToken: IdTokenSource): Middleware {
  return {
    async onRequest({ request }) {
      if (!config.ok) {
        throw new Error(
          'The videogame API is not configured: set VITE_API_URL (see .env.example).',
        );
      }
      if (request.headers.has('Authorization')) {
        return request;
      }

      const token = await tokenToSend(idToken);

      if (token) {
        request.headers.set('Authorization', `Bearer ${token}`);
      }

      return request;
    },
  };
}
