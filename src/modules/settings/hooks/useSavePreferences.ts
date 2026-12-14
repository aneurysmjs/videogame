import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { updatePreferences } from '@/modules/settings/infra/preferencesRepository';
import type { Preferences, PreferencesChange } from '@/modules/settings/infra/settings.types';
import { laterOf } from '@/modules/settings/lib/preferences';
import { settingsKeys } from './settingsKeys';

export interface SavePreferencesParams {
  /** The player whose settings they are. */
  uid: string;
  change: PreferencesChange;
}

/**
 * Saves a change of a player's settings, and keeps the API's answer as their settings: the whole
 * set as it now stands, unless an answer to a later save is already kept (`laterOf`). A read on
 * its way is called off first: sent before the save, it could answer with the set from before it,
 * after it. Every save shares one key, so `PreferencesSync` knows while one is on its way.
 * `onFailure` is told what a save that failed was for.
 */
export function useSavePreferences<Variables extends SavePreferencesParams>(
  onFailure?: (variables: Variables) => void,
): UseMutationResult<Preferences, Error, Variables> {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: settingsKeys.savePreferences(),
    mutationFn: ({ uid, change }: Variables) => updatePreferences({ uid, change }),
    onMutate: ({ uid }) => queryClient.cancelQueries({ queryKey: settingsKeys.preferences(uid) }),
    onSuccess: (saved, { uid }) => {
      queryClient.setQueryData<Preferences>(settingsKeys.preferences(uid), (kept) =>
        laterOf(kept, saved),
      );
    },
    onError: (_error, variables) => onFailure?.(variables),
  });
}
