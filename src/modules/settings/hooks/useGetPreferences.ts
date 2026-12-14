import { queryOptions, skipToken, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { useAccount } from '@/modules/auth/hooks/useAccount';
import { getPreferences } from '@/modules/settings/infra/preferencesRepository';
import type { Preferences } from '@/modules/settings/infra/settings.types';
import { laterOf } from '@/modules/settings/lib/preferences';
import { settingsKeys } from './settingsKeys';

/**
 * The player whose settings the API keeps now, by uid, or null while it keeps none: nobody signed
 * in, a build with no API (`VITE_API_URL` unset), an account not synced yet (the API answers 403
 * until it is), or one being deleted (`accountSyncHeld`). With null, a setting is kept in this
 * browser alone.
 */
export function usePreferencesOwner(): string | null {
  const { state, accountSyncHeld } = useAuth();
  const account = useAccount();

  if (!API_CONFIG.ok || state.status !== 'signed-in' || accountSyncHeld || !account.data) {
    return null;
  }

  return state.user.uid;
}

/**
 * The settings of the player `uid`, as the API keeps them: nothing for nobody. An answer older
 * than the one kept (a read sent before a save, and answered after it) does not replace it.
 */
export function preferencesQueryOptions(uid: string | null) {
  return queryOptions({
    queryKey: settingsKeys.preferences(uid ?? ''),
    queryFn: uid
      ? async ({ client, queryKey, signal }) =>
          laterOf(client.getQueryData<Preferences>(queryKey), await getPreferences({ uid, signal }))
      : skipToken,
  });
}

/**
 * The signed-in player's settings, as the API keeps them, once their account is ready
 * (`usePreferencesOwner`). Read again whenever the page comes back into focus, so a choice made
 * on another device shows here. `PreferencesSync` keeps this browser in step with it.
 */
export function useGetPreferences(): UseQueryResult<Preferences> {
  return useQuery(preferencesQueryOptions(usePreferencesOwner()));
}
