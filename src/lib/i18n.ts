import i18next, { type i18n as I18n } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { DEFAULT_LOCALE, type Locale, SUPPORTED_LOCALES } from '@/lib/locale';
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

/** A namespace's messages in each language, as its files have them. */
export type Messages = Readonly<Record<Locale, Readonly<Record<string, string>>>>;

/**
 * Namespaces added since the page loaded (`addMessages`), by name: an instance made later gets
 * them too.
 */
const added = new Map<string, Messages>();

/** Every language of a namespace into one instance, as each has every language of the files. */
function addTo(instance: I18n, namespace: string, messages: Messages): void {
  for (const locale of SUPPORTED_LOCALES) {
    instance.addResourceBundle(locale, namespace, messages[locale], true, true);
  }
}

/** `global`: also the instance `useTranslation` falls back on with no provider. */
function createLocaleInstance(locale: Locale, global = false): I18n {
  const instance = i18next.createInstance();

  if (global) {
    instance.use(initReactI18next);
  }

  void instance.init({
    lng: locale,
    fallbackLng: DEFAULT_LOCALE,
    // A store of its own: i18next adds a namespace into the object it is given, and in
    // `RESOURCES` it would reach every instance, and the files' own export, at once.
    resources: {
      en: { ...RESOURCES.en },
      es: { ...RESOURCES.es },
      ru: { ...RESOURCES.ru },
    },
    // The files are bundled: ready at once, so the prerender and the first render agree.
    initAsync: false,
    // A namespace added later (the studio's) reads the files' own text too: a key it lacks is
    // looked up in `translation`.
    fallbackNS: 'translation',
    // Flat keys (`menu.sign_out`), as the files have them, and a key may hold a colon.
    keySeparator: false,
    nsSeparator: false,
    // React escapes what it renders.
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
  });

  for (const [namespace, messages] of added) {
    addTo(instance, namespace, messages);
  }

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

/**
 * Adds a namespace's messages to every language's instance, those made already and those to
 * come: for text that ships with a chunk of its own instead of in every page (the studio's, which
 * adds its own as it loads). Its components read it with `useTranslation(namespace)`; adding it
 * again replaces it.
 */
export function addMessages(namespace: string, messages: Messages): void {
  added.set(namespace, messages);

  for (const instance of instances.values()) {
    addTo(instance, namespace, messages);
  }
}
