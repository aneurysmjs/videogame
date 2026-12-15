/**
 * How wide the editor's sidebar may be, as the admin drags its edge. Pure: the sidebar
 * (`components/EditorSidebar.tsx`) applies it, and `infra/editorWidth.storage.ts` keeps it.
 */
export const EDITOR_WIDTH = {
  /** Where it starts, and where a double-click on its edge puts it back. */
  initial: 320,
  /** Narrower, and a slider row no longer fits its label, value and reset button. */
  min: 260,
  max: 720,
  /** How far one press of ← or → on its edge moves it. */
  step: 16,
  /** The game keeps at least this much of the window, however wide the sidebar is dragged. */
  gameRoom: 320,
} as const;

export interface ClampEditorWidthParams {
  width: number;
  room: number;
}

/**
 * A width the sidebar can have, in a window `room` pixels wide: within `EDITOR_WIDTH`'s limits,
 * and leaving the game at least `gameRoom`. Never below `min`, even in a window too narrow for
 * both. Whole pixels; anything that isn't a finite number gives the initial width.
 */
export function clampEditorWidth({ width, room }: ClampEditorWidthParams): number {
  if (!Number.isFinite(width)) {
    return EDITOR_WIDTH.initial;
  }

  const max = Math.max(EDITOR_WIDTH.min, Math.min(EDITOR_WIDTH.max, room - EDITOR_WIDTH.gameRoom));

  return Math.round(Math.min(max, Math.max(EDITOR_WIDTH.min, width)));
}
