import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { type AdminStatus, adminStatus } from '@/modules/auth/lib/user';
import { useAccount } from './useAccount';

/**
 * Whether the signed-in player is an admin (the editor, their saved settings, the workbench), and
 * whether that is known yet: the account's role, `pending` until the account's sync answers. A
 * build with no API has no admin (see `adminStatus`).
 *
 * While the sync is held (`accountSyncHeld`: the account is being deleted) nothing is syncing: an
 * account not read by then is not read until the hold ends, and is not waited for.
 */
export function useAdminStatus(): AdminStatus {
  const { state, accountSyncHeld } = useAuth();
  const account = useAccount();

  return adminStatus({
    user: state.status === 'signed-in' ? state.user : null,
    hasApi: API_CONFIG.ok,
    role: account.data?.role,
    syncing: account.isPending && !accountSyncHeld,
  });
}
