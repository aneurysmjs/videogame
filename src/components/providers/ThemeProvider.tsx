import { type PropsWithChildren, use, useCallback, useMemo } from 'react';
import { useCommitPreference } from '@/hooks/useCommitPreference';
import { createStableContext } from '@/lib/createStableContext';
import { setThemeServerFn, type Theme } from '@/lib/theme';

type ThemeContextVal = { theme: Theme; setTheme: (val: Theme) => void };

type ThemeProviderProps = PropsWithChildren<{ theme: Theme }>;

const ThemeContext = createStableContext<ThemeContextVal | null>('theme', null);

export function ThemeProvider({ children, theme }: ThemeProviderProps) {
  const commit = useCommitPreference();
  const setTheme = useCallback((value: Theme) => commit(setThemeServerFn, value), [commit]);
  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme]);

  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme() {
  const val = use(ThemeContext);

  if (!val) {
    throw new Error('useTheme called outside of ThemeProvider!');
  }

  return val;
}
