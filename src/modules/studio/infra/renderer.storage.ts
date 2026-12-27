import { DEFAULT_RENDERER, parseRenderer, type RendererChoice } from '@/modules/game/lib/renderer';

/**
 * The renderer the admin is trying in the editor (`lib/renderer.ts`), kept in localStorage so it
 * survives a reload: this browser's alone, and the studio's alone (a player's game reads no
 * choice). Browser only: where there is no storage it is today's, and nothing is kept.
 */
export const RENDERER_STORAGE_KEY = 'game-renderer';

/**
 * The choice this browser holds: today's renderer while it holds none, or holds something that is
 * no choice (a renderer taken away since). Parsed, never cast: what is stored is input like any
 * other.
 */
export function loadRenderer(): RendererChoice {
  try {
    return parseRenderer(globalThis.localStorage?.getItem(RENDERER_STORAGE_KEY));
  } catch {
    return DEFAULT_RENDERER;
  }
}

/** Keep the choice the admin made. */
export function saveRenderer(renderer: RendererChoice): void {
  try {
    globalThis.localStorage?.setItem(RENDERER_STORAGE_KEY, renderer);
  } catch {
    // Storage full or blocked: the choice is the editor's until the page is left.
  }
}
