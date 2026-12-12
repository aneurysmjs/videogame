import { describe, expect, it } from 'vitest';
import { type CameraSettings, orbitOf, radians } from '@/modules/game/lib/camera';
import { TEST_CAMERA } from '@/modules/game/lib/fixtures';
import {
  blurMouse,
  buttonChanged,
  buttonDown,
  buttonUp,
  type Cursor,
  edgeTurnRate,
  initialMouse,
  lookFrom,
  MOUSE,
  type MouseState,
  pitchForCursor,
  pointerLeave,
  pointerMove,
  readTrigger,
  releaseTrigger,
  retuneMouse,
  tickMouse,
} from '@/modules/game/lib/mouse';
import { ORBIT_LIMITS } from '@/modules/game/lib/orbit';

/** The camera at its normal view, and the mouse as a game starts with it. */
const DEFAULT_ORBIT = orbitOf(TEST_CAMERA);
const INITIAL_MOUSE = initialMouse(TEST_CAMERA);
const AT_TOP = radians(TEST_CAMERA.tiltAtTop);
const AT_BOTTOM = radians(TEST_CAMERA.tiltAtBottom);

const DT = 1 / 60;
const CENTER: Cursor = { x: 0, y: 0 };
const FOCUSED = true;
const UNFOCUSED = false;

const settle = (state: MouseState, seconds = 2) => {
  let next = state;
  for (let i = 0; i < seconds * 60; i++) {
    next = tickMouse(next, DT, TEST_CAMERA);
  }
  return next;
};

describe('pitchForCursor', () => {
  it('is the normal view with the cursor in the middle', () => {
    expect(pitchForCursor(0, TEST_CAMERA)).toBe(DEFAULT_ORBIT.pitch);
  });

  it('looks toward the horizon at the top and down at the bottom', () => {
    expect(pitchForCursor(-1, TEST_CAMERA)).toBeCloseTo(AT_TOP);
    expect(pitchForCursor(1, TEST_CAMERA)).toBeCloseTo(AT_BOTTOM);
    expect(pitchForCursor(-0.5, TEST_CAMERA)).toBeLessThan(DEFAULT_ORBIT.pitch);
    expect(pitchForCursor(0.5, TEST_CAMERA)).toBeGreaterThan(DEFAULT_ORBIT.pitch);
  });

  it('takes the three tilts from the camera it is given', () => {
    const steep: CameraSettings = { ...TEST_CAMERA, tilt: 40, tiltAtTop: 10, tiltAtBottom: 70 };

    expect(pitchForCursor(0, steep)).toBeCloseTo(radians(40));
    expect(pitchForCursor(-1, steep)).toBeCloseTo(radians(10));
    expect(pitchForCursor(1, steep)).toBeCloseTo(radians(70));
    expect(pitchForCursor(0.5, steep)).toBeCloseTo(radians(55));
  });

  it('never looks from overhead, even beyond the edges', () => {
    expect(pitchForCursor(5, TEST_CAMERA)).toBeLessThan(ORBIT_LIMITS.maxPitch);
    expect(pitchForCursor(-5, TEST_CAMERA)).toBeGreaterThanOrEqual(ORBIT_LIMITS.minPitch);
  });
});

describe('edgeTurnRate', () => {
  it('does not turn away from the edges', () => {
    expect(edgeTurnRate(0)).toBe(0);
    expect(edgeTurnRate(0.5)).toBe(0);
    expect(edgeTurnRate(-MOUSE.edgeZone)).toBe(0);
  });

  it('turns toward the side the cursor is on, faster nearer the edge', () => {
    // Negative yaw turns right.
    expect(edgeTurnRate(0.9)).toBeLessThan(0);
    expect(edgeTurnRate(-0.9)).toBeGreaterThan(0);
    expect(Math.abs(edgeTurnRate(0.95))).toBeGreaterThan(Math.abs(edgeTurnRate(0.85)));
    expect(edgeTurnRate(1)).toBeCloseTo(-MOUSE.edgeTurnSpeed);
    expect(edgeTurnRate(3)).toBeCloseTo(-MOUSE.edgeTurnSpeed);
  });
});

