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

export interface DeleteAccountParams {
  /** The player whose account it is: who asked, and who must still be the one signed in. */
  uid: string;
}

/**
 * Deletes the account of the player `uid`, and everything the API keeps for it
 * (`DELETE /v1/users/accounts/me`), sent with their token alone (`idTokenOf`). Nothing is sent once
 * someone else is signed in: `/me` would be theirs. One already gone (a 404: an earlier try got
 * this far, and then Firebase failed, or its answer was lost) counts as deleted.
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
    if (!(isApiError(error) && error.status === 404)) {
      throw error;
    }
  }
}

/** The name of a delete's failure before it was sent. */
const NOT_SENT = 'DeleteNotSent';

/** `uid`'s token, or a failure that says the delete was not sent: nothing was deleted. */
async function tokenToDeleteWith(uid: string): Promise<string> {
  let token: string | null;

  try {
    token = await idTokenOf(uid);
  } catch (cause) {
    throw Object.assign(new Error('Firebase gave no token: the delete was not sent.', { cause }), {
      name: NOT_SENT,
    });
  }
  if (token === null) {
    throw Object.assign(
      new Error('The player who asked is not the one signed in now: the delete was not sent.'),
      { name: NOT_SENT },
    );
  }

  return token;
}

/**
 * Whether a `deleteAccount` that failed surely deleted nothing: it was not sent, or the API itself
 * answered no (a 4xx, or a 5xx with its own `{ "error": "…" }`). With no answer at all (the
 * connection lost on the way back) or a gateway's 5xx in front of it, the API may have deleted the
 * account before the answer was lost.
 */
export function deletedNothing(error: unknown): boolean {
  if (isApiError(error)) {
    return error.status < 500 || saidByTheApi(error.body);
  }

  return error instanceof Error && error.name === NOT_SENT;
}

/** The API's own answer to a failure, `{ "error": "…" }`, not a gateway's. */
function saidByTheApi(body: unknown): boolean {
  return (
    typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
  );
}
