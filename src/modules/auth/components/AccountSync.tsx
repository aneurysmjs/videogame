import { useEffect } from 'react';
import { API_CONFIG } from '@/lib/apiConfig';
import { useAccount } from '@/modules/auth/hooks/useAccount';

/**
 * Keeps the signed-in player's account in step with the API, for the whole page: mounted once, in
 * the root, under `AuthProvider`. It shows nothing. A failed sync is logged and the game plays on,
 * as a player's: the account is what says who is an admin (`useAdminStatus`).
 */
export function AccountSync() {
  const { error } = useAccount();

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