describe('aiming with the mouse', () => {
  it('settles on the normal view with the cursor resting in the middle, wherever it came from', () => {
    // The cursor enters from the top (the header) and travels down to the middle.
    let state = INITIAL_MOUSE;
    for (let y = -1; y <= 0; y += 0.05) {
      state = pointerMove(state, { movementX: 0, cursor: { x: 0, y } }, FOCUSED);
      state = tickMouse(state, DT, TEST_CAMERA);
    }
    state = pointerMove(state, { movementX: 0, cursor: CENTER }, FOCUSED);

    expect(settle(state).orbit.pitch).toBeCloseTo(DEFAULT_ORBIT.pitch);
  });

  it('turns with horizontal mouse movement', () => {
    const moved = pointerMove(INITIAL_MOUSE, { movementX: 100, cursor: CENTER }, FOCUSED);

    expect(moved.orbit.yaw).toBeCloseTo(DEFAULT_ORBIT.yaw - 100 * ORBIT_LIMITS.sensitivity);
  });

  it('caps a single huge jump in movement', () => {
    const huge = pointerMove(INITIAL_MOUSE, { movementX: 5000, cursor: CENTER }, FOCUSED);
    const atCap = pointerMove(
      INITIAL_MOUSE,
      { movementX: MOUSE.maxMovement, cursor: CENTER },
      FOCUSED,
    );

    expect(huge.orbit.yaw).toBeCloseTo(atCap.orbit.yaw);
  });

  it('keeps turning while the cursor rests near an edge', () => {
    const atEdge = pointerMove(INITIAL_MOUSE, { movementX: 0, cursor: { x: 0.95, y: 0 } }, FOCUSED);
    const later = settle(atEdge, 1);

    expect(later.orbit.yaw).toBeLessThan(-1);
  });

  it('eases the tilt rather than jumping', () => {
    const atBottom = pointerMove(INITIAL_MOUSE, { movementX: 0, cursor: { x: 0, y: 1 } }, FOCUSED);
    const oneFrame = tickMouse(atBottom, DT, TEST_CAMERA);

    expect(oneFrame.orbit.pitch).toBeGreaterThan(DEFAULT_ORBIT.pitch);
    expect(oneFrame.orbit.pitch).toBeLessThan(AT_BOTTOM);
    expect(settle(atBottom).orbit.pitch).toBeCloseTo(AT_BOTTOM);
  });
});

describe('when the game is not being aimed at', () => {
  const atEdge = pointerMove(INITIAL_MOUSE, { movementX: 0, cursor: { x: 1, y: 1 } }, FOCUSED);

  it('ignores the mouse while the game has no focus', () => {
    const moved = pointerMove(INITIAL_MOUSE, { movementX: 100, cursor: CENTER }, UNFOCUSED);

    expect(moved).toBe(INITIAL_MOUSE);
  });

  it('stops turning and holds the view once the cursor leaves', () => {
    const left = pointerLeave(settle(atEdge, 0.5));
    const later = settle(left, 1);

    expect(later.orbit).toBe(left.orbit);
  });

  it('forgets the cursor when focus is lost mid-move', () => {
    const blurred = pointerMove(atEdge, { movementX: 10, cursor: CENTER }, UNFOCUSED);

    expect(blurred.cursor).toBeNull();
    expect(settle(blurred).orbit).toBe(blurred.orbit);
  });

  it('does nothing per frame before the mouse has moved', () => {
    expect(tickMouse(INITIAL_MOUSE, DT, TEST_CAMERA)).toBe(INITIAL_MOUSE);
  });
});

describe('the camera set up again under a game', () => {
  it('starts a game at its normal view', () => {
    const steep = { ...TEST_CAMERA, tilt: 50, distance: 6 };

    expect(initialMouse(steep).orbit).toEqual({ yaw: 0, pitch: radians(50), distance: 6 });
  });

  it('keeps the view it has when the new settings sit at the same distance', () => {
    const turned = pointerMove(INITIAL_MOUSE, { movementX: 100, cursor: CENTER }, FOCUSED);
    const wider: CameraSettings = { ...TEST_CAMERA, fieldOfView: 80, tilt: 40 };

    expect(retuneMouse(turned, wider)).toBe(turned);
  });

  it('sits at the new distance, facing and tilted as it was', () => {
    const turned = settle(pointerMove(INITIAL_MOUSE, { movementX: 100, cursor: CENTER }, FOCUSED));
    const further: CameraSettings = { ...TEST_CAMERA, distance: 9 };

    expect(retuneMouse(turned, further).orbit).toEqual({ ...turned.orbit, distance: 9 });
    expect(retuneMouse(turned, further).cursor).toBe(turned.cursor);
  });

  it('is kept at its distance by everything the mouse does: there is no zoom', () => {
    const moved = settle(
      pointerMove(INITIAL_MOUSE, { movementX: 140, cursor: { x: 0.95, y: -0.8 } }, FOCUSED),
    );
    const fired = buttonUp(buttonDown(moved, 0, FOCUSED), 0);

    expect(moved.orbit.yaw).not.toBe(DEFAULT_ORBIT.yaw);
    expect(moved.orbit.pitch).not.toBeCloseTo(DEFAULT_ORBIT.pitch);
    expect(moved.orbit.distance).toBe(TEST_CAMERA.distance);
    expect(fired.orbit.distance).toBe(TEST_CAMERA.distance);
  });

  it('is put at a tilt and a distance, facing as it did', () => {
    const turned = pointerMove(INITIAL_MOUSE, { movementX: 100, cursor: CENTER }, FOCUSED);
    const shown = lookFrom(turned, { tilt: 60, distance: 12 });

    expect(shown.orbit).toEqual({ yaw: turned.orbit.yaw, pitch: radians(60), distance: 12 });
    expect(shown.cursor).toBe(turned.cursor);
  });

  it('is never put level or overhead', () => {
    expect(lookFrom(INITIAL_MOUSE, { tilt: 0, distance: 3 }).orbit.pitch).toBe(
      ORBIT_LIMITS.minPitch,
    );
    expect(lookFrom(INITIAL_MOUSE, { tilt: 90, distance: 3 }).orbit.pitch).toBe(
      ORBIT_LIMITS.maxPitch,
    );
  });

  it("goes back to the cursor's tilt once the cursor is over the game again", () => {
    const shown = lookFrom(INITIAL_MOUSE, { tilt: 60, distance: 3.2 });
    const back = pointerMove(shown, { movementX: 0, cursor: CENTER }, FOCUSED);

    expect(settle(shown).orbit.pitch).toBeCloseTo(radians(60));
    expect(settle(back).orbit.pitch).toBeCloseTo(DEFAULT_ORBIT.pitch);
  });
});

