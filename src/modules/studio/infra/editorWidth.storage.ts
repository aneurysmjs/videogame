import { clampEditorWidth, EDITOR_WIDTH } from '@/modules/studio/lib/editorWidth';

/**
 * How wide the admin left the editor's sidebar, kept in localStorage so it survives a reload.
 * Browser only: where there is no storage it is the initial width, and is not kept.
 */
export const EDITOR_WIDTH_STORAGE_KEY = 'editor-width';

/** Parsed, never cast: a stored width is read as a number and clamped to the window it is in. */
export function loadEditorWidth(room: number): number {
  try {
    const saved = globalThis.localStorage?.getItem(EDITOR_WIDTH_STORAGE_KEY);
    return saved ? clampEditorWidth({ width: Number(saved), room }) : EDITOR_WIDTH.initial;
  } catch {
    return EDITOR_WIDTH.initial;
  }
}

export function saveEditorWidth(width: number): void {
  try {
    globalThis.localStorage?.setItem(EDITOR_WIDTH_STORAGE_KEY, String(width));
  } catch {
    // Storage full or blocked: the sidebar keeps its width until the page is left.
  }
}
