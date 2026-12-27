import {
  defaultQualityTier,
  parseQualityTier,
  QUALITIES,
  type Quality,
  type QualityTier,
} from '@/modules/game/lib/quality';

/**
 * The tier a player picked on the Preferences page (`lib/quality.ts`), kept in localStorage so
 * it survives a reload: this browser's alone, never on the account (what a device can draw is
 * the device's, not the player's). Read and parsed as the theme is (`src/lib/theme.ts`): the
 * device's own tier while nothing is kept, or something that is no tier is.
 */
export const QUALITY_STORAGE_KEY = 'preferred-quality';

/** Whether the device's main pointer is a finger: a phone or a tablet. */
function coarsePointer(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/** The tier of a player who never picked one, on this device (`defaultQualityTier`). */
export function deviceQualityTier(): QualityTier {
  return defaultQualityTier(coarsePointer());
}

/**
 * The tier to draw with: the one this browser keeps, or the device's own for none (nothing
 * saved, something that is no tier, or no storage: the build's prerender, blocked storage).
 */
export function readQualityTier(): QualityTier {
  try {
    return parseQualityTier(
      globalThis.localStorage?.getItem(QUALITY_STORAGE_KEY),
      deviceQualityTier(),
    );
  } catch {
    return deviceQualityTier();
  }
}

/**
 * What a game is drawn with unless it is told: the player's tier as this browser keeps it now.
 * Read by the engine as a game is made, so the page that shows the game carries none of this.
 */
export function storedQuality(): Quality {
  return QUALITIES[readQualityTier()];
}

const listeners = new Set<() => void>();

/** Keeps the tier in this browser, and tells whoever reads it on this page. */
export function saveQualityTier(tier: QualityTier): void {
  try {
    globalThis.localStorage?.setItem(QUALITY_STORAGE_KEY, tier);
  } catch {
    // Storage full or blocked: the tier still changes for this page, it just isn't kept.
  }
  listeners.forEach((listener) => listener());
}

/** For `useSyncExternalStore`: this tab's changes, and other tabs' through the `storage` event. */
export function subscribeQualityTier(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === QUALITY_STORAGE_KEY) {
      listener();
    }
  };

  listeners.add(listener);
  globalThis.addEventListener?.('storage', onStorage);

  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.('storage', onStorage);
  };
}
