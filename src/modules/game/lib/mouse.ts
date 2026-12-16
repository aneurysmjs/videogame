import { type CameraSettings, type CameraView, orbitOf, radians } from '@/modules/game/lib/camera';
import { look, ORBIT_LIMITS, type Orbit } from '@/modules/game/lib/orbit';
import type { Trigger } from '@/modules/game/lib/shooting';

/**
 * Mouse aiming with a locked pointer, as in any third-person shooter, as plain data plus pure
 * transitions.
 *
 * - **The pointer is locked to the game while she plays** (`engine/mouseLook.ts`): no cursor, a
 *   crosshair in the middle of the view, and what is under it is what she aims at.
 * - **Moving the mouse turns the camera and tilts it**: right turns right, up looks up, at the
 *   camera's `mouseSpeed`. The movement adds up, as it can with a locked pointer (nothing boxes
 *   it in), between how far up and down the camera may look (`tiltAtTop`, `tiltAtBottom`). Each
 *   event's movement is capped against browser glitches.
 * - **The left button is the trigger**, and never moves the camera. A press is remembered until a
 *   physics step reads it, so even a click shorter than a frame fires. The click that locks the
 *   pointer doesn't fire.
 * - **The right button fires the laser** for as long as it is held, and doesn't move the camera
 *   either.
 * - Nothing of it happens while the pointer is not locked: the engine feeds movement and buttons
 *   in only while it is, and lets go of both when the lock is lost.
 *
 * The normal view, where a game starts, and the limits are the camera's settings
 * (`CameraSettings`, content): the transitions that need them take them. **The wheel does
 * nothing**: the camera stays at its settings' distance, and only a block in its way brings it
 * nearer (`lib/cameraCollision.ts`).
 *
 * No DOM: `engine/mouseLook.ts` feeds real events in.
 */

export interface MouseState {
  orbit: Orbit;
  trigger: Trigger;
  /** The right button is down: the laser fires while it is. */
  laser: boolean;
}

/** How far the mouse moved in one event, in pixels: right and down are positive. */
export interface Movement {
  movementX: number;
  movementY: number;
}

export const MOUSE = {
  /**
   * The most one event may move, in pixels. Browsers occasionally report a jump (the lock taken
   * again, a stalled frame), which would otherwise whip the camera round.
   */
  maxMovement: 150,
} as const;

const RELEASED: Trigger = { held: false, pressed: false };

/** The mouse as a game starts: the camera at its normal view, nothing held. */
export function initialMouse(camera: CameraView): MouseState {
  return { orbit: orbitOf(camera), trigger: RELEASED, laser: false };
}

