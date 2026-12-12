import type { CameraSettings, CameraView } from '@/modules/game/lib/camera';
import {
  blurMouse,
  buttonChanged,
  buttonDown,
  buttonUp,
  type Cursor,
  initialMouse,
  lookFrom,
  type MouseState,
  pointerLeave,
  pointerMove,
  readTrigger,
  releaseTrigger,
  retuneMouse,
  tickMouse,
} from '@/modules/game/lib/mouse';
import type { Orbit } from '@/modules/game/lib/orbit';
import type { Trigger } from '@/modules/game/lib/shooting';

export interface MouseLook {
  orbit(): Orbit;
  /** For the engine's own camera moves, such as turning with the keyboard. */
  setOrbit(orbit: Orbit): void;
  /** How the camera is set up from now on: at its distance, facing and tilted as it was. */
  setCamera(camera: CameraSettings): void;
  /** Put the camera at a tilt and a distance, facing as it does (`lookFrom`, `lib/mouse.ts`). */
  lookFrom(view: CameraView): void;
  /** Where the cursor is over the game (-1 to 1 from the center, +y down), if it is. */
  cursor(): Cursor | null;
  /** The trigger for one physics step. Consumes a click, so it is reported once. */
  readTrigger(): Trigger;
  /** Whether the laser's button (the right one) is down. */
  laserHeld(): boolean;
  /** Advance time-based aiming (tilt easing, edge turning). Call once per frame. */
  tick(dt: number): void;
  dispose(): void;
}

/**
 * Wire the mouse to the game: aiming the orbit camera and the trigger. All decisions are the pure
 * transitions in `lib/mouse.ts`; this only measures the cursor against the game area and holds
 * the latest state. `settings` is how the camera is set up (its normal view, how far the cursor
 * tilts it): the game starts at its normal view.
 *
 * The cursor is never locked, so the mouse is always free to leave the game. While a button is
 * held the pointer is *captured* to the game, so letting go outside it still stops firing. The
 * right button fires the laser, so the game's element shows no context menu.
 */
export function createMouseLook(target: HTMLElement, settings: CameraSettings): MouseLook {
  let camera = settings;
  let state: MouseState = initialMouse(camera);

  /** The cursor relative to the game area's center, -1 to 1 on each axis. */
  const cursorFrom = (event: PointerEvent): Cursor => {
    const rect = target.getBoundingClientRect();

    return {
      x: ((event.clientX - rect.left) / rect.width) * 2 - 1,
      y: ((event.clientY - rect.top) / rect.height) * 2 - 1,
    };
  };

  const isFocused = () => document.activeElement === target;

  const onPointerMove = (event: PointerEvent) => {
    // A second button pressed or let go while one is down arrives here, not as a down or an up.
    if (event.button !== -1) {
      state = buttonChanged(state, {
        button: event.button,
        buttons: event.buttons,
        focused: isFocused(),
      });
    }

    state = pointerMove(
      state,
      { movementX: event.movementX, cursor: cursorFrom(event) },
      isFocused(),
    );
  };

  const onPointerDown = (event: PointerEvent) => {
    // Read focus *before* the browser moves it here: the click that focuses the game doesn't fire.
    const next = buttonDown(state, event.button, isFocused());

    if (next !== state) {
      target.setPointerCapture(event.pointerId);
    }

    state = next;
  };

  const onPointerUp = (event: PointerEvent) => {
    state = buttonUp(state, event.button);

    if (target.hasPointerCapture(event.pointerId)) {
      target.releasePointerCapture(event.pointerId);
    }
  };

  // A cancelled pointer or lost capture reports no button: just let go.
  const onCancel = () => {
    state = releaseTrigger(state);
  };

  const onLeave = () => {
    state = pointerLeave(state);
  };

  const onBlur = () => {
    state = blurMouse(state);
  };

  // The right button is the laser's: no menu over the game.
  const onContextMenu = (event: Event) => {
    event.preventDefault();
  };

  // The wheel does nothing in the game: no zoom. It is taken all the same, so it does not
  // scroll the page under the game instead (nor, with Ctrl or a pinch, zoom the page).
  const onWheel = (event: WheelEvent) => {
    event.preventDefault();
  };

  target.addEventListener('pointermove', onPointerMove);
  target.addEventListener('pointerdown', onPointerDown);
  target.addEventListener('pointerup', onPointerUp);
  target.addEventListener('pointercancel', onCancel);
  target.addEventListener('lostpointercapture', onCancel);
  target.addEventListener('pointerleave', onLeave);
  target.addEventListener('blur', onBlur);
  target.addEventListener('contextmenu', onContextMenu);
  // Not passive, or `preventDefault()` in the handler would be ignored.
  target.addEventListener('wheel', onWheel, { passive: false });

  return {
    orbit: () => state.orbit,

    setOrbit(orbit) {
      state = { ...state, orbit };
    },

    setCamera(next) {
      camera = next;
      state = retuneMouse(state, camera);
    },

    lookFrom(view) {
      state = lookFrom(state, view);
    },

    cursor: () => state.cursor,

    readTrigger() {
      const result = readTrigger(state);
      state = result.state;

      return result.trigger;
    },

    laserHeld: () => state.laser,

    tick(dt) {
      state = tickMouse(state, dt, camera);
    },

    dispose() {
      target.removeEventListener('pointermove', onPointerMove);
      target.removeEventListener('pointerdown', onPointerDown);
      target.removeEventListener('pointerup', onPointerUp);
      target.removeEventListener('pointercancel', onCancel);
      target.removeEventListener('lostpointercapture', onCancel);
      target.removeEventListener('pointerleave', onLeave);
      target.removeEventListener('blur', onBlur);
      target.removeEventListener('contextmenu', onContextMenu);
      target.removeEventListener('wheel', onWheel);
      state = initialMouse(camera);
    },
  };
}
