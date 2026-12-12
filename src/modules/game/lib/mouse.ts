import { type CameraSettings, type CameraView, orbitOf, radians } from '@/modules/game/lib/camera';
import { look, ORBIT_LIMITS, type Orbit, wrapAngle } from '@/modules/game/lib/orbit';
import type { Trigger } from '@/modules/game/lib/shooting';

/**
 * Mouse aiming without a locked pointer, as plain data plus pure transitions.
 *
 * A free cursor is stuck inside the game area, so the camera can't simply add up mouse movement:
 * the cursor would hit an edge, and the tilt would drift until a cursor resting in the middle meant
 * "looking down from above". Instead:
 *
 * - **Tilt follows where the cursor is.** The middle of the game area is the normal view, the top
 *   looks toward the horizon, the bottom looks down. Eased, so it never jitters. Same place, same
 *   view, every time.
 * - **Turning follows how the mouse moves**, as in any 3D game: move right, turn right.
 * - **Near the left or right edge the camera keeps turning**, faster the closer the cursor is to
 *   the edge, so a full turn never runs out of room.
 * - Nothing happens while the game doesn't have focus or the cursor is outside it, so the camera
 *   is never left spinning.
 * - **The left button is the trigger**, and never moves the camera. A press is remembered until a
 *   physics step reads it, so even a click shorter than a frame fires. The click that focuses the
 *   game doesn't fire.
 * - **The right button fires the laser** for as long as it is held, and doesn't move the camera
 *   either.
 *
 * The normal view and the tilts at the top and the bottom are the camera's settings
 * (`CameraSettings`, content): the transitions that need them take them. **The wheel does
 * nothing**: the camera stays at its settings' distance, and only a block in its way brings it
 * nearer (`lib/cameraCollision.ts`).
 *
 * No DOM: `engine/mouseLook.ts` feeds real events in and calls `tickMouse` every frame.
 */

/** The cursor's position over the game area, from its center: -1 to 1 on each axis, +y is down. */
export interface Cursor {
  x: number;
  y: number;
}

export interface MouseState {
  orbit: Orbit;
  /** Where the cursor is over the focused game, or `null` when it isn't over it (or no focus). */
  cursor: Cursor | null;
  trigger: Trigger;
  /** The right button is down: the laser fires while it is. */
  laser: boolean;
}

export interface PointerInput {
  movementX: number;
  cursor: Cursor;
}

export const MOUSE = {
  /**
   * The most one event may turn, in pixels. Browsers occasionally report a jump (the pointer
   * re-entering the window, a stalled frame), which would otherwise whip the camera round.
   */
  maxMovement: 150,
  /** How fast the tilt catches up with the cursor, per second. */
  pitchEaseRate: 10,
  /** Beyond this distance from the center (0–1), the camera keeps turning toward that side. */
  edgeZone: 0.75,
  /** Turn speed with the cursor right at the edge, radians per second. */
  edgeTurnSpeed: 2.4,
} as const;

const RELEASED: Trigger = { held: false, pressed: false };

/** The mouse as a game starts: the camera at its normal view, nothing held. */
export function initialMouse(camera: CameraView): MouseState {
  return { orbit: orbitOf(camera), cursor: null, trigger: RELEASED, laser: false };
}

const LEFT_BUTTON = 0;
const RIGHT_BUTTON = 2;
/** Each button's bit in `MouseEvent.buttons`, which says what is held down right now. */
const BUTTON_BITS: Record<number, number> = { [LEFT_BUTTON]: 1, [RIGHT_BUTTON]: 2 };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The camera's tilt at the normal view, and with the cursor at the top and the bottom. */
export type CursorTilt = Pick<CameraSettings, 'tilt' | 'tiltAtTop' | 'tiltAtBottom'>;

/**
 * The tilt (radians) for a cursor height: the middle is the normal view, the top looks toward
 * the horizon (`tiltAtTop`), the bottom down at the floor (`tiltAtBottom`).
 */
export function pitchForCursor(y: number, { tilt, tiltAtTop, tiltAtBottom }: CursorTilt): number {
  const t = clamp(y, -1, 1);
  const normal = radians(tilt);
  const target = radians(t < 0 ? tiltAtTop : tiltAtBottom);

  return clamp(
    normal + (target - normal) * Math.abs(t),
    ORBIT_LIMITS.minPitch,
    ORBIT_LIMITS.maxPitch,
  );
}

