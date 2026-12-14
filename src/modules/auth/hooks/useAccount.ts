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

/** How many times a sync that failed for a reason that may pass (a 5xx, the network) is tried again. */
const SYNC_RETRIES = 2;

/**
 * A failure the API will answer the same way again (a 4xx) is not retried; a 5xx or a network
 * failure is, `SYNC_RETRIES` times. TanStack Query counts the failures so far from 0, so a sync is
 * tried `SYNC_RETRIES + 1` times in all.
 */
function retryUnlessRefused(failures: number, error: Error): boolean {
  return failures < SYNC_RETRIES && !(isApiError(error) && error.status < 500);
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
 * page; anything that needs the account reads it here, and waits for `isSuccess`, since a route
 * that acts for an account answers 403 until the account is made.
 */
export function useAccount(): UseQueryResult<Account> {
  const { state } = useAuth();

  return useQuery(accountQueryOptions(state.status === 'signed-in' ? state.user.uid : null));
}
