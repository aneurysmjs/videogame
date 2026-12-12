import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createMouseLook, type MouseLook } from '@/modules/game/engine/mouseLook';
import { orbitOf } from '@/modules/game/lib/camera';
import { TEST_CAMERA } from '@/modules/game/lib/fixtures';

// The mouse rules are tested on the pure functions (lib/mouse.test.ts). This covers the wheel's
// wiring: real DOM events in, the camera where it was, the page not moved under the game.
describe('createMouseLook', () => {
  let target: HTMLDivElement;
  let mouse: MouseLook;

  const scroll = (init: WheelEventInit) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  beforeEach(() => {
    target = document.createElement('div');
    target.tabIndex = 0;
    document.body.append(target);
    mouse = createMouseLook(target, TEST_CAMERA);
  });

  afterEach(() => {
    mouse.dispose();
    target.remove();
  });

  it('starts at the camera’s normal view', () => {
    expect(mouse.orbit()).toEqual(orbitOf(TEST_CAMERA));
  });

  it('does not zoom on the wheel, whichever way and however far it turns', () => {
    target.focus();
    scroll({ deltaY: 100 });
    scroll({ deltaY: 100_000 });
    scroll({ deltaY: -100_000 });
    scroll({ deltaY: -240, ctrlKey: true });
    mouse.tick(1 / 60);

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

  it('leaves the wheel to the page once disposed', () => {
    mouse.dispose();

    expect(scroll({ deltaY: 100 }).defaultPrevented).toBe(false);
  });
});
