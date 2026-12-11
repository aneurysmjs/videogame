import i18next from 'i18next';
import { describe, expect, it } from 'vitest';
import { getI18n, RESOURCES } from '@/lib/i18n';
import { SUPPORTED_LOCALES } from '@/lib/locale';

const PLURAL = /_(zero|one|two|few|many|other)$/;

/** A file's keys, plural forms gathered under their key: `enemies_one` and `enemies_other` → `enemies`. */
function messagesOf(file: Record<string, string>): Map<string, string[]> {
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

const files = SUPPORTED_LOCALES.map((locale) => ({
  locale,
  file: RESOURCES[locale].translation as Record<string, string>,
}));
const english = messagesOf(RESOURCES.en.translation);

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

describe.each(files)('src/locales/$locale.json', ({ locale, file }) => {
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
    const englishText: Record<string, string> = RESOURCES.en.translation;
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
