import i18next from 'i18next';
import { describe, expect, it } from 'vitest';
import { addMessages, getI18n, type Messages, RESOURCES } from '@/lib/i18n';
import { type Locale, SUPPORTED_LOCALES } from '@/lib/locale';
import { STUDIO_MESSAGES, STUDIO_NAMESPACE } from '@/modules/studio/hooks/useStudioTranslation';

const PLURAL = /_(zero|one|two|few|many|other)$/;

/** A file's keys, plural forms gathered under their key: `enemies_one` and `enemies_other` → `enemies`. */
function messagesOf(file: Readonly<Record<string, string>>): Map<string, string[]> {
  const messages = new Map<string, string[]>();

  for (const key of Object.keys(file)) {
    const base = key.replace(PLURAL, '');
    messages.set(base, [...(messages.get(base) ?? []), key]);
  }

  return messages;
}

/** The `{{names}}` a text fills in, sorted. */
function variablesOf(text: string): string[] {
  return [...text.matchAll(/\{\{\s*(\w+)[^}]*\}\}/g)].map((match) => match[1]).sort();
}

/** A set of locale files: the shared ones every page loads, or a chunk's own. */
interface LocaleSet {
  folder: string;
  messages: Messages;
}

const SHARED: Messages = {
  en: RESOURCES.en.translation,
  es: RESOURCES.es.translation,
  ru: RESOURCES.ru.translation,
};

const SETS: readonly LocaleSet[] = [
  { folder: 'src/locales', messages: SHARED },
  { folder: 'src/modules/studio/locales', messages: STUDIO_MESSAGES },
];

/** One locale file, with the English of its set. */
interface LocaleFile {
  name: string;
  locale: Locale;
  file: Readonly<Record<string, string>>;
  englishText: Readonly<Record<string, string>>;
}

const files: LocaleFile[] = SETS.flatMap(({ folder, messages }) =>
  SUPPORTED_LOCALES.map((locale) => ({
    name: `${folder}/${locale}.json`,
    locale,
    file: messages[locale],
    englishText: messages.en,
  })),
);

describe('getI18n', () => {
  it('gives each language an instance of its own, ready, never the global one', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const instance = getI18n(locale);

      expect(instance).not.toBe(i18next);
      expect(instance.isInitialized).toBe(true);
      expect(instance.language).toBe(locale);
      expect(getI18n(locale)).toBe(instance);
    }
  });

  it('speaks each language', () => {
    expect(getI18n('en').t('menu.sign_out')).toBe('Sign out');
    expect(getI18n('es').t('menu.sign_out')).toBe('Cerrar sesión');
    expect(getI18n('ru').t('menu.sign_out')).toBe('Выйти');
  });
});

describe('addMessages', () => {
  it("adds a namespace to every language's instance already made", () => {
    const instances = SUPPORTED_LOCALES.map((locale) => getI18n(locale));
    addMessages('later', {
      en: { hello: 'Hello' },
      es: { hello: 'Hola' },
      ru: { hello: 'Привет' },
    });

    for (const instance of instances) {
      expect(instance.getResource('es', 'later', 'hello')).toBe('Hola');
      expect(instance.getFixedT(instance.language, 'later' as never)('hello' as never)).toBe(
        { en: 'Hello', es: 'Hola', ru: 'Привет' }[instance.language as Locale],
      );
    }
  });

  it("speaks the studio's own text in each language, made before it was added or after", () => {
    // English's instance is made as `@/lib/i18n` loads, before the studio adds its text; the
    // others the first time they are asked for, after.
    for (const locale of SUPPORTED_LOCALES) {
      expect(getI18n(locale).t('editor.physics_debug.label', { ns: STUDIO_NAMESPACE })).toBe(
        STUDIO_MESSAGES[locale]['editor.physics_debug.label'],
      );
    }
  });

  it("reads the files' own text through the studio's, and never the studio's through theirs", () => {
    for (const locale of SUPPORTED_LOCALES) {
      const instance = getI18n(locale);

      expect(instance.t('common.none', { ns: STUDIO_NAMESPACE })).toBe(
        RESOURCES[locale].translation['common.none'],
      );
      expect(instance.t('workbench.title' as never)).toBe('workbench.title');
    }
  });

  it("leaves the files' own export as it was", () => {
    for (const locale of SUPPORTED_LOCALES) {
      expect(Object.keys(RESOURCES[locale])).toEqual(['translation']);
    }
  });

  it("keeps the studio's own text out of the files every page loads", () => {
    const shared = new Set(Object.keys(SHARED.en));

    expect(Object.keys(STUDIO_MESSAGES.en).filter((key) => shared.has(key))).toEqual([]);
  });
});

describe.each(files)('$name', ({ locale, file, englishText }) => {
  const english = messagesOf(englishText);
  const messages = messagesOf(file);

  it('has every message English has, and no other', () => {
    expect([...messages.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it("has every plural form the language's rules ask for, for a message counted", () => {
    const forms = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
    const counted = [...messages].filter(([, keys]) => keys.some((key) => PLURAL.test(key)));
    const wrong = counted
      .map(([base, keys]) => ({
        base,
        has: [...keys].sort(),
        needs: forms.map((form) => `${base}_${form}`).sort(),
      }))
      .filter(({ has, needs }) => has.join() !== needs.join());

    expect(wrong).toEqual([]);
  });

  it('fills in the same names as English', () => {
    // A counted message's forms are held to English's `_other`, which always says `{{count}}`.
    const wrong = [...messages]
      .flatMap(([base, keys]) => {
        const reference = englishText[english.get(base)?.at(-1) ?? base] ?? '';

        return keys.map((key) => ({
          key,
          has: variablesOf(file[key]),
          english: variablesOf(reference),
        }));
      })
      .filter(({ has, english: names }) => has.join() !== names.join());

    expect(wrong).toEqual([]);
  });

  it('has no empty text', () => {
    expect(Object.entries(file).filter(([, text]) => text.trim() === '')).toEqual([]);
  });
});