const LEFT_BUTTON = 0;
const RIGHT_BUTTON = 2;
/** Each button's bit in `MouseEvent.buttons`, which says what is held down right now. */
const BUTTON_BITS: Record<number, number> = { [LEFT_BUTTON]: 1, [RIGHT_BUTTON]: 2 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * What the camera's settings say of the mouse: how fast it turns the camera, and how far up and
 * down it may tilt it.
 */
export type MouseSettings = Pick<CameraSettings, 'mouseSpeed' | 'tiltAtTop' | 'tiltAtBottom'>;

/**
 * The mouse moved over the game while the pointer is locked: the camera turns with it and tilts,
 * `mouseSpeed` degrees for 100 pixels, never further up than `tiltAtTop` nor further down than
 * `tiltAtBottom`.
 */
export function pointerMove(
  state: MouseState,
  { movementX, movementY }: Movement,
  { mouseSpeed, tiltAtTop, tiltAtBottom }: MouseSettings,
): MouseState {
  const dx = clamp(movementX, -MOUSE.maxMovement, MOUSE.maxMovement);
  const dy = clamp(movementY, -MOUSE.maxMovement, MOUSE.maxMovement);

  if (dx === 0 && dy === 0) {
    return state;
  }

  const perPixel = radians(mouseSpeed) / 100;
  const turned = look(state.orbit, dx * perPixel, dy * perPixel);
  const highest = radians(Math.min(tiltAtTop, tiltAtBottom));
  const lowest = radians(Math.max(tiltAtTop, tiltAtBottom));

  return { ...state, orbit: { ...turned, pitch: clamp(turned.pitch, highest, lowest) } };
}

/** The camera's distance, of its settings. */
export type CameraDistance = Pick<CameraSettings, 'distance'>;

/**
 * The camera's settings changed under a game: it sits at their distance from now on, facing and
 * tilted as it was.
 */
export function retuneMouse(state: MouseState, { distance }: CameraDistance): MouseState {
  return distance === state.orbit.distance
    ? state
    : { ...state, orbit: { ...state.orbit, distance } };
}

/**
 * Put the camera at `view` (a tilt and a distance), facing as it does: the workbench shows what
 * a setting does. The mouse tilts it from there.
 */
export function lookFrom(state: MouseState, view: CameraView): MouseState {
  const { pitch, distance } = orbitOf(view);

  return {
    ...state,
    orbit: {
      yaw: state.orbit.yaw,
      pitch: clamp(pitch, ORBIT_LIMITS.minPitch, ORBIT_LIMITS.maxPitch),
      distance,
    },
  };
}

/**
 * A mouse button went down. The left button pulls the trigger and the right one fires the laser,
 * but only while the pointer is locked: the click that locks it is just that.
 */
export function buttonDown(state: MouseState, button: number, locked: boolean): MouseState {
  if (!locked) {
    return state;
  }

  if (button === LEFT_BUTTON) {
    return { ...state, trigger: { held: true, pressed: true } };
  }

  return button === RIGHT_BUTTON && !state.laser ? { ...state, laser: true } : state;
}

/** A mouse button came up. A click not yet read still fires. */
export function buttonUp(state: MouseState, button: number): MouseState {
  if (button === LEFT_BUTTON) {
    return state.trigger.held
      ? { ...state, trigger: { ...state.trigger, held: false, released: true } }
      : state;
  }

  return button === RIGHT_BUTTON && state.laser ? { ...state, laser: false } : state;
}

export interface ButtonChangedParams {
  button: number;
  buttons: number;
  locked: boolean;
}

/**
 * A button changed while another was already down. Browsers report that as a move rather than
 * as a press or a release, saying which button it was (`button`) and which are down now
 * (`buttons`, a bit each). A button that is already as reported changes nothing.
 */
export function buttonChanged(
  state: MouseState,
  { button, buttons, locked }: ButtonChangedParams,
): MouseState {
  const bit = BUTTON_BITS[button];

  if (bit === undefined) {
    return state;
  }

  const down = (buttons & bit) !== 0;
  const was = button === LEFT_BUTTON ? state.trigger.held : state.laser;

  if (down === was) {
    return state;
  }

  return down ? buttonDown(state, button, locked) : buttonUp(state, button);
}

/**
 * Let go of every button: for a cancelled pointer, which reports no button. A click not yet read
 * still fires, but the player did not let go of anything (`Trigger.released`).
 */
export function releaseTrigger(state: MouseState): MouseState {
  const { trigger } = state;

  return buttonUp(
    trigger.held ? { ...state, trigger: { ...trigger, held: false } } : state,
    RIGHT_BUTTON,
  );
}

export interface TriggerRead {
  trigger: Trigger;
  state: MouseState;
}

/** The trigger for one physics step; consumes the press and the release, each reported once. */
export function readTrigger(state: MouseState): TriggerRead {
  const { trigger } = state;

  return {
    trigger,
    state:
      trigger.pressed || trigger.released
        ? { ...state, trigger: { held: trigger.held, pressed: false } }
        : state,
  };
}

/** The pointer was let go, or the game lost focus: let go of the trigger and the laser. */
export function blurMouse(state: MouseState): MouseState {
  if (state.trigger === RELEASED && !state.laser) {
    return state;
  }

  return { ...state, trigger: RELEASED, laser: false };
}
