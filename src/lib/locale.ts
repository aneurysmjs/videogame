import * as z from 'zod';

/** The languages the app is in. A new one is a file in `src/locales/` and a name here. */
export const SUPPORTED_LOCALES = ['en', 'es', 'ru'] as const;

const localeSchema = z.enum(SUPPORTED_LOCALES);

export type Locale = z.infer<typeof localeSchema>;

/** What the prerendered shell is built in, and what a browser asking for none of ours gets. */
export const DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_STORAGE_KEY = 'preferred-locale';

/** Each language by its own name: someone looking for theirs finds it whatever the page is in. */
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English',
  es: 'Español',
  ru: 'Русский',
};

/** A supported locale, or null: parsed, never cast (it lands in `<html lang>`). */
export function parseLocale(raw: unknown): Locale | null {
  const parsed = localeSchema.safeParse(raw);

  return parsed.success ? parsed.data : null;
}

/**
 * The language for a player who has not picked one: the first of the browser's languages we
 * have (`es-CO` and `es-ES` are `es`), else the default. Never guessed from where they are.
 */
export function deviceLocale(languages: readonly string[]): Locale {
  for (const language of languages) {
    const found = parseLocale(language.split('-')[0].toLowerCase());

    if (found) {
      return found;
    }
  }

  return DEFAULT_LOCALE;
}

/** A choice made in the account menu wins over the browser's languages. */
export function resolveLocale(saved: unknown, languages: readonly string[]): Locale {
  return parseLocale(saved) ?? deviceLocale(languages);
}

/** The language to show. The default where there is no storage (the build's prerender). */
export function readLocale(): Locale {
  try {
    return resolveLocale(
      globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY),
      globalThis.navigator?.languages ?? [],
    );
  } catch {
    return DEFAULT_LOCALE;
  }
}

const listeners = new Set<() => void>();

/** Only a choice made in the menu is kept: the device's language is read again each visit. */
export function saveLocale(locale: Locale): void {
  try {
    globalThis.localStorage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage full or blocked: the language still changes for this page, it just isn't kept.
  }
  listeners.forEach((listener) => listener());
}

/**
 * For `useSyncExternalStore`: this tab's choice, another tab's (the `storage` event), and the
 * browser's languages changing while nothing is chosen (`languagechange`).
 */
export function subscribeLocale(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === LOCALE_STORAGE_KEY) {
      listener();
    }
  };

  listeners.add(listener);
  globalThis.addEventListener?.('storage', onStorage);
  globalThis.addEventListener?.('languagechange', listener);

  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.('storage', onStorage);
    globalThis.removeEventListener?.('languagechange', listener);
  };
}
