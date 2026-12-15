import { queryOptions, skipToken, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { isApiError } from '@/lib/apiClient';
import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { syncAccount } from '@/modules/auth/infra/account';
import type { Account } from '@/modules/auth/infra/users.types';
import { authKeys } from './authKeys';

/**
 * How often a signed-in player's account is synced again: a little under the hour an ID token
 * lasts, so a new name or photo reaches the API as Firebase renews the token, without a sign-in.
 */
export const ACCOUNT_SYNC_EVERY = 55 * 60 * 1000;

/** How many times a sync that failed for a reason that may pass is tried again. */
const SYNC_RETRIES = 2;

/** The 4xx that may pass, which a sync is tried again after (`retryUnlessRefused`). */
const MAY_PASS: ReadonlySet<number> = new Set([401, 408, 429]);

/**
 * A failure the API will answer the same way again (a 4xx) is not retried. A 5xx, a network
 * failure and a 4xx that may pass (`MAY_PASS`) are, `SYNC_RETRIES` times: a 401 is what a token
 * Firebase could not renew for a moment gets (the call then goes without one), and each try asks
 * Firebase for the token again; a 408 (too slow) and a 429 (too many) say to try later. The API
 * sends a 429 when the player's address has sent too many requests just now; a 408 comes from
 * whatever is in front of it. TanStack Query counts the failures so
 * far from 0, so a sync is tried `SYNC_RETRIES + 1` times in all.
 */
function retryUnlessRefused(failures: number, error: Error): boolean {
  const refused = isApiError(error) && error.status < 500 && !MAY_PASS.has(error.status);

  return failures < SYNC_RETRIES && !refused;
}

/**
 * The account of the player `uid`, synced with the API: nothing for nobody, nor for a build with no
 * API (`VITE_API_URL` unset).
 */
export function accountQueryOptions(uid: string | null) {
  return queryOptions({
    queryKey: authKeys.account(uid ?? ''),
    queryFn: uid && API_CONFIG.ok ? ({ signal }) => syncAccount({ uid, signal }) : skipToken,
    staleTime: ACCOUNT_SYNC_EVERY,
    refetchInterval: ACCOUNT_SYNC_EVERY,
    refetchOnWindowFocus: false,
    retry: retryUnlessRefused,
  });
}

/**
 * The signed-in player's account, as the API keeps it. `AccountSync` keeps it in step for the whole
 * page; anything that needs the account reads it here, and waits for its `data`, since a route
 * that acts for an account answers 403 until the account is made. Not for `isSuccess`: a re-sync
 * that failed (the API out for a moment, an hour on) turns it false and leaves `data` as it was,
 * the account the API keeps.
 *
 * Nothing is synced while the sync is held (`accountSyncHeld`, while `useDeleteAccount` deletes the
 * account): a sync after the API's delete would make the account again. The account read before
 * stays, so nothing that shows it changes while the deletion runs; one never read stays unread,
 * and pending, until the hold ends (`useAdminStatus` does not wait for it).
 */
export function useAccount(): UseQueryResult<Account> {
  const { state, accountSyncHeld } = useAuth();

  return useQuery({
    ...accountQueryOptions(state.status === 'signed-in' ? state.user.uid : null),
    enabled: !accountSyncHeld,
  });
}
