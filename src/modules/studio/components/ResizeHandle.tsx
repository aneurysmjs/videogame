import { type FC, type KeyboardEvent, type PointerEvent, useRef } from 'react';
import { useStudioTranslation } from '@/modules/studio/hooks/useStudioTranslation';
import { clampEditorWidth, EDITOR_WIDTH } from '@/modules/studio/lib/editorWidth';

interface ResizeHandleProps {
  /** The sidebar's width now. */
  width: number;
  /** Called with the new width, already within its limits (`clampEditorWidth`). */
  onResize: (width: number) => void;
}

/**
 * The editor sidebar's left edge, to drag sideways like an editor's panel: left makes it wider.
 * A window splitter to assistive tech (a focusable `separator` with its value), so ← and → move
 * it too, and a double-click puts it back to its initial width. The pointer is captured while
 * dragging, so the game under it never sees the drag.
 */
export const ResizeHandle: FC<ResizeHandleProps> = ({ width, onResize }) => {
  const { t } = useStudioTranslation();
  /** Where the drag started: the pointer's x and the width then. */
  const drag = useRef<{ x: number; width: number } | null>(null);

  const resize = (next: number) => {
    onResize(clampEditorWidth({ width: next, room: window.innerWidth }));
  };

  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) {
      return;
    }

    // No text selection, and no focus left behind on whatever was under the pointer.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, width };
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) {
      resize(drag.current.width + drag.current.x - event.clientX);
    }
  };

  const stop = () => {
    drag.current = null;
  };

  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: EDITOR_WIDTH.step, ArrowRight: -EDITOR_WIDTH.step }[event.key];

    if (by !== undefined) {
      event.preventDefault();
      resize(width + by);
    }
  };

  return (
    <div
      // A window splitter: focusable and dragged, which an <hr> (empty, never focused) can't be.
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="separator"
      aria-orientation="vertical"
      aria-label={t('game.resize_editor')}
      aria-valuenow={width}
      aria-valuemin={EDITOR_WIDTH.min}
      aria-valuemax={EDITOR_WIDTH.max}
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onKeyDown={step}
      onDoubleClick={() => resize(EDITOR_WIDTH.initial)}
      // Wider than it looks, half over the game, so it is easy to grab.
      className="group absolute inset-y-0 -left-1.5 z-20 w-3 cursor-col-resize touch-none outline-none"
    >
      <div className="mx-auto h-full w-0.5 bg-transparent transition-colors group-hover:bg-ring group-focus-visible:bg-ring group-active:bg-ring" />
    </div>
  );
};
