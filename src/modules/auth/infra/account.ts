import { unwrap } from '@/lib/apiClient';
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
