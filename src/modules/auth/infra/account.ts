import { idTokenOf, isApiError, unwrap } from '@/lib/apiClient';
import { usersApi } from '@/modules/auth/infra/users.api';
import type { Account } from '@/modules/auth/infra/users.types';

export interface SyncAccountParams {
  /** Who the page thinks is signed in. */
  uid: string;
  signal?: AbortSignal;
}

/**
 * Makes the signed-in player's account, or brings it up to date from their ID token
 * (`PUT /v1/users/accounts/me`, which the API answers the same however often it is called). An
 * answer about anyone other than `uid` is refused, not kept as theirs: the player signed out and
 * someone else in while it was on its way.
 */
export async function syncAccount({ uid, signal }: SyncAccountParams): Promise<Account> {
  const account = unwrap(await usersApi.PUT('/v1/users/accounts/me', { signal }));

  if (account.firebase_uid !== uid) {
    throw new Error('The account synced is not the signed-in player’s: they changed on the way.');
  }

  return account;
}

export interface SetHandleParams {
  /** The player who picks it, who must still be the one signed in. */
  uid: string;
  /** The name, as `parseHandle` gives it. */
  handle: string;
}

/**
 * Picks or changes the name the player `uid` is shown by on the leaderboard
 * (`PUT /v1/users/accounts/me/handle`), and gives their account as the API keeps it now. Sent with
 * their token alone (`idTokenOf`), so a name is never given to someone who signed in on the way. The
 * API answers 409 for a name another player holds, in any case, and 400 for one it refuses.
 */
export async function setHandle({ uid, handle }: SetHandleParams): Promise<Account> {
  const token = await handleTokenOf(uid);

  return unwrap(
    await usersApi.PUT('/v1/users/accounts/me/handle', {
      headers: { Authorization: `Bearer ${token}` },
      body: { handle },
    }),
  );
}

export interface ClearHandleParams {
  /** The player who lets go of their name, who must still be the one signed in. */
  uid: string;
}

/**
 * Lets go of the player's name (`DELETE /v1/users/accounts/me/handle`): they show as anonymous, and
 * anyone may take it. Gives their account as the API keeps it now.
 */
export async function clearHandle({ uid }: ClearHandleParams): Promise<Account> {
  const token = await handleTokenOf(uid);

  return unwrap(
    await usersApi.DELETE('/v1/users/accounts/me/handle', {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
}

/** `uid`'s token, or a failure that says nothing was sent: someone else is signed in now. */
async function handleTokenOf(uid: string): Promise<string> {
  const token = await idTokenOf(uid);

  if (token === null) {
    throw new Error('The player who asked is not the one signed in now: their name was not sent.');
  }

  return token;
}

export interface DeleteAccountParams {
  /** The player whose account it is: who asked, and who must still be the one signed in. */
  uid: string;
}

/**
 * Deletes the account of the player `uid`, and everything the API keeps for it
 * (`DELETE /v1/users/accounts/me`), sent with their token alone (`idTokenOf`). Nothing is sent once
 * someone else is signed in: `/me` would be theirs. One already gone (the API's own 404, its
 * `{ "error": "…" }` and nothing else: an earlier try got this far, and then Firebase failed, or
 * its answer was lost) counts as deleted. Any other 404 is not the API's: a proxy's, or a path it
 * does not have (a wrong `VITE_API_URL`), which never reached it, and is thrown like any other
 * failure.
 */
export async function deleteAccount({ uid }: DeleteAccountParams): Promise<void> {
  const token = await tokenToDeleteWith(uid);

  try {
    unwrap(
      await usersApi.DELETE('/v1/users/accounts/me', {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
  } catch (error) {
    if (!(isApiError(error) && error.status === 404 && saidByTheApi(error.body))) {
      throw error;
    }
  }
}

/** The name of a delete's failure before it was sent. */
const NOT_SENT = 'DeleteNotSent';

/**
 * A failure that says a delete was not sent, so nothing was deleted (`deletedNothing`): its
 * `message` says why.
 */
export function notSent(message: string, cause?: unknown): Error {
  return Object.assign(new Error(message, { cause }), { name: NOT_SENT });
}

/** `uid`'s token, or a failure that says the delete was not sent: nothing was deleted. */
async function tokenToDeleteWith(uid: string): Promise<string> {
  let token: string | null;

  try {
    token = await idTokenOf(uid);
  } catch (cause) {
    throw notSent('Firebase gave no token: the delete was not sent.', cause);
  }
  if (token === null) {
    throw notSent('The player who asked is not the one signed in now: the delete was not sent.');
  }

  return token;
}

/**
 * Whether a `deleteAccount` that failed surely deleted nothing: it was not sent, the API itself
 * answered no (its `{ "error": "…" }`, a 4xx or a 5xx: a transaction it had open is rolled back),
 * or a 4xx came from in front of it. A proxy answers a 4xx (no such path, too large, too many, a
 * firewall's no) before it passes the request on, so the API never saw it. With no answer at all
 * (the connection lost on the way back), or a gateway's 5xx (a 502 or a 504 comes after it passed
 * the request on), the API may have deleted the account before the answer was lost.
 */
export function deletedNothing(error: unknown): boolean {
  if (isApiError(error)) {
    return error.status < 500 || saidByTheApi(error.body);
  }

  return error instanceof Error && error.name === NOT_SENT;
}

/**
 * The API's own answer to a failure: its `ErrorResponse`, `{ "error": "…" }` and nothing else. A
 * framework's or a gateway's may have an `error` too, beside other keys (Fastify's 404 has a
 * `message` and a `statusCode`, Spring's a `status` and a `path`), and is not the API's. A body
 * cannot prove where it came from: one that is exactly the API's, from a server that also lets this
 * site read its answers (CORS), would pass.
 */
function saidByTheApi(body: unknown): boolean {
  return (
    typeof body === 'object' &&
    body !== null &&
    Object.keys(body).length === 1 &&
    'error' in body &&
    typeof body.error === 'string'
  );
}
