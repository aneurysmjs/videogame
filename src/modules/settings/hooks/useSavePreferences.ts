import {
  type QueryClient,
  useMutation,
  useQueryClient,
  type UseMutationResult,
} from '@tanstack/react-query';
import { authKeys } from '@/modules/auth/hooks/authKeys';
import { updatePreferences } from '@/modules/settings/infra/preferencesRepository';
import type { Preferences, PreferencesChange } from '@/modules/settings/infra/settings.types';
import { laterOf } from '@/modules/settings/lib/preferences';
import { settingsKeys } from './settingsKeys';
import { preferencesQueryOptions } from './useGetPreferences';

export interface SavePreferencesParams {
  /** The player whose settings they are. */
  uid: string;
  /** The change to save, given the account's settings as read: a save waits for them. */
  change: (current: Preferences) => PreferencesChange;
}

/** The one queue every save of a player's settings waits its turn in (`useSavePreferences`). */
const SAVES_IN_TURN = 'settings.save-preferences';

/**
 * Saves a change of a player's settings, and keeps the API's answer as their settings: the whole
 * set as it now stands, unless an answer to a later save is already kept (`laterOf`).
 *
 * - A save made before the account's settings were read waits for that read (`whenRead`): what it
 *   sends depends on it, and the read must not land after it and undo it.
 * - Once they have been read, a read on its way is called off: sent before the save, it could
 *   answer with the set from before it, after it.
 * - Saves run one at a time, in the order they were made (`scope`), so the API applies them in
 *   that order: two sent at once (two picks made before the read) could be applied the other way
 *   round, and the earlier pick kept. One waiting its turn counts as on its way.
 * - Every save shares one key, so `PreferencesSync` knows while one is on its way.
 * - `onFailure` is told why a save failed, and what it was for.
 */
export function useSavePreferences<Variables extends SavePreferencesParams>(
  onFailure?: (error: Error, variables: Variables) => void,
): UseMutationResult<Preferences, Error, Variables> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: settingsKeys.savePreferences(),
    scope: { id: SAVES_IN_TURN },
    mutationFn: async ({ uid, change }: Variables) => {
      const current = await whenRead(queryClient, uid);

      return updatePreferences({ uid, change: change(current) });
    },
    onMutate: async ({ uid }) => {
      if (queryClient.getQueryData(settingsKeys.preferences(uid))) {
        await queryClient.cancelQueries({ queryKey: settingsKeys.preferences(uid) });
      }
    },
    onSuccess: (saved, { uid }) => {
      queryClient.setQueryData<Preferences>(settingsKeys.preferences(uid), (kept) =>
        laterOf(kept, saved),
      );
    },
    onError: (error, variables) => onFailure?.(error, variables),
  });
}

/**
 * How long a save waits for the player's settings to be read before it gives up: the account's
 * sync and the read, each tried again, take far less, even on a slow connection.
 */
export const READ_WAIT = 30 * 1000;

/** The name of a save's failure when its player went (`wasAbandoned`). */
const ABANDONED = 'SaveAbandoned';

/**
 * Whether a save failed because its player went while it waited: they signed out, someone else
 * in, or their account is being deleted. Nothing was sent, and what they picked stays in this
 * browser, as any pick made signed out does.
 */
export function wasAbandoned(error: unknown): boolean {
  return error instanceof Error && error.name === ABANDONED;
}

/**
 * The settings of the player `uid` as their account keeps them, once read: at once if they have
 * been; else when `PreferencesSync`'s read answers (it waits for the account's sync); and if the
 * last read failed, from a read made now, once. Fails if the read or the account's first sync
 * fails, after `READ_WAIT`, or as abandoned (`wasAbandoned`) when the player's entry is dropped
 * (`PreferencesSync` drops it as they go).
 */
export function whenRead(queryClient: QueryClient, uid: string): Promise<Preferences> {
  const read = queryClient.getQueryState<Preferences>(settingsKeys.preferences(uid));

  if (read?.data !== undefined) {
    return Promise.resolve(read.data);
  }
  if (read?.status === 'error' && read.fetchStatus === 'idle') {
    // It was read once, so the account is ready: no need to wait for it.
    return queryClient.fetchQuery(preferencesQueryOptions({ uid, ready: true }));
  }

  return readAnswered(queryClient, uid);
}

/** `whenRead` for a read not yet answered, or not yet started: told by the query cache. */
function readAnswered(queryClient: QueryClient, uid: string): Promise<Preferences> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => finish(new Error('The player’s settings were not read in time: nothing was saved.')),
      READ_WAIT,
    );
    const stop = queryClient.getQueryCache().subscribe(look);

    function finish(outcome: Preferences | Error) {
      clearTimeout(timer);
      stop();
      if (outcome instanceof Error) {
        reject(outcome);
      } else {
        resolve(outcome);
      }
    }

    function look() {
      const read = queryClient.getQueryState<Preferences>(settingsKeys.preferences(uid));
      const account = queryClient.getQueryState(authKeys.account(uid));

      if (!read) {
        finish(
          Object.assign(new Error('The player went: their settings were not saved.'), {
            name: ABANDONED,
          }),
        );
      } else if (read.data !== undefined) {
        finish(read.data);
      } else if (read.status === 'error' && read.fetchStatus === 'idle') {
        finish(read.error ?? new Error('The player’s settings could not be read.'));
      } else if (
        account?.data === undefined &&
        account?.status === 'error' &&
        account.fetchStatus === 'idle'
      ) {
        // The account never synced, so there is no read coming.
        finish(account.error ?? new Error('The player’s account could not be synced.'));
      }
    }

    look();
  });
}
