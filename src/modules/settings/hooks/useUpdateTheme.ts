import { useStoredTheme } from '@/components/providers/ThemeProvider';
import { saveTheme, type Theme } from '@/lib/theme';
import { type PreferenceSetting, usePreferenceSetting } from './usePreferenceSetting';

/**
 * The theme, and the one way to change it: applied at once, and kept on the signed-in player's
 * account too (`usePreferenceSetting`). The settings page and the header's toggle both use it.
 */
export function useUpdateTheme(): PreferenceSetting<Theme> {
  return usePreferenceSetting({
    local: useStoredTheme(),
    keep: saveTheme,
    changeOf: (theme) => ({ theme }),
    pick: (preferences) => preferences.theme,
  });
}
