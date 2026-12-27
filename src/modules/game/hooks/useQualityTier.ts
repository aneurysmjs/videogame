import { useSyncExternalStore } from 'react';
import {
  readQualityTier,
  saveQualityTier,
  subscribeQualityTier,
} from '@/modules/game/infra/quality.storage';
import { QUALITIES, type QualityTier } from '@/modules/game/lib/quality';

/** The tier a page shows before this browser's is read (the build's prerender): the medium one. */
const UNREAD: QualityTier = QUALITIES.medium.tier;

/** A player's tier, and what picks another. */
export interface QualityTierSetting {
  /** The tier this browser keeps, or the device's own while it keeps none. */
  value: QualityTier;
  /** Pick `tier`: kept in this browser, and told to every page of it that reads the tier. */
  set(tier: QualityTier): void;
}

/**
 * The tier a game is drawn with (`lib/quality.ts`), as this browser keeps it
 * (`infra/quality.storage.ts`): read again when it is picked, here or in another tab. A game
 * shown with it is made again when it changes (`GameView`).
 */
export function useQualityTier(): QualityTierSetting {
  const value = useSyncExternalStore(subscribeQualityTier, readQualityTier, () => UNREAD);

  return { value, set: saveQualityTier };
}
