import {
  type Cursor,
  INITIAL_MOUSE,
  type MouseState,
  pointerLeave,
  pointerMove,
  tickMouse,
  wheel,
} from '@/modules/game/lib/mouse';
import type { Orbit } from '@/modules/game/lib/orbit';

export interface MouseLook {
  orbit(): Orbit;
  /** For the engine's own camera moves, such as turning with the keyboard. */
  setOrbit(orbit: Orbit): void;
  /** Advance time-based aiming (tilt easing, edge turning). Call once per frame. */
  tick(dt: number): void;
  dispose(): void;
}

/**
 * Wire the mouse to the orbit camera. All decisions are the pure transitions in `lib/mouse.ts`;
 * this only measures the cursor against the game area and holds the latest state.
 *
 * The cursor is never locked, so the mouse is always free to leave the game. Mouse buttons don't
 * move the camera: a click only gives the game focus, and is otherwise left for shooting.
 */
export function createMouseLook(target: HTMLElement): MouseLook {
  let state: MouseState = INITIAL_MOUSE;

  /** The cursor relative to the game area's center, -1 to 1 on each axis. */
  const cursorFrom = (event: PointerEvent): Cursor => {
    const rect = target.getBoundingClientRect();

    return {
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      y: ((event.clientY - rect.top) / rect.height) * 2 - 1,
    };
  };

  const onPointerMove = (event: PointerEvent) => {
    state = pointerMove(
      state,
      { movementX: event.movementX, cursor: cursorFrom(event) },
      document.activeElement === target,
    );
  };

  const onLeave = () => {
    state = pointerLeave(state);
  };

  const onWheel = (event: WheelEvent) => {
    // The wheel zooms the camera, so it must not also scroll the page.
    event.preventDefault();
    state = wheel(state, event.deltaY);
  };

  target.addEventListener('pointermove', onPointerMove);
  target.addEventListener('pointerleave', onLeave);
  target.addEventListener('blur', onLeave);
  // Not passive, or `preventDefault()` in the handler would be ignored.
  target.addEventListener('wheel', onWheel, { passive: false });

  return {
    orbit: () => state.orbit,

    setOrbit(orbit) {
      state = { ...state, orbit };
    },

    tick(dt) {
      state = tickMouse(state, dt);
    },

    dispose() {
      target.removeEventListener('pointermove', onPointerMove);
      target.removeEventListener('pointerleave', onLeave);
      target.removeEventListener('blur', onLeave);
      target.removeEventListener('wheel', onWheel);
      state = INITIAL_MOUSE;
    },
  };
}
