import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LOCALE,
  deviceLocale,
  LANGUAGE_CHOICES,
  LOCALE_STORAGE_KEY,
  parseLanguageChoice,
  parseLocale,
  readLanguageChoice,
  readLocale,
  resolveLocale,
  saveLanguage,
  subscribeLocale,
} from '@/lib/locale';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('parseLocale', () => {
  it.each(['en', 'es', 'ru'])('takes %s', (locale) => {
    expect(parseLocale(locale)).toBe(locale);
  });

  it.each([null, undefined, '', 'fr', 'ES', 'es-CO', 'hidden', 7])('refuses %s', (raw) => {
    expect(parseLocale(raw)).toBeNull();
  });
});

describe('deviceLocale', () => {
  it.each([
    [['es-CO', 'en'], 'es'],
    [['ru-RU'], 'ru'],
    [['en-GB', 'es'], 'en'],
    [['fr-FR', 'de', 'ru'], 'ru'],
    [['RU'], 'ru'],
    [['fr-FR', 'de'], DEFAULT_LOCALE],
    [[], DEFAULT_LOCALE],
  ])('reads %j as %s', (languages, locale) => {
    expect(deviceLocale(languages)).toBe(locale);
  });
});

describe('resolveLocale', () => {
  it('puts a choice made in the menu before the browser', () => {
    expect(resolveLocale('ru', ['es-CO'])).toBe('ru');
  });

  it('follows the browser when nothing valid was chosen', () => {
    expect(resolveLocale(null, ['es-CO'])).toBe('es');
    expect(resolveLocale('fr', ['es-CO'])).toBe('es');
  });
});

describe('parseLanguageChoice', () => {
  it('takes a language of ours, or the device’s, and nothing else', () => {
    for (const choice of LANGUAGE_CHOICES) {
      expect(parseLanguageChoice(choice)).toBe(choice);
    }
    for (const raw of [null, undefined, '', 'fr', 'DEVICE', 'system', 1]) {
      expect(parseLanguageChoice(raw)).toBeNull();
    }
  });

  it('offers the device’s first, then each language', () => {
    expect(LANGUAGE_CHOICES).toEqual(['device', 'en', 'es', 'ru']);
  });
});

describe('readLocale, readLanguageChoice and saveLanguage', () => {
  it('keeps the choice, and tells who listens', () => {
    const listener = vi.fn<() => void>();
    const stop = subscribeLocale(listener);

    saveLanguage('ru');

    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ru');
    expect(readLocale()).toBe('ru');
    expect(readLanguageChoice()).toBe('ru');
    expect(listener).toHaveBeenCalledOnce();

    stop();
    saveLanguage('es');
    expect(listener).toHaveBeenCalledOnce();
  });

  it('forgets the choice for the device’s, which the browser’s languages then decide', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['es-CO', 'en']);
    const listener = vi.fn<() => void>();
    const stop = subscribeLocale(listener);
    saveLanguage('ru');

    saveLanguage('device');

    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBeNull();
    expect(readLanguageChoice()).toBe('device');
    expect(readLocale()).toBe('es');
    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });

  it('reads no choice from something that is no language of ours', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'fr');

    expect(readLanguageChoice()).toBe('device');
  });

  it('hears another tab choosing, and the browser changing its languages', () => {
    const listener = vi.fn<() => void>();
    const stop = subscribeLocale(listener);

    window.dispatchEvent(new StorageEvent('storage', { key: LOCALE_STORAGE_KEY }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
    window.dispatchEvent(new Event('languagechange'));

    expect(listener).toHaveBeenCalledTimes(2);
    stop();
  });

  it('gives the default when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });

    expect(readLocale()).toBe(DEFAULT_LOCALE);
    expect(readLanguageChoice()).toBe('device');
  });
});
