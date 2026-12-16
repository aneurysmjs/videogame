import { describe, expect, it } from 'vitest';
import { type CameraSettings, orbitOf, radians } from '@/modules/game/lib/camera';
import { TEST_CAMERA } from '@/modules/game/lib/fixtures';
import {
  blurMouse,
  buttonChanged,
  buttonDown,
  buttonUp,
  initialMouse,
  lookFrom,
  MOUSE,
  type MouseState,
  pointerMove,
  readTrigger,
  releaseTrigger,
  retuneMouse,
} from '@/modules/game/lib/mouse';
import { ORBIT_LIMITS } from '@/modules/game/lib/orbit';

/** The camera at its normal view, and the mouse as a game starts with it. */
const DEFAULT_ORBIT = orbitOf(TEST_CAMERA);
const INITIAL_MOUSE = initialMouse(TEST_CAMERA);
const AT_TOP = radians(TEST_CAMERA.tiltAtTop);
const AT_BOTTOM = radians(TEST_CAMERA.tiltAtBottom);
/** Radians the test camera turns for a pixel of mouse movement. */
const PER_PIXEL = radians(TEST_CAMERA.mouseSpeed) / 100;

const LOCKED = true;
const UNLOCKED = false;

/** The mouse moved `movementX`, `movementY` pixels, with the test camera's limits. */
function moved(state: MouseState, movementX: number, movementY = 0): MouseState {
  return pointerMove(state, { movementX, movementY }, TEST_CAMERA);
}

describe('aiming with the mouse', () => {
  it('turns right with the mouse moved right, and left with it moved left', () => {
    // Negative yaw turns right.
    expect(moved(INITIAL_MOUSE, 100).orbit.yaw).toBeCloseTo(DEFAULT_ORBIT.yaw - 100 * PER_PIXEL);
    expect(moved(INITIAL_MOUSE, -100).orbit.yaw).toBeCloseTo(DEFAULT_ORBIT.yaw + 100 * PER_PIXEL);
  });

  it('looks up with the mouse moved up, and down with it moved down', () => {
    const up = moved(INITIAL_MOUSE, 0, -20);
    const down = moved(INITIAL_MOUSE, 0, 20);

    // The orbit's pitch is the camera's height: looking up brings it lower.
    expect(up.orbit.pitch).toBeCloseTo(DEFAULT_ORBIT.pitch - 20 * PER_PIXEL);
    expect(down.orbit.pitch).toBeCloseTo(DEFAULT_ORBIT.pitch + 20 * PER_PIXEL);
    expect(up.orbit.yaw).toBe(DEFAULT_ORBIT.yaw);
  });

  it('looks up past level, the camera below her head, when the camera lets it', () => {
    const lookingUp = { ...TEST_CAMERA, tiltAtTop: -60 };
    let state = INITIAL_MOUSE;
    for (let i = 0; i < 40; i++) {
      state = pointerMove(state, { movementX: 0, movementY: -100 }, lookingUp);
    }

    expect(state.orbit.pitch).toBeCloseTo(radians(-60));
  });

  it('turns as fast as the camera’s mouse speed says', () => {
    const quick = pointerMove(
      INITIAL_MOUSE,
      { movementX: 100, movementY: 0 },
      {
        ...TEST_CAMERA,
        mouseSpeed: 30,
      },
    );

    expect(quick.orbit.yaw).toBeCloseTo(DEFAULT_ORBIT.yaw - radians(30));
  });

  it('adds the movement up, as a locked pointer lets it', () => {
    let state = INITIAL_MOUSE;
    for (let i = 0; i < 10; i++) {
      state = moved(state, 12, 3);
    }

    expect(state.orbit.yaw).toBeCloseTo(moved(INITIAL_MOUSE, 120, 0).orbit.yaw);
    expect(state.orbit.pitch).toBeCloseTo(DEFAULT_ORBIT.pitch + 30 * PER_PIXEL);
  });

  it('looks no further up or down than the camera may', () => {
    let up = INITIAL_MOUSE;
    let down = INITIAL_MOUSE;
    for (let i = 0; i < 40; i++) {
      up = moved(up, 0, -100);
      down = moved(down, 0, 100);
    }

    expect(up.orbit.pitch).toBeCloseTo(AT_TOP);
    expect(down.orbit.pitch).toBeCloseTo(AT_BOTTOM);
  });

  it('takes the limits from the camera it is given', () => {
    const narrow: CameraSettings = { ...TEST_CAMERA, tilt: 30, tiltAtTop: 20, tiltAtBottom: 40 };
    const start = initialMouse(narrow);

    expect(pointerMove(start, { movementX: 0, movementY: -150 }, narrow).orbit.pitch).toBeCloseTo(
      radians(20),
    );
    expect(pointerMove(start, { movementX: 0, movementY: 150 }, narrow).orbit.pitch).toBeCloseTo(
      radians(40),
    );
  });

  it('caps a single huge jump in movement', () => {
    const huge = moved(INITIAL_MOUSE, 5000, -5000);
    const atCap = moved(INITIAL_MOUSE, MOUSE.maxMovement, -MOUSE.maxMovement);

    expect(huge.orbit).toEqual(atCap.orbit);
  });

  it('changes nothing for a move of no distance', () => {
    expect(moved(INITIAL_MOUSE, 0, 0)).toBe(INITIAL_MOUSE);
  });
});

