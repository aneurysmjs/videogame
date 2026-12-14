import * as z from 'zod';

/** The themes there are: one chosen, or `system` to follow the device's light or dark mode. */
const themeSchema = z.enum(['system', 'light', 'dark']);

export type Theme = z.infer<typeof themeSchema>;

/** What the page looks like: the theme chosen, or the device's mode under `system`. */
export type Appearance = Exclude<Theme, 'system'>;

/** In the order a player is offered them. */
export const THEMES: readonly Theme[] = themeSchema.options;

/** A player who never picked a theme follows the device. */
export const DEFAULT_THEME: Theme = 'system';

export const THEME_STORAGE_KEY = 'preferred-theme';

/** The device's dark mode, which `system` follows: the stylesheet's `dark` variant reads it too. */
export const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

/**
 * Validated, never just cast. The value lands as the class on `<html>`, so an unchecked value
 * would put any class name into the document: `hidden` is enough to blank the page. Every stored
 * preference should parse what it reads the same way.
 */
export function parseTheme(raw: unknown): Theme {
  const parsed = themeSchema.safeParse(raw);

  return parsed.success ? parsed.data : DEFAULT_THEME;
}

/**
 * The theme to show: the one this browser keeps, or the default, `system`, for none (nothing
 * saved, something that is no theme, or no storage: the build's prerender, blocked storage).
 */
export function readTheme(): Theme {
  try {
    return parseTheme(globalThis.localStorage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

/** What `theme` looks like on a device that is (`deviceIsDark`) or is not in dark mode. */
export function appearanceOf(theme: Theme, deviceIsDark: boolean): Appearance {
  if (theme !== 'system') {
    return theme;
  }

  return deviceIsDark ? 'dark' : 'light';
}

const listeners = new Set<() => void>();

/**
 * Keeps the theme in this browser. `system` forgets the choice: the device decides again, as it
 * does for a player who never chose.
 */
export function saveTheme(theme: Theme): void {
  try {
    if (theme === 'system') {
      globalThis.localStorage?.removeItem(THEME_STORAGE_KEY);
    } else {
      globalThis.localStorage?.setItem(THEME_STORAGE_KEY, theme);
    }
  } catch {
    // Storage full or blocked: the theme still changes for this page, it just isn't kept.
  }
  listeners.forEach((listener) => listener());
}

/** For `useSyncExternalStore`: this tab's changes, and other tabs' through the `storage` event. */
export function subscribeTheme(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY) {
      listener();
    }
  };

  listeners.add(listener);
  globalThis.addEventListener?.('storage', onStorage);

  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.('storage', onStorage);
  };
}

/**
 * Runs in `<head>` before the page paints: the page is a static shell built with the default
 * theme, `system`, so without this a player who chose light on a dark device would see a dark
 * flash until React starts. It sets only a known theme, checked like `parseTheme` does. `system`
 * needs no script: the stylesheet follows the device (`DARK_SCHEME_QUERY`).
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(${JSON.stringify(themeSchema.options)}.indexOf(t)>=0)document.documentElement.className=t}catch(e){}})()`;
