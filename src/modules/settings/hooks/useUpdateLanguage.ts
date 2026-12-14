import { useSyncExternalStore } from 'react';
import {
  type LanguageChoice,
  readLanguageChoice,
  saveLanguage,
  subscribeLocale,
} from '@/lib/locale';
import { type PreferenceSetting, usePreferenceSetting } from './usePreferenceSetting';

/** The language chosen, or `device`, kept in step with other tabs. `device` in the prerender. */
export function useLanguageChoice(): LanguageChoice {
  return useSyncExternalStore(subscribeLocale, readLanguageChoice, () => 'device');
}

/**
 * The language chosen, or `device`, and the one way to change it: applied at once, and kept on the
 * signed-in player's account too (`usePreferenceSetting`). The settings page and the account menu
 * both use it.
 */
export function useUpdateLanguage(): PreferenceSetting<LanguageChoice> {
  return usePreferenceSetting({
    local: useLanguageChoice(),
    keep: saveLanguage,
    changeOf: (language) => ({ language }),
    pick: (preferences) => preferences.language,
  });
}
