import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { useAdminStatus } from '@/modules/auth/hooks/useAdminStatus';

/**
 * The admin whose tuning draft the API keeps now, by uid: signed in, in a build with an API
 * (`VITE_API_URL`), an admin by their account's role (so their account is synced: the API answers
 * 403 before, and to a player), and not being deleted (`accountSyncHeld`). Null otherwise: the
 * draft is then kept in this browser alone, as it was before there was an API.
 */
export function useTuningDraftOwner(): string | null {
  const { state, accountSyncHeld } = useAuth();
  const { isAdmin } = useAdminStatus();

  return API_CONFIG.ok && state.status === 'signed-in' && !accountSyncHeld && isAdmin
    ? state.user.uid
    : null;
}
