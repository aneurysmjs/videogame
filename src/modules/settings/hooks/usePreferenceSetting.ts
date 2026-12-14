import { type MutationStatus, useQueryClient } from '@tanstack/react-query';
import { readLanguageChoice } from '@/lib/locale';
import { readTheme } from '@/lib/theme';
import type { Preferences, PreferencesChange } from '@/modules/settings/infra/settings.types';
import { choicesToSendUp, isSaved } from '@/modules/settings/lib/preferences';
import { settingsKeys } from './settingsKeys';
import { usePreferencesOwner } from './useGetPreferences';
import { type SavePreferencesParams, useSavePreferences, wasAbandoned } from './useSavePreferences';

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
  /** This browser's value before the first of this setting's picks still being saved. */
  before: Value;
}

/**
 * One setting, kept in this browser and, for a signed-in player with an API, on their account:
 *
 * - A value is applied here at once (localStorage, which redraws the page), then saved on the
 *   account, with that setting alone. A value picked before the account's settings have been read
 *   (just signed in, or on a page just opened) waits for the read, showing as being saved, and is
 *   then sent: the read does not undo it.
 * - While the account has nothing saved yet, a save carries the browser's other choices with it
 *   (`choicesToSendUp`), so the first save does not leave them behind.
 * - A save that fails, the read it waited for included, puts the value back. On an account with a
 *   saved set, the account's: at once, or, while another save is still on its way, once every
 *   save is in, as `PreferencesSync` then writes the saved set here (so a later pick is not undone
 *   while it saves). With none (nothing read, or nothing saved yet), this browser's from before
 *   the pick, at once: nothing else would put it back. A save abandoned as its player went
 *   (`wasAbandoned`) leaves the pick here, and says nothing.
 */
export function usePreferenceSetting<Value extends string>({
  local,
  keep,
  changeOf,
  pick,
}: PreferenceSettingParams<Value>): PreferenceSetting<Value> {
  const owner = usePreferencesOwner();
  const queryClient = useQueryClient();
  const save = useSavePreferences<SaveSettingParams<Value>>((error, { uid, before }) => {
    if (wasAbandoned(error)) {
      return;
    }

    const kept = queryClient.getQueryData<Preferences>(settingsKeys.preferences(uid));

    if (!kept || !isSaved(kept)) {
      keep(before);

      return;
    }

    // This failed save still counts as on its way: any other is what the 1 is beyond.
    if (queryClient.isMutating({ mutationKey: settingsKeys.savePreferences() }) === 1) {
      keep(pick(kept));
    }
  });

  const set = (value: Value) => {
    const before = save.isPending ? save.variables.before : local;

    keep(value);

    if (owner.uid === null) {
      return;
    }

    save.mutate({
      uid: owner.uid,
      value,
      before,
      change: (current) => ({
        ...(isSaved(current)
          ? null
          : choicesToSendUp({ theme: readTheme(), language: readLanguageChoice() })),
        ...changeOf(value),
      }),
    });
  };

  return {
    value: save.isPending ? save.variables.value : local,
    set,
    status: save.isError && wasAbandoned(save.error) ? 'idle' : save.status,
  };
}
