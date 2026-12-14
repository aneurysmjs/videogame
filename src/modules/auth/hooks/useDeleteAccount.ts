import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { deleteAccount } from '@/modules/auth/infra/account';
import { signInErrorMessage } from '@/modules/auth/lib/user';
import { authKeys } from './authKeys';

/** How far a deletion got: everything, or the account but not the Firebase user. */
type Deleted = 'everything' | 'account';

export interface DeleteAccount {
  /** Deletes the signed-in player's account. Call it straight from a click: it opens a popup. */
  run: () => Promise<void>;
  /** Google's check is open, or the deletion is under way. */
  busy: boolean;
}

/**
 * Deletes the signed-in player's account, in the one order that leaves nothing behind:
 *
 * 1. Google asks who this is, in a popup: Firebase deletes a user only after a recent sign-in, and
 *    nothing is deleted before it has said yes. Closing it is the player's choice, and says nothing.
 * 2. The API deletes the account and everything it keeps for it (a build with no API has none).
 * 3. Firebase deletes the user, which signs them out. If that fails, they are signed out anyway: a
 *    later sign-in makes a new, empty account, and deleting it again finishes the job.
 *
 * No account is synced from 2 on (`useAccount` waits while this runs), or a sync could make it
 * again before 3. Each way it can end is told in a toast.
 */
export function useDeleteAccount(): DeleteAccount {
  const { t } = useTranslation();
  const { reauthenticate, deleteUser, signOut } = useAuth();
  const queryClient = useQueryClient();
  const [checking, setChecking] = useState(false);
  const deletion = useMutation({
    mutationKey: authKeys.deleteAccount(),
    mutationFn: async (): Promise<Deleted> => {
      if (API_CONFIG.ok) {
        await deleteAccount();
      }

      try {
        await deleteUser();
        return 'everything';
      } catch (error) {
        console.error(error);
        await signOut();
        return 'account';
      }
    },
    // The deletion still counts as running here, so no sync starts for the account being dropped.
    onSuccess: () => queryClient.removeQueries({ queryKey: authKeys.accounts() }),
  });

  const run = async () => {
    setChecking(true);

    try {
      await reauthenticate();
    } catch (error) {
      const message = signInErrorMessage((error as { code?: string }).code);

      if (message) {
        toast.error(t(message));
      }
      return;
    } finally {
      setChecking(false);
    }

    try {
      const deleted = await deletion.mutateAsync();

      if (deleted === 'everything') {
        toast.success(t('auth.delete.done'));
      } else {
        toast.warning(t('auth.delete.signed_out'));
      }
    } catch (error) {
      console.error(error);
      toast.error(t('auth.delete.failed'));
    }
  };

  return { run, busy: checking || deletion.isPending };
}
