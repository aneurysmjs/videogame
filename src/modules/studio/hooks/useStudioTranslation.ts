import { useTranslation } from 'react-i18next';
import { addMessages, getI18n } from '@/lib/i18n';
import type { Locale } from '@/lib/locale';
import en from '@/modules/studio/locales/en.json';
import es from '@/modules/studio/locales/es.json';
import ru from '@/modules/studio/locales/ru.json';

/** The namespace of the studio's own text. */
export const STUDIO_NAMESPACE = 'studio';

/** The studio's own text in each language, as its files (`studio/locales/*.json`) have it. */
export const STUDIO_MESSAGES = { en, es, ru } as const;

/** A key of the studio's own text, for text kept as data (the debug view's legend). */
export type StudioMessageKey = keyof typeof en;

// The studio's own text ships in the studio's chunks, never in a player's page: it joins every
// language's instance as this module loads, before any component that reads it draws.
addMessages(STUDIO_NAMESPACE, STUDIO_MESSAGES);

/**
 * `t` over the studio's own text (`studio/locales/*.json`), in the page's language. A key the
 * studio's files lack is read from the files every page loads (`fallbackNS`): `common.none`.
 */
export function useStudioTranslation() {
  return useTranslation(STUDIO_NAMESPACE);
}

/** The same `t` in a language, outside a component (a test, a check over a table's keys). */
export function studioT(locale: Locale) {
  return getI18n(locale).getFixedT(locale, STUDIO_NAMESPACE);
}
