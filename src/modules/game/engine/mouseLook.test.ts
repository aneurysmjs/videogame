import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { createMouseLook, type MouseLook } from '@/modules/game/engine/mouseLook';
import { orbitOf } from '@/modules/game/lib/camera';
import { TEST_CAMERA } from '@/modules/game/lib/fixtures';
import { aimingAt, initialMouse, type Movement, pointerMove } from '@/modules/game/lib/mouse';

/** What a pointer event says: its button, which are down, and how far it moved. */
interface PointerInit {
  button?: number;
  buttons?: number;
  movementX?: number;
  movementY?: number;
}

// The mouse rules are tested on the pure functions (lib/mouse.test.ts). This covers the wiring:
// real DOM events in, the pointer locked by a click and let go of, the wheel taken from the page.
// jsdom has no Pointer Lock: the test plays the browser's part.
describe('createMouseLook', () => {
  let target: HTMLDivElement;
  let mouse: MouseLook;
  let lockChanged: Mock<(locked: boolean) => void>;
  let lockedTo: Element | null;

  /** The browser locks the pointer to `element`, or lets it go (`null`), and says so. */
  const setLock = (element: Element | null) => {
    lockedTo = element;
    document.dispatchEvent(new Event('pointerlockchange'));
  };

  const pointer = (type: string, { button = -1, buttons = 0, movementX = 0, movementY = 0 }) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button, buttons });
    // jsdom's mouse events have no movement: it is the Pointer Lock spec's.
    Object.defineProperties(event, {
      movementX: { value: movementX },
      movementY: { value: movementY },
    });
    target.dispatchEvent(event);
  };

  const move = (movement: Movement) => pointer('pointermove', movement);
  const press = (init: PointerInit) => pointer('pointerdown', { buttons: 1, ...init });

  const scroll = (init: WheelEventInit) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  beforeEach(() => {
    lockedTo = null;
    Object.defineProperty(document, 'pointerLockElement', {
      configurable: true,
      get: () => lockedTo,
    });
    document.exitPointerLock = vi.fn<() => void>(() => setLock(null));
    target = document.createElement('div');
    target.tabIndex = 0;
    target.requestPointerLock = vi.fn<() => Promise<void>>(async () => setLock(target));
    document.body.append(target);
    lockChanged = vi.fn<(locked: boolean) => void>();
    mouse = createMouseLook(target, { camera: TEST_CAMERA, onLockChange: lockChanged });
  });

  afterEach(() => {
    mouse.dispose();
    target.remove();
    Reflect.deleteProperty(document, 'pointerLockElement');
  });

  it('starts at the camera’s normal view, with the mouse free', () => {
    expect(mouse.orbit()).toEqual(orbitOf(TEST_CAMERA));
    expect(lockChanged).not.toHaveBeenCalled();
  });

  it('takes the mouse on a click, and that click does not fire', () => {
    press({ button: 0 });

    expect(target.requestPointerLock).toHaveBeenCalledTimes(1);
    expect(target).toHaveFocus();
    expect(lockChanged).toHaveBeenCalledExactlyOnceWith(true);
    expect(mouse.readTrigger()).toEqual({ held: false, pressed: false });
  });

  it('turns and tilts the camera only while the pointer is locked', () => {
    move({ movementX: 40, movementY: 10 });
    expect(mouse.orbit()).toEqual(orbitOf(TEST_CAMERA));

    mouse.lock();
    move({ movementX: 40, movementY: 10 });

    const expected = pointerMove(
      initialMouse(TEST_CAMERA),
      { movementX: 40, movementY: 10 },
      TEST_CAMERA,
    );
    expect(mouse.orbit()).toEqual(expected.orbit);
  });

  it('turns at the speed of the weapon in her hand, once told it', () => {
    mouse.lock();
    mouse.setAimSpeed(0.5);
    move({ movementX: 40, movementY: 10 });

    const expected = pointerMove(
      initialMouse(TEST_CAMERA),
      { movementX: 40, movementY: 10 },
      aimingAt(TEST_CAMERA, 0.5),
    );
    expect(mouse.orbit()).toEqual(expected.orbit);
  });

  it('fires while locked, whatever the right button does, and lets go when the lock is lost', () => {
    mouse.lock();
    press({ button: 0 });
    press({ button: 2, buttons: 3 });

    expect(mouse.readTrigger()).toEqual({ held: true, pressed: true });

    // Escape, or another window: the browser lets go of the pointer.
    setLock(null);

    expect(lockChanged).toHaveBeenLastCalledWith(false);
    expect(mouse.readTrigger()).toEqual({ held: false, pressed: false });
  });

  it('holds the scope while the right button is down, and only while the pointer is locked', () => {
    press({ button: 2, buttons: 2 });
    // That click only took the mouse.
    expect(mouse.scoping()).toBe(false);

    press({ button: 2, buttons: 2 });
    expect(mouse.scoping()).toBe(true);

    pointer('pointerup', { button: 2, buttons: 0 });
    expect(mouse.scoping()).toBe(false);
  });

  it('lets go of the scope when the lock is lost, the focus goes or the pointer is cancelled', () => {
    mouse.lock();
    press({ button: 2, buttons: 2 });
    setLock(null);
    expect(mouse.scoping()).toBe(false);

    mouse.lock();
    press({ button: 2, buttons: 2 });
    target.dispatchEvent(new FocusEvent('blur'));
    expect(mouse.scoping()).toBe(false);

    press({ button: 2, buttons: 2 });
    pointer('pointercancel', {});
    expect(mouse.scoping()).toBe(false);
  });

  it('is not told of a lock on another element', () => {
    setLock(document.body);

    expect(lockChanged).not.toHaveBeenCalled();
    move({ movementX: 40, movementY: 10 });
    expect(mouse.orbit()).toEqual(orbitOf(TEST_CAMERA));
  });

  it('does not zoom on the wheel, whichever way and however far it turns', () => {
    mouse.lock();
    scroll({ deltaY: 100 });
    scroll({ deltaY: 100_000 });
    scroll({ deltaY: -100_000 });
    scroll({ deltaY: -240, ctrlKey: true });

    expect(mouse.orbit()).toEqual(orbitOf(TEST_CAMERA));
  });

  it('takes the wheel all the same, so the page does not scroll or zoom under the game', () => {
    expect(scroll({ deltaY: 100 }).defaultPrevented).toBe(true);
    expect(scroll({ deltaY: -100, ctrlKey: true }).defaultPrevented).toBe(true);
  });

  it('sits at the distance of the settings it is given, and the wheel does not move it', () => {
    mouse.setCamera({ ...TEST_CAMERA, distance: 9 });
    scroll({ deltaY: -100_000 });

    expect(mouse.orbit()).toEqual({ ...orbitOf(TEST_CAMERA), distance: 9 });
  });

  it('lets go of the pointer once disposed, without saying so, and leaves the wheel to the page', () => {
    mouse.lock();
    mouse.dispose();

    expect(document.exitPointerLock).toHaveBeenCalledTimes(1);
    expect(lockChanged).toHaveBeenCalledExactlyOnceWith(true);
    expect(scroll({ deltaY: 100 }).defaultPrevented).toBe(false);
  });
});
