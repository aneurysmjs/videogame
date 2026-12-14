import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appearanceOf,
  DEFAULT_THEME,
  parseTheme,
  readTheme,
  saveTheme,
  subscribeTheme,
  THEME_BOOT_SCRIPT,
  THEME_STORAGE_KEY,
  THEMES,
} from '@/lib/theme';

afterEach(() => {
  localStorage.clear();
  document.documentElement.className = '';
});

describe('theme', () => {
  it('accepts only known themes', () => {
    expect(parseTheme('system')).toBe('system');
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('dark')).toBe('dark');
    for (const raw of [null, undefined, '', 'hidden', 'LIGHT', 'device', 1]) {
      expect(parseTheme(raw)).toBe(DEFAULT_THEME);
    }
  });

  it('follows the device until a player picks', () => {
    expect(DEFAULT_THEME).toBe('system');
    expect(THEMES).toEqual(['system', 'light', 'dark']);
  });

  it('looks as chosen, or as the device is under system', () => {
    expect(appearanceOf('light', true)).toBe('light');
    expect(appearanceOf('dark', false)).toBe('dark');
    expect(appearanceOf('system', true)).toBe('dark');
    expect(appearanceOf('system', false)).toBe('light');
  });

  it('keeps the saved theme and tells subscribers', () => {
    const listener = vi.fn<() => void>();
    const unsubscribe = subscribeTheme(listener);

    expect(readTheme()).toBe(DEFAULT_THEME);
    saveTheme('light');

    expect(readTheme()).toBe('light');
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    saveTheme('dark');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('forgets the choice for system, so the device decides again', () => {
    const listener = vi.fn<() => void>();
    const unsubscribe = subscribeTheme(listener);
    saveTheme('light');

    saveTheme('system');

    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(readTheme()).toBe('system');
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
  });

  it('hears changes made in other tabs', () => {
    const listener = vi.fn<() => void>();
    const unsubscribe = subscribeTheme(listener);

    window.dispatchEvent(new StorageEvent('storage', { key: 'something-else' }));
    window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY }));

    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it('reads a tampered value as the default', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'hidden');

    expect(readTheme()).toBe(DEFAULT_THEME);
  });

  describe('boot script', () => {
    const boot = () => new Function(THEME_BOOT_SCRIPT)();

    it('puts the saved theme on <html> before React starts', () => {
      document.documentElement.className = 'system';
      localStorage.setItem(THEME_STORAGE_KEY, 'light');
      boot();

      expect(document.documentElement.className).toBe('light');
    });

    it('leaves the shell’s class, the device’s, alone when nothing valid is saved', () => {
      document.documentElement.className = 'system';
      localStorage.setItem(THEME_STORAGE_KEY, 'hidden');
      boot();
      expect(document.documentElement.className).toBe('system');

      localStorage.removeItem(THEME_STORAGE_KEY);
      boot();
      expect(document.documentElement.className).toBe('system');
    });
  });
});