describe('the camera set up again under a game', () => {
  it('starts a game at its normal view', () => {
    const steep = { ...TEST_CAMERA, tilt: 50, distance: 6 };

    expect(initialMouse(steep).orbit).toEqual({ yaw: 0, pitch: radians(50), distance: 6 });
  });

  it('keeps the view it has when the new settings sit at the same distance', () => {
    const turned = moved(INITIAL_MOUSE, 100);
    const wider: CameraSettings = { ...TEST_CAMERA, fieldOfView: 80, tilt: 40 };

    expect(retuneMouse(turned, wider)).toBe(turned);
  });

  it('sits at the new distance, facing and tilted as it was', () => {
    const turned = moved(INITIAL_MOUSE, 100, 30);
    const further: CameraSettings = { ...TEST_CAMERA, distance: 9 };

    expect(retuneMouse(turned, further).orbit).toEqual({ ...turned.orbit, distance: 9 });
  });

  it('is kept at its distance by everything the mouse does: there is no zoom', () => {
    const turned = moved(moved(INITIAL_MOUSE, 140, -80), 30, 120);
    const fired = buttonUp(buttonDown(turned, 0, LOCKED), 0);

    expect(turned.orbit.yaw).not.toBe(DEFAULT_ORBIT.yaw);
    expect(turned.orbit.pitch).not.toBeCloseTo(DEFAULT_ORBIT.pitch);
    expect(turned.orbit.distance).toBe(TEST_CAMERA.distance);
    expect(fired.orbit.distance).toBe(TEST_CAMERA.distance);
  });

  it('is put at a tilt and a distance, facing as it did', () => {
    const turned = moved(INITIAL_MOUSE, 100);
    const shown = lookFrom(turned, { tilt: 60, distance: 12 });

    expect(shown.orbit).toEqual({ yaw: turned.orbit.yaw, pitch: radians(60), distance: 12 });
  });

  it('is never put straight under or over her', () => {
    expect(lookFrom(INITIAL_MOUSE, { tilt: -90, distance: 3 }).orbit.pitch).toBe(
      ORBIT_LIMITS.minPitch,
    );
    expect(lookFrom(INITIAL_MOUSE, { tilt: 90, distance: 3 }).orbit.pitch).toBe(
      ORBIT_LIMITS.maxPitch,
    );
  });

  it('stays where it was put until the mouse tilts it from there', () => {
    const shown = lookFrom(INITIAL_MOUSE, { tilt: 40, distance: 3.2 });

    expect(moved(shown, 0, -10).orbit.pitch).toBeCloseTo(radians(40) - 10 * PER_PIXEL);
  });
});

