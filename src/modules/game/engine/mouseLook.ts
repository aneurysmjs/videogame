import type { CameraSettings, CameraView } from '@/modules/game/lib/camera';
import {
  aimingAt,
  blurMouse,
  buttonChanged,
  buttonDown,
  buttonUp,
  initialMouse,
  lookFrom,
  type MouseState,
  pointerMove,
  readTrigger,
  releaseTrigger,
  retuneMouse,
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
  /**
   * How fast the mouse aims from now on: `speed` times the camera's `mouseSpeed` (the weapon in
   * her hand's `aim`, `aimingAt`). 1 until told.
   */
  setAimSpeed(speed: number): void;
  /**
   * Take the mouse: focus the game and lock the pointer to it. Browsers lock it only from a
   * click or a key (not Escape), so call it from one.
   */
  lock(): void;
  /** The trigger for one physics step. Consumes a click, so it is reported once. */
  readTrigger(): Trigger;
  /**
   * Whether the right button is held: she looks through the scope of the weapon in her hand, if it
   * has one (`lib/scope.ts`). Let go of with the lock, the focus or a cancelled pointer.
   */
  scoping(): boolean;
  dispose(): void;
}

export interface MouseLookParams {
  /** How the camera is set up (its normal view, how far up and down it looks). */
  camera: CameraSettings;
  /** The pointer was locked to the game, or let go (Escape, another window, `dispose`). */
  onLockChange?: (locked: boolean) => void;
}

/**
 * Wire the mouse to the game: aiming the orbit camera and the trigger. All decisions are the pure
 * transitions in `lib/mouse.ts`; this only feeds them the events and holds the latest state. The
 * game starts at the camera's normal view.
 *
 * **A click on the game locks the pointer to it** (the Pointer Lock API), as in any third-person
 * shooter: the cursor disappears, the mouse turns and tilts the camera however far it goes, and
 * the crosshair in the middle of the view is the aim. That click only takes the mouse; it does
 * not fire. Escape lets go of it (the browser's own rule), and so does leaving the window. While
 * it is not locked the mouse does nothing to the game: movement and buttons are fed in only
 * while it is, and both are let go of when the lock is lost.
 *
 * No pointer capture: a locked pointer already sends every event here, and capturing it throws.
 * The right button, held, looks through the scope of the weapon in her hand (`scoping`), and the
 * game's element shows no context menu.
 */
export function createMouseLook(
  target: HTMLElement,
  { camera: settings, onLockChange }: MouseLookParams,
): MouseLook {
  let camera = settings;
  let state: MouseState = initialMouse(camera);
  let locked = false;
  /** The share of the camera's mouse speed the mouse aims at now. */
  let aimSpeed = 1;

  const lock = () => {
    target.focus({ preventScroll: true });
    // Refused when let go of a moment ago, or not from a click: the next click tries again. Some
    // browsers return no promise, and jsdom has no Pointer Lock.
    target.requestPointerLock?.()?.catch(() => undefined);
  };

  const onLockChanged = () => {
    const now = document.pointerLockElement === target;

    if (now === locked) {
      return;
    }

    locked = now;

    if (!locked) {
      state = blurMouse(state);
    }

    onLockChange?.(locked);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!locked) {
      return;
    }

    // A second button pressed or let go while one is down arrives here, not as a down or an up.
    if (event.button !== -1) {
      state = buttonChanged(state, { button: event.button, buttons: event.buttons, locked });
    }

    state = pointerMove(
      state,
      { movementX: event.movementX, movementY: event.movementY },
      aimingAt(camera, aimSpeed),
    );
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!locked) {
      lock();

      return;
    }

    state = buttonDown(state, event.button, locked);
  };

  const onPointerUp = (event: PointerEvent) => {
    state = buttonUp(state, event.button);
  };

  // A cancelled pointer reports no button: just let go.
  const onCancel = () => {
    state = releaseTrigger(state);
  };

  const onBlur = () => {
    state = blurMouse(state);
  };

  // The right button looks through the scope (`scoping`), and opens no menu over the game.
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
  target.addEventListener('blur', onBlur);
  target.addEventListener('contextmenu', onContextMenu);
  // Not passive, or `preventDefault()` in the handler would be ignored.
  target.addEventListener('wheel', onWheel, { passive: false });
  document.addEventListener('pointerlockchange', onLockChanged);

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

    setAimSpeed(speed) {
      aimSpeed = speed;
    },

    lock,

    readTrigger() {
      const result = readTrigger(state);
      state = result.state;

      return result.trigger;
    },

    scoping: () => state.scope,

    dispose() {
      target.removeEventListener('pointermove', onPointerMove);
      target.removeEventListener('pointerdown', onPointerDown);
      target.removeEventListener('pointerup', onPointerUp);
      target.removeEventListener('pointercancel', onCancel);
      target.removeEventListener('blur', onBlur);
      target.removeEventListener('contextmenu', onContextMenu);
      target.removeEventListener('wheel', onWheel);
      document.removeEventListener('pointerlockchange', onLockChanged);

      // Nothing is told: whoever disposes the game knows it is gone.
      if (document.pointerLockElement === target) {
        document.exitPointerLock();
      }

      locked = false;
      state = initialMouse(camera);
    },
  };
}
