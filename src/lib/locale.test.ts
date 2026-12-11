import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_LOCALE,
  deviceLocale,
  LOCALE_STORAGE_KEY,
  parseLocale,
  readLocale,
  resolveLocale,
  saveLocale,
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

describe('readLocale and saveLocale', () => {
  it('keeps the choice, and tells who listens', () => {
    const listener = vi.fn<() => void>();
    const stop = subscribeLocale(listener);

    saveLocale('ru');

    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('ru');
    expect(readLocale()).toBe('ru');
    expect(listener).toHaveBeenCalledOnce();

    stop();
    saveLocale('es');
    expect(listener).toHaveBeenCalledOnce();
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
  });
});
