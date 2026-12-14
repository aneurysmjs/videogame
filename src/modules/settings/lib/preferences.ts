import type { LanguageChoice } from '@/lib/locale';
import type { Theme } from '@/lib/theme';
import type { Preferences, PreferencesChange } from '../infra/settings.types';

/** The theme and language this browser holds. */
export interface LocalChoices {
  theme: Theme;
  language: LanguageChoice;
}

/**
 * What goes up to an account that has saved nothing yet, on the player's first sign-in: the
 * choices this browser holds, and only those. The defaults, `system` and `device`, are no choice,
 * so a browser that holds none sends nothing, and the account stays unsaved for the next browser
 * to fill.
 */
export function choicesToSendUp({ theme, language }: LocalChoices): PreferencesChange | null {
  const change: PreferencesChange = {
    ...(theme !== 'system' && { theme }),
    ...(language !== 'device' && { language }),
  };

  return Object.keys(change).length > 0 ? change : null;
}

/** Whether the account has a saved set, which wins over the browser's (even `system` and `device`). */
export function isSaved(preferences: Preferences): boolean {
  return preferences.updated_at !== null;
}

/**
 * The later of two answers about one player's settings: the one a save made last. Two saves'
 * answers may come back in another order than they were sent, and the earlier one must not
 * replace the later. An equal time is the same set, or a save that changed nothing: the newer
 * answer is kept.
 */
export function laterOf(kept: Preferences | undefined, answer: Preferences): Preferences {
  if (kept?.updated_at == null || answer.updated_at === null) {
    return answer;
  }

  return Date.parse(kept.updated_at) > Date.parse(answer.updated_at) ? kept : answer;
}
