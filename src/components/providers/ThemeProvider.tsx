import { type PropsWithChildren, use, useMemo, useSyncExternalStore } from 'react';
import { createStableContext } from '@/lib/createStableContext';
import { DEFAULT_THEME, readTheme, saveTheme, subscribeTheme, type Theme } from '@/lib/theme';

type ThemeContextVal = { theme: Theme; setTheme: (val: Theme) => void };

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

export function ThemeProvider({ children, theme }: ThemeProviderProps) {
  const value = useMemo(() => ({ theme, setTheme: saveTheme }), [theme]);

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme() {
  const val = use(ThemeContext);

  if (!val) {
    throw new Error('useTheme called outside of ThemeProvider!');
  }

  return val;
}
