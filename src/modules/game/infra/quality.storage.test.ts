import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deviceQualityTier,
  QUALITY_STORAGE_KEY,
  readQualityTier,
  saveQualityTier,
  storedQuality,
  subscribeQualityTier,
} from '@/modules/game/infra/quality.storage';
import { QUALITIES, QUALITY_TIERS } from '@/modules/game/lib/quality';

/** The device's main pointer is a finger, or a mouse. */
function pointer(coarse: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: coarse && query === '(pointer: coarse)',
  }));
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the tier of a player who never picked one', () => {
  it('is medium on a device with a mouse, low on one whose main pointer is a finger', () => {
    pointer(false);
    expect(deviceQualityTier()).toBe('medium');
    expect(readQualityTier()).toBe('medium');

    pointer(true);
    expect(deviceQualityTier()).toBe('low');
    expect(readQualityTier()).toBe('low');
  });

  it('is medium where nothing says what the pointer is', () => {
    vi.stubGlobal('matchMedia', undefined);

    expect(deviceQualityTier()).toBe('medium');
  });
});

describe('the tier kept in this browser', () => {
  it('is read back after it is saved: it survives a reload', () => {
    for (const tier of QUALITY_TIERS) {
      saveQualityTier(tier);

      expect(localStorage.getItem(QUALITY_STORAGE_KEY)).toBe(tier);
      // A page that loads now reads storage, and nothing else.
      expect(readQualityTier()).toBe(tier);
    }
  });

  it('is the one kept whatever the device: a phone’s player may pick high, a desk’s low', () => {
    pointer(true);
    localStorage.setItem(QUALITY_STORAGE_KEY, 'high');
    expect(readQualityTier()).toBe('high');

    pointer(false);
    localStorage.setItem(QUALITY_STORAGE_KEY, 'low');
    expect(readQualityTier()).toBe('low');
  });

  it('gives the device’s own for a stored value that is no tier', () => {
    for (const stored of ['ultra', '', 'HIGH', '2', 'null', '{"tier":"high"}']) {
      localStorage.setItem(QUALITY_STORAGE_KEY, stored);

      pointer(false);
      expect({ stored, tier: readQualityTier() }).toEqual({ stored, tier: 'medium' });
      pointer(true);
      expect({ stored, tier: readQualityTier() }).toEqual({ stored, tier: 'low' });
    }
  });

  it('gives the device’s own where storage cannot be read, and keeps nothing where it cannot be written', () => {
    pointer(false);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });

    expect(readQualityTier()).toBe('medium');
    expect(() => saveQualityTier('high')).not.toThrow();
  });
});

describe('subscribeQualityTier', () => {
  it('tells of a tier saved on this page, until it is let go of', () => {
    const listener = vi.fn<() => void>();
    const unsubscribe = subscribeQualityTier(listener);

    saveQualityTier('high');
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    saveQualityTier('low');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('tells of a tier picked in another tab, and of nothing else kept there', () => {
    const listener = vi.fn<() => void>();
    const unsubscribe = subscribeQualityTier(listener);

    window.dispatchEvent(new StorageEvent('storage', { key: 'preferred-theme', newValue: 'dark' }));
    expect(listener).not.toHaveBeenCalled();

    window.dispatchEvent(
      new StorageEvent('storage', { key: QUALITY_STORAGE_KEY, newValue: 'high' }),
    );
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    window.dispatchEvent(
      new StorageEvent('storage', { key: QUALITY_STORAGE_KEY, newValue: 'low' }),
    );
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('what a game is drawn with unless it is told', () => {
  it('is the tier this browser keeps, as it ships', () => {
    pointer(false);
    localStorage.setItem(QUALITY_STORAGE_KEY, 'high');

    expect(storedQuality()).toBe(QUALITIES.high);
  });

  it('is the device’s own tier with none kept, or something that is no tier', () => {
    pointer(false);
    expect(storedQuality()).toBe(QUALITIES.medium);

    localStorage.setItem(QUALITY_STORAGE_KEY, 'ultra');
    expect(storedQuality()).toBe(QUALITIES.medium);

    pointer(true);
    expect(storedQuality()).toBe(QUALITIES.low);
  });

  it('is read as each game is made: a pick is in force for the next one', () => {
    pointer(false);
    expect(storedQuality()).toBe(QUALITIES.medium);

    saveQualityTier('low');

    expect(storedQuality()).toBe(QUALITIES.low);
  });
});
