import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { readLanguageChoice, saveLanguage } from '@/lib/locale';
import { readTheme, saveTheme } from '@/lib/theme';
import { settingsKeys } from '@/modules/settings/hooks/settingsKeys';
import { useGetPreferences, usePreferencesOwner } from '@/modules/settings/hooks/useGetPreferences';
import { useSavePreferences } from '@/modules/settings/hooks/useSavePreferences';
import type { Preferences } from '@/modules/settings/infra/settings.types';
import { choicesToSendUp, isSaved } from '@/modules/settings/lib/preferences';

/**
 * Keeps this browser's theme and language in step with the signed-in player's account, for the
 * whole page: mounted once, in the root, beside `AccountSync`. It shows nothing.
 *
 * - Once the account is ready, its settings are read (`useGetPreferences`), and read again as the
 *   page comes back into focus, so a choice made on another device shows here.
 * - **A saved set wins**, even one that is `system` and `device`: it is written into localStorage,
 *   which redraws the page. localStorage stays what the next visit paints first.
 * - **An account with nothing saved** (`updated_at` null, a first sign-in) gets this browser's
 *   choices instead (`choicesToSendUp`), once for each answer. A browser that holds none sends
 *   nothing.
 * - Nothing is written while a save is on its way, one waiting for this read included: its answer
 *   decides, once it is in.
 * - Signed out, or with no API, it does nothing, and localStorage alone decides. A player's
 *   settings are dropped once they go (signed out, or their account being deleted), so the next
 *   sign-in starts from what the API says, and a save still waiting for the read is abandoned.
 */
export function PreferencesSync() {
  const { uid } = usePreferencesOwner();
  const queryClient = useQueryClient();
  const { data, error } = useGetPreferences();
  const saving = useIsMutating({ mutationKey: settingsKeys.savePreferences() });
  const { mutate: sendUp } = useSavePreferences(() => {
    console.warn('Could not send this browser’s settings up to the player’s account.');
  });
  // The answer whose unsaved account got this browser's choices: one go each.
  const sentUpFor = useRef<Preferences | null>(null);

  useEffect(() => {
    if (uid === null) {
      return;
    }

    return () => {
      queryClient.removeQueries({ queryKey: settingsKeys.preferences(uid), exact: true });
    };
  }, [uid, queryClient]);

  useEffect(() => {
    if (uid === null || !data || saving > 0) {
      return;
    }

    if (isSaved(data)) {
      keepHere(data);

      return;
    }

    if (sentUpFor.current === data) {
      return;
    }
    sentUpFor.current = data;

    const change = choicesToSendUp({ theme: readTheme(), language: readLanguageChoice() });

    if (change) {
      sendUp({ uid, change: () => change });
    }
  }, [uid, data, saving, sendUp]);

  useEffect(() => {
    if (error) {
      console.warn('Could not read the player’s settings from the videogame API.', error);
    }
  }, [error]);

  return null;
}

/** Writes the account's settings into this browser, each only where it differs. */
function keepHere({ theme, language }: Preferences): void {
  if (readTheme() !== theme) {
    saveTheme(theme);
  }
  if (readLanguageChoice() !== language) {
    saveLanguage(language);
  }
}
