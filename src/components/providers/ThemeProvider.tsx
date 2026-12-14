import { type PropsWithChildren, use, useMemo, useSyncExternalStore } from 'react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { createStableContext } from '@/lib/createStableContext';
import {
  type Appearance,
  appearanceOf,
  DARK_SCHEME_QUERY,
  DEFAULT_THEME,
  readTheme,
  subscribeTheme,
  type Theme,
} from '@/lib/theme';

interface ThemeContextVal {
  /** The theme chosen, or `system`. */
  theme: Theme;
  /** What the page looks like: the theme chosen, or the device's mode under `system`. */
  appearance: Appearance;
}

type ThemeProviderProps = PropsWithChildren<{ theme: Theme }>;

const ThemeContext = createStableContext<ThemeContextVal | null>('theme', null);

/**
 * The saved theme (localStorage), kept in step across tabs. The prerendered shell and the first
 * render after it use the default; React then switches to the saved one. By then the inline
 * `THEME_BOOT_SCRIPT` has already put it on `<html>`, so nothing flashes.
 */
export function useStoredTheme(): Theme {
  return useSyncExternalStore(subscribeTheme, readTheme, () => DEFAULT_THEME);
}

/**
 * Hands the theme down, and what it looks like as the device's mode changes. It only reads: a
 * theme is changed through the settings module's `useUpdateTheme`, which keeps it on the player's
 * account too.
 */
export function ThemeProvider({ children, theme }: ThemeProviderProps) {
  const deviceIsDark = useMediaQuery(DARK_SCHEME_QUERY);
  const value = useMemo(
    () => ({ theme, appearance: appearanceOf(theme, deviceIsDark) }),
    [theme, deviceIsDark],
  );

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme(): ThemeContextVal {
  const val = use(ThemeContext);

  if (!val) {
    throw new Error('useTheme called outside of ThemeProvider!');
  }

  return val;
}
