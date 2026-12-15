import { useMutation, useQueryClient } from '@tanstack/react-query';
import { isApiError } from '@/lib/apiClient';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { clearHandle, setHandle } from '@/modules/auth/infra/account';
import { authKeys } from './authKeys';

/**
 * Why a name was not kept: another player holds it (`taken`), the API refused it (`refused`: one of
 * its reserved names, or a shape it does not take), or it could not be sent or answered (`failed`).
 */
export type HandleRefusal = 'taken' | 'refused' | 'failed';

export interface HandleChange {
  /** Picks or changes the player's name; true once the API has kept it. */
  save: (handle: string) => Promise<boolean>;
  /** Lets go of it; true once the API has. */
  clear: () => Promise<boolean>;
  /** A change is on its way. */
  busy: boolean;
  /** Why the last change was not kept, until the next one starts (or `reset`). */
  refusal: HandleRefusal | null;
  /** Forgets the last refusal: the player is typing another name. */
  reset: () => void;
}

/** Why `error` kept a name from being kept. */
export function refusalOf(error: unknown): HandleRefusal {
  if (isApiError(error) && error.status === 409) {
    return 'taken';
  }

  return isApiError(error) && error.status === 400 ? 'refused' : 'failed';
}

/**
 * Changes the signed-in player's name on the leaderboard. The API answers with their account, which
 * becomes the one every page shows (`authKeys.account`), so the name shows at once.
 */
export function useHandle(): HandleChange {
  const { state } = useAuth();
  const queryClient = useQueryClient();
  const uid = state.status === 'signed-in' ? state.user.uid : null;
  const change = useMutation({
    mutationFn: async (handle: string | null) => {
      if (uid === null) {
        throw new Error('Nobody is signed in: no name was sent.');
      }

      const account =
        handle === null ? await clearHandle({ uid }) : await setHandle({ uid, handle });

      queryClient.setQueryData(authKeys.account(uid), account);

      return account;
    },
  });

  const run = async (handle: string | null) => {
    try {
      await change.mutateAsync(handle);

      return true;
    } catch (error) {
      if (refusalOf(error) === 'failed') {
        console.error(error);
      }

      return false;
    }
  };

  return {
    save: (handle) => run(handle),
    clear: () => run(null),
    busy: change.isPending,
    refusal: change.error ? refusalOf(change.error) : null,
    reset: change.reset,
  };
}
