import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { deleteAccount, deletedNothing, notSent } from '@/modules/auth/infra/account';
import { signInErrorMessage } from '@/modules/auth/lib/user';
import { authKeys } from './authKeys';

/**
 * How a deletion ended: everything deleted; the account but not the Firebase user, and the player
 * signed out; or the account alone, with the player still signed in, as signing out failed too.
 */
type Deleted = 'everything' | 'signed-out' | 'still-signed-in';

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
 * 2. The account's sync is held (`holdAccountSync`), and a sync already on its way is waited for:
 *    its PUT could reach the API after the DELETE and make the account again. One with no answer
 *    after `SYNC_WAIT` fails the deletion with nothing sent: cancelling it would not unsend it.
 * 3. The API deletes the account and everything it keeps for it (a build with no API has none).
 * 4. Firebase deletes the user, which signs them out. If that fails, they are signed out: a later
 *    sign-in makes a new, empty account, and deleting it again finishes the job.
 *
 * Steps 3 and 4 act for the player who clicked (`uid`) and nobody else: someone who signed in on
 * the way has nothing deleted, and is not signed out.
 *
 * The hold is released only if nothing was surely deleted (`deletedNothing`). With no answer
 * from the API, it may have been, so the hold stays as if it was; trying again finishes the job
 * (an account already gone counts as deleted). Otherwise it lasts until the player is signed out,
 * even if signing out fails too. Each way it can end is told in a toast.
 */
export function useDeleteAccount(): DeleteAccount {
  const { t } = useTranslation();
  const { state, reauthenticate, deleteUser, signOut, holdAccountSync } = useAuth();
  const queryClient = useQueryClient();
  const [checking, setChecking] = useState(false);
  const deletion = useMutation({
    mutationKey: authKeys.deleteAccount(),
    mutationFn: async (uid: string): Promise<Deleted> => {
      if (API_CONFIG.ok) {
        holdAccountSync(uid);
        try {
          await noSyncOnItsWay(queryClient, uid);
          await deleteAccount({ uid });
        } catch (error) {
          // Nothing was deleted: the account syncs as before. Unless it may have been.
          if (deletedNothing(error)) {
            holdAccountSync(null);
          }
          throw error;
        }
        // Still shown, never synced while held, and synced afresh at the next sign-in.
        await queryClient.invalidateQueries({
          queryKey: authKeys.account(uid),
          exact: true,
          refetchType: 'none',
        });
      }

      try {
        await deleteUser(uid);
        return 'everything';
      } catch (error) {
        console.error(error);
        // Someone else signed in on the way: the player who asked is out, and they stay in.
        if ((error as { code?: string }).code === 'auth/user-mismatch') {
          return 'signed-out';
        }
        return (await signOut()) ? 'signed-out' : 'still-signed-in';
      }
    },
    onSuccess: (deleted, uid) => {
      // Signed out, nothing shows it any more. Still signed in, it stays shown, as it was.
      if (deleted !== 'still-signed-in') {
        queryClient.removeQueries({ queryKey: authKeys.account(uid), exact: true });
      }
    },
  });

  const run = async () => {
    if (state.status !== 'signed-in') {
      return;
    }

    const { uid } = state.user;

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
      const deleted = await deletion.mutateAsync(uid);

      if (deleted === 'everything') {
        toast.success(t('auth.delete.done'));
      } else if (deleted === 'signed-out') {
        toast.warning(t('auth.delete.signed_out'));
      } else {
        toast.warning(t('auth.delete.still_signed_in'));
      }
    } catch (error) {
      console.error(error);
      toast.error(t(deletedNothing(error) ? 'auth.delete.failed' : 'auth.delete.unsure'));
    }
  };

  return { run, busy: checking || deletion.isPending };
}

/**
 * How long a deletion waits for a sync on its way to answer: its three tries (`SYNC_RETRIES` and
 * the first), each answered within the API's own limit (15 s) if it got there, and the pauses
 * between them. A request that has not answered by then may never.
 */
export const SYNC_WAIT = 60 * 1000;

/**
 * Resolves once no sync of `uid`'s account can reach the API: the hold is in force (no observer of
 * the account is enabled any more), and no request is on its way. One waiting to be sent (paused,
 * offline) is then dropped. Rejects, as not sent (`notSent`), when one is still on its way after
 * `SYNC_WAIT`.
 */
async function noSyncOnItsWay(queryClient: QueryClient, uid: string): Promise<void> {
  const queryKey = authKeys.account(uid);
  const cache = queryClient.getQueryCache();
  const settled = () => {
    const query = cache.find({ queryKey, exact: true });

    return !query || (!query.isActive() && query.state.fetchStatus !== 'fetching');
  };

  if (!settled()) {
    await new Promise<void>((resolve, reject) => {
      const unsubscribe = cache.subscribe(() => {
        if (settled()) {
          clearTimeout(giveUp);
          unsubscribe();
          resolve();
        }
      });
      const giveUp = setTimeout(() => {
        unsubscribe();
        reject(notSent('A sync of the account never answered: the delete was not sent.'));
      }, SYNC_WAIT);
    });
  }
  await queryClient.cancelQueries({ queryKey, exact: true });
}
