import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { authKeys } from '@/modules/auth/hooks/authKeys';
import { useAccount } from '@/modules/auth/hooks/useAccount';

/**
 * Keeps the signed-in player's account in step with the API, for the whole page: mounted once, in
 * the root, under `AuthProvider`. It shows nothing. A failed sync is logged and the game plays on,
 * as a player's: the account is what says who is an admin (`useAdminStatus`).
 *
 * Every sign-in syncs, however soon after the player signed out: as they go, their account is
 * marked stale, not refetched (it stays fresh for `ACCOUNT_SYNC_EVERY`, and is kept a while), so
 * the next sign-in shows it at once and syncs it.
 */
export function AccountSync() {
  const { error } = useAccount();
  const { state } = useAuth();
  const queryClient = useQueryClient();
  const uid = state.status === 'signed-in' ? state.user.uid : null;

  useEffect(() => {
    if (uid === null) {
      return;
    }

    return () => {
      void queryClient.invalidateQueries({
        queryKey: authKeys.account(uid),
        exact: true,
        refetchType: 'none',
      });
    };
  }, [uid, queryClient]);

  useEffect(() => {
    if (!API_CONFIG.ok && API_CONFIG.reason === 'invalid') {
      console.error('VITE_API_URL is not an http(s) URL: the videogame API is not called.');
    }
  }, []);

  useEffect(() => {
    if (error) {
      console.warn('Could not sync the account with the videogame API.', error);
    }
  }, [error]);

  return null;
}
