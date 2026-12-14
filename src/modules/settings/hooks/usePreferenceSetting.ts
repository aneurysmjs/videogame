import { type MutationStatus, useQueryClient } from '@tanstack/react-query';
import { readLanguageChoice } from '@/lib/locale';
import { readTheme } from '@/lib/theme';
import type { Preferences, PreferencesChange } from '@/modules/settings/infra/settings.types';
import { choicesToSendUp, isSaved } from '@/modules/settings/lib/preferences';
import { settingsKeys } from './settingsKeys';
import { usePreferencesOwner } from './useGetPreferences';
import { type SavePreferencesParams, useSavePreferences } from './useSavePreferences';

/** One setting, as a control shows it and changes it. */
export interface PreferenceSetting<Value extends string> {
  /** What to show: the value being saved while a save is on its way, else the one kept here. */
  value: Value;
  /** Applies a value at once, then saves it on the player's account, when there is one to save on. */
  set: (value: Value) => void;
  /**
   * How saving it on the account went, for `SaveStatus`: `idle` until it is saved, and always
   * where it is kept in this browser alone.
   */
  status: MutationStatus;
}

/** How one setting is read, kept and saved. */
export interface PreferenceSettingParams<Value extends string> {
  /** The value this browser holds now. */
  local: Value;
  /** Keeps a value in this browser, which redraws the page. */
  keep: (value: Value) => void;
  /** The change that saves a value on the account. */
  changeOf: (value: Value) => PreferencesChange;
  /** The value in a set the API answered. */
  pick: (preferences: Preferences) => Value;
}

interface SaveSettingParams<Value> extends SavePreferencesParams {
  value: Value;
}

/**
 * One setting, kept in this browser and, for a signed-in player with an API, on their account:
 *
 * - A value is applied here at once (localStorage, which redraws the page), then saved on the
 *   account. Only once the account's settings have been read: before that, the first read decides
 *   (`PreferencesSync`), and a value picked meanwhile is kept here alone.
 * - While the account has nothing saved yet, a save carries the browser's other choices with it
 *   (`choicesToSendUp`), so the first save does not leave them behind.
 * - A save that fails puts back the account's value, unless another save is still on its way: its
 *   answer decides.
 */
export function usePreferenceSetting<Value extends string>({
  local,
  keep,
  changeOf,
  pick,
}: PreferenceSettingParams<Value>): PreferenceSetting<Value> {
  const owner = usePreferencesOwner();
  const queryClient = useQueryClient();
  const save = useSavePreferences<SaveSettingParams<Value>>(({ uid }) => {
    const kept = queryClient.getQueryData<Preferences>(settingsKeys.preferences(uid));
    // This failed save still counts as on its way: any other is what the 1 is beyond.
    const othersOnTheirWay =
      queryClient.isMutating({ mutationKey: settingsKeys.savePreferences() }) > 1;

    if (kept && !othersOnTheirWay) {
      keep(pick(kept));
    }
  });

  const set = (value: Value) => {
    keep(value);

    if (owner === null) {
      return;
    }

    const kept = queryClient.getQueryData<Preferences>(settingsKeys.preferences(owner));

    if (!kept) {
      return;
    }

    const others = isSaved(kept)
      ? null
      : choicesToSendUp({ theme: readTheme(), language: readLanguageChoice() });

    save.mutate({ uid: owner, value, change: { ...others, ...changeOf(value) } });
  };

  return {
    value: save.isPending ? save.variables.value : local,
    set,
    status: save.status,
  };
}