/**
 * The yaw rate (radians per second) for a cursor across the game area: zero in the middle, turning
 * toward the side the cursor is on once it is in the edge zone. Negative yaw turns right.
 */
export function edgeTurnRate(x: number): number {
  const depth = (Math.abs(x) - MOUSE.edgeZone) / (1 - MOUSE.edgeZone);

  if (depth <= 0) {
    return 0;
  }

  return -Math.sign(x) * Math.min(depth, 1) * MOUSE.edgeTurnSpeed;
}

/** The mouse moved over the game. Unfocused, it only forgets the cursor. */
export function pointerMove(
  state: MouseState,
  pointer: PointerInput,
  focused: boolean,
): MouseState {
  if (!focused) {
    return state.cursor === null ? state : { ...state, cursor: null };
  }

  const movementX = clamp(pointer.movementX, -MOUSE.maxMovement, MOUSE.maxMovement);

  return {
    ...state,
    orbit: movementX === 0 ? state.orbit : look(state.orbit, movementX, 0),
    cursor: pointer.cursor,
  };
}

/** The cursor left the game, or the game lost focus: stop turning, hold the current view. */
export function pointerLeave(state: MouseState): MouseState {
  return state.cursor === null ? state : { ...state, cursor: null };
}

/** Per frame: ease the tilt toward the cursor's height, and keep turning at the edges. */
export function tickMouse(state: MouseState, dt: number, camera: CursorTilt): MouseState {
  if (state.cursor === null) {
    return state;
  }

  const { orbit, cursor } = state;
  const ease = 1 - Math.exp(-MOUSE.pitchEaseRate * dt);
  const pitch = orbit.pitch + (pitchForCursor(cursor.y, camera) - orbit.pitch) * ease;
  const yaw = wrapAngle(orbit.yaw + edgeTurnRate(cursor.x) * dt);

  return { ...state, orbit: { ...orbit, pitch, yaw } };
}

/** The camera's distance, of its settings. */
export type CameraDistance = Pick<CameraSettings, 'distance'>;

/**
 * The camera's settings changed under a game: it sits at their distance from now on, facing and
 * tilted as it was (the tilt follows the cursor again when it is over the game).
 */
export function retuneMouse(state: MouseState, { distance }: CameraDistance): MouseState {
  return distance === state.orbit.distance
    ? state
    : { ...state, orbit: { ...state.orbit, distance } };
}

/**
 * Put the camera at `view` (a tilt and a distance), facing as it does: the workbench shows what
 * a setting does. It stays there until the cursor tilts it.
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
 * but only in a game that already had focus: the click that focuses it is just that.
 */
export function buttonDown(state: MouseState, button: number, focused: boolean): MouseState {
  if (!focused) {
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
    return state.trigger.held ? { ...state, trigger: { ...state.trigger, held: false } } : state;
  }

  return button === RIGHT_BUTTON && state.laser ? { ...state, laser: false } : state;
}

export interface ButtonChangedParams {
  button: number;
  buttons: number;
  focused: boolean;
}

/**
 * A button changed while another was already down. Browsers report that as a move rather than
 * as a press or a release, saying which button it was (`button`) and which are down now
 * (`buttons`, a bit each). A button that is already as reported changes nothing.
 */
export function buttonChanged(
  state: MouseState,
  { button, buttons, focused }: ButtonChangedParams,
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

  return down ? buttonDown(state, button, focused) : buttonUp(state, button);
}

/**
 * Let go of every button: for a cancelled pointer or lost capture, which report no button. A
 * click not yet read still fires.
 */
export function releaseTrigger(state: MouseState): MouseState {
  return buttonUp(buttonUp(state, LEFT_BUTTON), RIGHT_BUTTON);
}

export interface TriggerRead {
  trigger: Trigger;
  state: MouseState;
}

/** The trigger for one physics step; consumes the press, so it is reported once. */
export function readTrigger(state: MouseState): TriggerRead {
  return {
    trigger: state.trigger,
    state: state.trigger.pressed
      ? { ...state, trigger: { ...state.trigger, pressed: false } }
      : state,
  };
}

/** The game lost focus: forget the cursor and let go of the trigger and the laser. */
export function blurMouse(state: MouseState): MouseState {
  if (state.cursor === null && state.trigger === RELEASED && !state.laser) {
    return state;
  }

  return { ...state, cursor: null, trigger: RELEASED, laser: false };
}
