import { idTokenOf, unwrap } from '@/lib/apiClient';
import { settingsApi } from '@/modules/settings/infra/settings.api';
import type { Preferences, PreferencesChange } from '@/modules/settings/infra/settings.types';

// The one place that talks to the API about a player's settings. Each call is made for one player
// (`uid`) and sends their token alone (`idTokenOf`): a call on its way when they signed out and
// someone else in is not sent, so one player's settings are never read or saved as another's.

export interface GetPreferencesParams {
  /** The player whose settings they are, who must still be the one signed in. */
  uid: string;
  signal?: AbortSignal;
}

/** The player's settings (`GET /v1/settings/preferences`): the defaults while they saved none. */
export async function getPreferences({ uid, signal }: GetPreferencesParams): Promise<Preferences> {
  const headers = await signedBy(uid);

  return unwrap(await settingsApi.GET('/v1/settings/preferences', { headers, signal }));
}

export interface UpdatePreferencesParams {
  /** The player whose settings they are, who must still be the one signed in. */
  uid: string;
  change: PreferencesChange;
}

/**
 * Saves a change of the player's settings (`PATCH /v1/settings/preferences`), and gives the whole
 * set as it now stands. A setting left out of `change` stays as it is.
 */
export async function updatePreferences({
  uid,
  change,
}: UpdatePreferencesParams): Promise<Preferences> {
  const headers = await signedBy(uid);

  return unwrap(await settingsApi.PATCH('/v1/settings/preferences', { headers, body: change }));
}

/** The header that signs a call as `uid`, or a failure when they are no longer the one signed in. */
async function signedBy(uid: string): Promise<Record<string, string>> {
  const token = await idTokenOf(uid);

  if (token === null) {
    throw new Error('The player is no longer the one signed in: their settings were not sent for.');
  }

  return { Authorization: `Bearer ${token}` };
}
