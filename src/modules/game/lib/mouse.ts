import {
  DEFAULT_ORBIT,
  look,
  ORBIT_LIMITS,
  type Orbit,
  wrapAngle,
  zoom,
} from '@/modules/game/lib/orbit';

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
 *   is never left spinning. Mouse buttons are not used: the left click is reserved for shooting.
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
  /** Pitch with the cursor at the very top: almost level, looking toward the horizon. */
  pitchAtTop: ORBIT_LIMITS.minPitch,
  /** Pitch with the cursor at the very bottom: looking down at the ground ahead. */
  pitchAtBottom: 1.05,
  /** How fast the tilt catches up with the cursor, per second. */
  pitchEaseRate: 10,
  /** Beyond this distance from the center (0–1), the camera keeps turning toward that side. */
  edgeZone: 0.75,
  /** Turn speed with the cursor right at the edge, radians per second. */
  edgeTurnSpeed: 2.4,
} as const;

export const INITIAL_MOUSE: MouseState = { orbit: DEFAULT_ORBIT, cursor: null };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** The tilt for a cursor height: the middle is the default view, the edges are the extremes. */
export function pitchForCursor(y: number): number {
  const t = clamp(y, -1, 1);
  const target = t < 0 ? MOUSE.pitchAtTop : MOUSE.pitchAtBottom;

  const pitch = DEFAULT_ORBIT.pitch + (target - DEFAULT_ORBIT.pitch) * Math.abs(t);

  return clamp(pitch, ORBIT_LIMITS.minPitch, ORBIT_LIMITS.maxPitch);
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
    orbit: movementX === 0 ? state.orbit : look(state.orbit, movementX, 0),
    cursor: pointer.cursor,
  };
}

/** The cursor left the game, or the game lost focus: stop turning, hold the current view. */
export function pointerLeave(state: MouseState): MouseState {
  return state.cursor === null ? state : { ...state, cursor: null };
}

/** Per frame: ease the tilt toward the cursor's height, and keep turning at the edges. */
export function tickMouse(state: MouseState, dt: number): MouseState {
  if (state.cursor === null) {
    return state;
  }

  const { orbit, cursor } = state;
  const ease = 1 - Math.exp(-MOUSE.pitchEaseRate * dt);
  const pitch = orbit.pitch + (pitchForCursor(cursor.y) - orbit.pitch) * ease;
  const yaw = wrapAngle(orbit.yaw + edgeTurnRate(cursor.x) * dt);

  return { ...state, orbit: { ...orbit, pitch, yaw } };
}

export function wheel(state: MouseState, deltaY: number): MouseState {
  return { ...state, orbit: zoom(state.orbit, deltaY) };
}