describe('the trigger (left button)', () => {
  const LEFT = 0;
  const RIGHT = 2;

  it('fires a click once, even when it is released before a step reads it', () => {
    const clicked = buttonUp(buttonDown(INITIAL_MOUSE, LEFT, LOCKED), LEFT);
    const first = readTrigger(clicked);

    expect(first.trigger).toEqual({ held: false, pressed: true, released: true });
    expect(readTrigger(first.state).trigger).toEqual({ held: false, pressed: false });
  });

  it('says once that it was let go of, and only when the player let go of it', () => {
    const down = readTrigger(buttonDown(INITIAL_MOUSE, LEFT, LOCKED)).state;
    const up = readTrigger(buttonUp(down, LEFT));

    expect(up.trigger).toEqual({ held: false, pressed: false, released: true });
    expect(readTrigger(up.state).trigger.released).toBeUndefined();
    // Taken away: the pointer cancelled, the lock or the focus lost, even with a release unread.
    expect(releaseTrigger(down).trigger.released).toBeUndefined();
    expect(blurMouse(down).trigger.released).toBeUndefined();
    expect(blurMouse(buttonUp(down, LEFT)).trigger.released).toBeUndefined();
  });

  it('stays held until the button is released', () => {
    const down = readTrigger(buttonDown(INITIAL_MOUSE, LEFT, LOCKED)).state;

    expect(readTrigger(down).trigger.held).toBe(true);
    expect(readTrigger(buttonUp(down, LEFT)).trigger.held).toBe(false);
  });

  it('does not fire for the click that locks the pointer', () => {
    expect(buttonDown(INITIAL_MOUSE, LEFT, UNLOCKED)).toBe(INITIAL_MOUSE);
  });

  it('ignores other buttons', () => {
    const MIDDLE = 1;

    expect(buttonDown(INITIAL_MOUSE, MIDDLE, LOCKED)).toBe(INITIAL_MOUSE);
    expect(readTrigger(buttonDown(INITIAL_MOUSE, RIGHT, LOCKED)).trigger).toEqual({
      held: false,
      pressed: false,
    });
  });

  it('lets go on a cancelled pointer, and when the lock or the focus is lost', () => {
    const held = buttonDown(INITIAL_MOUSE, LEFT, LOCKED);

    expect(releaseTrigger(held).trigger.held).toBe(false);
    expect(blurMouse(held).trigger).toEqual({ held: false, pressed: false });
  });

  it('never moves the camera', () => {
    const held = buttonDown(INITIAL_MOUSE, LEFT, LOCKED);

    expect(held.orbit).toBe(INITIAL_MOUSE.orbit);
  });
});

describe('the laser (right button)', () => {
  const LEFT = 0;
  const RIGHT = 2;
  /** `MouseEvent.buttons`: a bit for each button that is down. */
  const LEFT_DOWN = 1;
  const RIGHT_DOWN = 2;

  it('fires for as long as the button is held', () => {
    const held = buttonDown(INITIAL_MOUSE, RIGHT, LOCKED);

    expect(held.laser).toBe(true);
    expect(buttonUp(held, RIGHT).laser).toBe(false);
  });

  it('does not fire for the click that locks the pointer', () => {
    expect(buttonDown(INITIAL_MOUSE, RIGHT, UNLOCKED)).toBe(INITIAL_MOUSE);
  });

  it('leaves the trigger alone, and the trigger leaves it alone', () => {
    const both = buttonDown(buttonDown(INITIAL_MOUSE, RIGHT, LOCKED), LEFT, LOCKED);

    expect(buttonUp(both, LEFT).laser).toBe(true);
    expect(buttonUp(both, RIGHT).trigger.held).toBe(true);
  });

  it('lets go on a cancelled pointer, and when the lock or the focus is lost', () => {
    const held = buttonDown(INITIAL_MOUSE, RIGHT, LOCKED);

    expect(releaseTrigger(held).laser).toBe(false);
    expect(blurMouse(held).laser).toBe(false);
  });

  it('never moves the camera', () => {
    expect(buttonDown(INITIAL_MOUSE, RIGHT, LOCKED).orbit).toBe(INITIAL_MOUSE.orbit);
  });

  it('follows a second button pressed or let go while the first is down', () => {
    const shooting = readTrigger(buttonDown(INITIAL_MOUSE, LEFT, LOCKED)).state;
    const both = buttonChanged(shooting, {
      button: RIGHT,
      buttons: LEFT_DOWN | RIGHT_DOWN,
      locked: LOCKED,
    });
    const laserOnly = buttonChanged(both, { button: LEFT, buttons: RIGHT_DOWN, locked: LOCKED });

    expect(both.laser).toBe(true);
    expect(both.trigger.held).toBe(true);
    expect(laserOnly.laser).toBe(true);
    expect(laserOnly.trigger.held).toBe(false);
    expect(
      buttonChanged(laserOnly, { button: LEFT, buttons: LEFT_DOWN | RIGHT_DOWN, locked: LOCKED })
        .trigger,
    ).toEqual({
      held: true,
      pressed: true,
    });
  });

  it('changes nothing for a button that is already as reported, or one it does not use', () => {
    const shooting = readTrigger(buttonDown(INITIAL_MOUSE, LEFT, LOCKED)).state;

    // Still held: must not count as a second click.
    expect(buttonChanged(shooting, { button: LEFT, buttons: LEFT_DOWN, locked: LOCKED })).toBe(
      shooting,
    );
    expect(buttonChanged(shooting, { button: 1, buttons: LEFT_DOWN | 4, locked: LOCKED })).toBe(
      shooting,
    );
  });
});
