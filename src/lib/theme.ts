import * as z from 'zod';

const themeSchema = z.enum(['light', 'dark']);

export type Theme = z.infer<typeof themeSchema>;

export const DEFAULT_THEME: Theme = 'dark';

export const THEME_STORAGE_KEY = 'preferred-theme';

/**
 * Validated, never just cast. The value lands as the class on `<html>`, so an unchecked value
 * would put any class name into the document: `hidden` is enough to blank the page. Every stored
 * preference should parse what it reads the same way.
 */
export function parseTheme(raw: unknown): Theme {
  const parsed = themeSchema.safeParse(raw);

  return parsed.success ? parsed.data : DEFAULT_THEME;
}

/** The saved theme. The default where there is no storage (the build's prerender, blocked storage). */
export function readTheme(): Theme {
  try {
    return parseTheme(globalThis.localStorage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return DEFAULT_THEME;
  }
}

const listeners = new Set<() => void>();

export function saveTheme(theme: Theme): void {
  try {
    globalThis.localStorage?.setItem(THEME_STORAGE_KEY, theme);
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
 * theme, so without this a light-theme user would see a dark flash until React starts. It sets
 * only a known theme, checked like `parseTheme` does.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY,
)});if(${JSON.stringify(themeSchema.options)}.indexOf(t)>=0)document.documentElement.className=t}catch(e){}})()`;
