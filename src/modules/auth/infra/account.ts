import { isApiError, unwrap } from '@/lib/apiClient';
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

/**
 * Deletes the signed-in player's account, and everything the API keeps for it
 * (`DELETE /v1/users/accounts/me`). One already gone (a 404: an earlier try got this far, and then
 * Firebase failed) counts as deleted.
 */
export async function deleteAccount(): Promise<void> {
  try {
    unwrap(await usersApi.DELETE('/v1/users/accounts/me'));
  } catch (error) {
    if (!(isApiError(error) && error.status === 404)) {
      throw error;
    }
  }
}
