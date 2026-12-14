import { queryOptions, skipToken, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { API_CONFIG } from '@/lib/apiConfig';
import { useAuth } from '@/modules/auth/components/AuthProvider';
import { useAccount } from '@/modules/auth/hooks/useAccount';
import { getPreferences } from '@/modules/settings/infra/preferencesRepository';
import type { Preferences } from '@/modules/settings/infra/settings.types';
import { laterOf } from '@/modules/settings/lib/preferences';
import { settingsKeys } from './settingsKeys';

/** Whose settings the API keeps, and whether they can be read yet. */
export interface PreferencesOwner {
  /**
   * The signed-in player, by uid, in a build with an API (`VITE_API_URL`), whose account is not
   * being deleted (`accountSyncHeld`). Null otherwise: a setting is then kept in this browser alone.
   */
  uid: string | null;
  /** Their account is synced, so their settings can be read: the API answers 403 until it is. */
  ready: boolean;
}

/** The player whose settings the API keeps now, if any, and whether they can be read yet. */
export function usePreferencesOwner(): PreferencesOwner {
  const { state, accountSyncHeld } = useAuth();
  const account = useAccount();

  if (!API_CONFIG.ok || state.status !== 'signed-in' || accountSyncHeld) {
    return { uid: null, ready: false };
  }

  return { uid: state.user.uid, ready: account.data !== undefined };
}

/**
 * The settings of the player `uid`, as the API keeps them: read once their account is `ready`,
 * nothing for nobody. The entry is there from the player's sign-in, so a save made before the
 * read can wait for it (`whenRead`). An answer older than the one kept (a read sent before a save,
 * and answered after it) does not replace it.
 */
export function preferencesQueryOptions({ uid, ready }: PreferencesOwner) {
  return queryOptions({
    queryKey: settingsKeys.preferences(uid ?? ''),
    queryFn:
      uid && ready
        ? async ({ client, queryKey, signal }) =>
            laterOf(
              client.getQueryData<Preferences>(queryKey),
              await getPreferences({ uid, signal }),
            )
        : skipToken,
  });
}

/**
 * The signed-in player's settings, as the API keeps them, read once their account is ready
 * (`usePreferencesOwner`), and again whenever the page comes back into focus, so a choice made on
 * another device shows here. `PreferencesSync` keeps this browser in step with it.
 */
export function useGetPreferences(): UseQueryResult<Preferences> {
  return useQuery(preferencesQueryOptions(usePreferencesOwner()));
}