describe('the trigger (left button)', () => {
  const LEFT = 0;
  const RIGHT = 2;

  it('fires a click once, even when it is released before a step reads it', () => {
    const clicked = buttonUp(buttonDown(INITIAL_MOUSE, LEFT, FOCUSED), LEFT);
    const first = readTrigger(clicked);

    expect(first.trigger).toEqual({ held: false, pressed: true });
    expect(readTrigger(first.state).trigger).toEqual({ held: false, pressed: false });
  });

  it('stays held until the button is released', () => {
    const down = readTrigger(buttonDown(INITIAL_MOUSE, LEFT, FOCUSED)).state;

    expect(readTrigger(down).trigger.held).toBe(true);
    expect(readTrigger(buttonUp(down, LEFT)).trigger.held).toBe(false);
  });

  it('does not fire for the click that focuses the game', () => {
    expect(buttonDown(INITIAL_MOUSE, LEFT, UNFOCUSED)).toBe(INITIAL_MOUSE);
  });

  it('ignores other buttons', () => {
    const MIDDLE = 1;

    expect(buttonDown(INITIAL_MOUSE, MIDDLE, FOCUSED)).toBe(INITIAL_MOUSE);
    expect(readTrigger(buttonDown(INITIAL_MOUSE, RIGHT, FOCUSED)).trigger).toEqual({
      held: false,
      pressed: false,
    });
  });

  it('lets go on a cancelled pointer, and when the game loses focus', () => {
    const held = buttonDown(INITIAL_MOUSE, LEFT, FOCUSED);

    expect(releaseTrigger(held).trigger.held).toBe(false);
    expect(blurMouse(held).trigger).toEqual({ held: false, pressed: false });
  });

  it('never moves the camera', () => {
    const held = buttonDown(INITIAL_MOUSE, LEFT, FOCUSED);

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
    const held = buttonDown(INITIAL_MOUSE, RIGHT, FOCUSED);

    expect(held.laser).toBe(true);
    expect(buttonUp(held, RIGHT).laser).toBe(false);
  });

  it('does not fire for the click that focuses the game', () => {
    expect(buttonDown(INITIAL_MOUSE, RIGHT, UNFOCUSED)).toBe(INITIAL_MOUSE);
  });

  it('leaves the trigger alone, and the trigger leaves it alone', () => {
    const both = buttonDown(buttonDown(INITIAL_MOUSE, RIGHT, FOCUSED), LEFT, FOCUSED);

    expect(buttonUp(both, LEFT).laser).toBe(true);
    expect(buttonUp(both, RIGHT).trigger.held).toBe(true);
  });

  it('lets go on a cancelled pointer, and when the game loses focus', () => {
    const held = buttonDown(INITIAL_MOUSE, RIGHT, FOCUSED);

    expect(releaseTrigger(held).laser).toBe(false);
    expect(blurMouse(held).laser).toBe(false);
  });

  it('never moves the camera', () => {
    expect(buttonDown(INITIAL_MOUSE, RIGHT, FOCUSED).orbit).toBe(INITIAL_MOUSE.orbit);
  });

  it('follows a second button pressed or let go while the first is down', () => {
    const shooting = readTrigger(buttonDown(INITIAL_MOUSE, LEFT, FOCUSED)).state;
    const both = buttonChanged(shooting, {
      button: RIGHT,
      buttons: LEFT_DOWN | RIGHT_DOWN,
      focused: FOCUSED,
    });
    const laserOnly = buttonChanged(both, { button: LEFT, buttons: RIGHT_DOWN, focused: FOCUSED });

    expect(both.laser).toBe(true);
    expect(both.trigger.held).toBe(true);
    expect(laserOnly.laser).toBe(true);
    expect(laserOnly.trigger.held).toBe(false);
    expect(
      buttonChanged(laserOnly, { button: LEFT, buttons: LEFT_DOWN | RIGHT_DOWN, focused: FOCUSED })
        .trigger,
    ).toEqual({
      held: true,
      pressed: true,
    });
  });

  it('changes nothing for a button that is already as reported, or one it does not use', () => {
    const shooting = readTrigger(buttonDown(INITIAL_MOUSE, LEFT, FOCUSED)).state;

    // Still held: must not count as a second click.
    expect(buttonChanged(shooting, { button: LEFT, buttons: LEFT_DOWN, focused: FOCUSED })).toBe(
      shooting,
    );
    expect(buttonChanged(shooting, { button: 1, buttons: LEFT_DOWN | 4, focused: FOCUSED })).toBe(
      shooting,
    );
  });
});
