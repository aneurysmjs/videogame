import { parseRenderScale } from '@/modules/game/lib/quality';

/**
 * The render scale the admin is trying in the editor (`lib/quality.ts`), kept in localStorage so
 * it survives a reload: this browser's alone, and the studio's alone (a player picks a tier, and
 * is drawn at the tier's own scale). Browser only: where there is no storage there is none.
 */
export const RENDER_SCALE_STORAGE_KEY = 'game-render-scale';

/**
 * The scale this browser holds, or `null` while it holds none, or holds something that is no
 * scale (not a number, one outside what the slider gives): the tier's own is then drawn at.
 * Parsed, never cast: what is stored is input like any other.
 */
export function loadRenderScale(): number | null {
  try {
    return parseRenderScale(globalThis.localStorage?.getItem(RENDER_SCALE_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Keep the scale the admin set, or with `null` throw it away: the tier's own again. */
export function saveRenderScale(scale: number | null): void {
  try {
    if (scale === null) {
      globalThis.localStorage?.removeItem(RENDER_SCALE_STORAGE_KEY);
    } else {
      globalThis.localStorage?.setItem(RENDER_SCALE_STORAGE_KEY, String(scale));
    }
  } catch {
    // Storage full or blocked: the scale is the editor's until the page is left.
  }
}
