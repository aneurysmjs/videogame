import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import { parseSavedTuning } from '@/modules/game/infra/tuning.schema';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * The editor's settings, kept in localStorage so they survive a reload. Browser only: where there
 * is no storage (the build's prerender, storage blocked) they are the defaults and are not kept.
 */
export const TUNING_STORAGE_KEY = 'game-tuning';

/** Parsed setting by setting, never cast (`parseSavedTuning`): what is stored is input like any other. */
export function loadTuning(): Tuning {
  try {
    return parseSavedTuning(globalThis.localStorage?.getItem(TUNING_STORAGE_KEY) ?? undefined);
  } catch {
    return DEFAULT_TUNING;
  }
}

export function saveTuning(tuning: Tuning): void {
  try {
    globalThis.localStorage?.setItem(TUNING_STORAGE_KEY, JSON.stringify(tuning));
  } catch {
    // Storage full or blocked: the change still applies to this game, it just isn't kept.
  }
}

/** Throw the draft away: what the project's files say is the tuning again (after Save). */
export function clearTuning(): void {
  try {
    globalThis.localStorage?.removeItem(TUNING_STORAGE_KEY);
  } catch {
    // Storage blocked: there was nothing kept to clear.
  }
}
