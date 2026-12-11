import i18next, { type i18n as I18n } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { DEFAULT_LOCALE, type Locale } from '@/lib/locale';
import en from '@/locales/en.json';
import es from '@/locales/es.json';
import ru from '@/locales/ru.json';

/** A key of the locale files, for text kept as data (a table's labels): `t(row.label as MessageKey)`. */
export type MessageKey = keyof typeof en;

export const RESOURCES = {
  en: { translation: en },
  es: { translation: es },
  ru: { translation: ru },
} as const;

/** `global`: also the instance `useTranslation` falls back on with no provider. */
function createLocaleInstance(locale: Locale, global = false): I18n {
  const instance = i18next.createInstance();

  if (global) {
    instance.use(initReactI18next);
  }

  void instance.init({
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    resources: RESOURCES,
    // The files are bundled: ready at once, so the prerender and the first render agree.
    initAsync: false,
    // Flat keys (`menu.sign_out`), as the files have them, and a key may hold a colon.
    keySeparator: false,
    nsSeparator: false,
    // React escapes what it renders.
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });

  return instance;
}

// The default language's instance is also registered globally, for components rendered with no
// provider (unit tests, the root's not-found page). The app hands each language's instance down
// through `I18nextProvider`.
const defaultInstance = createLocaleInstance(DEFAULT_LOCALE, true);

const instances = new Map<Locale, I18n>([[DEFAULT_LOCALE, defaultInstance]]);

/**
 * One ready instance per language, kept: switching language hands the provider another instance,
 * so everything under it draws again in the new one, with no global to change.
 */
export function getI18n(locale: Locale): I18n {
  const cached = instances.get(locale);

  if (cached) {
    return cached;
  }

  const instance = createLocaleInstance(locale);
  instances.set(locale, instance);

  return instance;
}
