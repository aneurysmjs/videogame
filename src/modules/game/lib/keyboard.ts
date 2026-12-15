import type { ControlIntent } from '@/modules/game/lib/controls';
import type { WeaponKey } from '@/modules/game/lib/game';

/**
 * Keyboard state as plain data plus pure transitions. No DOM: `engine/input.ts` feeds real events
 * in and keeps the latest state; everything it decides is decided here.
 */

/**
 * Bindings by `KeyboardEvent.code`, the *physical* key: WASD stays in the same place on AZERTY or
 * Dvorak layouts, where `event.key` would put "forward" somewhere else.
 *
 * As in any third-person shooter: W and S walk forward and back, A and D step sideways, and the
 * mouse turns. The arrow keys walk and turn, for playing from the keyboard alone.
 */
export const KEY_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  backward: ['KeyS', 'ArrowDown'],
  turnLeft: ['ArrowLeft'],
  turnRight: ['ArrowRight'],
  strafeLeft: ['KeyA'],
  strafeRight: ['KeyD'],
  jump: ['Space'],
  /** Switches the laser on, and off again. */
  laser: ['KeyF'],
  /** Reloads the weapon in her hand, if it has a magazine that is not full. */
  reload: ['KeyR'],
  /** What the left button fires: her gun (1), her launcher (2) or her grenade launcher (3). */
  gun: ['Digit1'],
  launcher: ['Digit2'],
  grenadeLauncher: ['Digit3'],
} as const;

const BOUND_CODES: ReadonlySet<string> = new Set(Object.values(KEY_BINDINGS).flat());
const JUMP_CODES: ReadonlySet<string> = new Set(KEY_BINDINGS.jump);
const LASER_CODES: ReadonlySet<string> = new Set(KEY_BINDINGS.laser);
const RELOAD_CODES: ReadonlySet<string> = new Set(KEY_BINDINGS.reload);

/** The weapon each key picks. */
const PICKS: ReadonlyMap<string, WeaponKey> = new Map([
  ...KEY_BINDINGS.gun.map((code) => [code, 1] as const),
  ...KEY_BINDINGS.launcher.map((code) => [code, 2] as const),
  ...KEY_BINDINGS.grenadeLauncher.map((code) => [code, 3] as const),
]);

export interface KeyboardState {
  pressed: ReadonlySet<string>;
  /** A jump press waits here until a physics step reads it, so a frame with no step can't drop it. */
  jumpQueued: boolean;
  /** Whether the laser key has been pressed an odd number of times since a step last read it. */
  laserQueued: boolean;
  /** The weapon last picked since a step last read it: the later of two presses wins. */
  pickQueued: WeaponKey | null;
  /** Whether the reload key has been pressed since a step last read it: two presses are one. */
  reloadQueued: boolean;
}

/** The parts of a `KeyboardEvent` the game looks at. */
export interface KeyPress {
  code: string;
  repeat: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

export const INITIAL_KEYBOARD: KeyboardState = {
  pressed: new Set(),
  jumpQueued: false,
  laserQueued: false,
  pickQueued: null,
  reloadQueued: false,
};

/**
 * Whether the game claims this key press: a bound key with no modifier. Claimed presses get
 * `preventDefault()` (arrows and Space would scroll the page); the rest, such as Cmd+W or Tab, are
 * left to the browser.
 */
export function isGameKey(press: KeyPress): boolean {
  return BOUND_CODES.has(press.code) && !press.metaKey && !press.ctrlKey && !press.altKey;
}

export function keyDown(state: KeyboardState, press: KeyPress): KeyboardState {
  if (!isGameKey(press)) {
    return state;
  }

  return {
    pressed: new Set(state.pressed).add(press.code),
    // Auto-repeat of a held Space is not a new jump.
    jumpQueued: state.jumpQueued || (JUMP_CODES.has(press.code) && !press.repeat),
    // Nor is a held laser key a second press. Two presses before a step reads them cancel out:
    // on and straight off again.
    laserQueued: state.laserQueued !== (LASER_CODES.has(press.code) && !press.repeat),
    pickQueued: PICKS.get(press.code) ?? state.pickQueued,
    // A held reload key is not pressed again and again.
    reloadQueued: state.reloadQueued || (RELOAD_CODES.has(press.code) && !press.repeat),
  };
}

export function keyUp(state: KeyboardState, code: string): KeyboardState {
  if (!state.pressed.has(code)) {
    return state;
  }

  const pressed = new Set(state.pressed);
  pressed.delete(code);

  return { ...state, pressed };
}

export interface IntentRead {
  intent: ControlIntent;
  state: KeyboardState;
}

/** The intent for one physics step, and the state after it (the queued jump is consumed). */
export function readIntent(state: KeyboardState): IntentRead {
  const held = (codes: readonly string[]) => codes.some((code) => state.pressed.has(code));
  const axis = (negative: readonly string[], positive: readonly string[]) =>
    Number(held(positive)) - Number(held(negative));

  return {
    intent: {
      forward: axis(KEY_BINDINGS.backward, KEY_BINDINGS.forward),
      turn: axis(KEY_BINDINGS.turnLeft, KEY_BINDINGS.turnRight),
      strafe: axis(KEY_BINDINGS.strafeLeft, KEY_BINDINGS.strafeRight),
      jump: state.jumpQueued,
    },
    state: state.jumpQueued ? { ...state, jumpQueued: false } : state,
  };
}

export interface LaserKeyRead {
  toggled: boolean;
  state: KeyboardState;
}

/**
 * Whether the laser key was pressed since the last step, and the state after it (the press is
 * consumed). The weapon decides what a press means (`switchLaser`, `lib/laser.ts`).
 */
export function readLaserKey(state: KeyboardState): LaserKeyRead {
  return {
    toggled: state.laserQueued,
    state: state.laserQueued ? { ...state, laserQueued: false } : state,
  };
}

export interface WeaponKeyRead {
  pick: WeaponKey | null;
  state: KeyboardState;
}

/**
 * The weapon picked since the last step (1, 2 or 3), or null, and the state after it (the pick is
 * consumed). The step decides whether she can take it up (`stepGame`).
 */
export function readWeaponKey(state: KeyboardState): WeaponKeyRead {
  return {
    pick: state.pickQueued,
    state: state.pickQueued === null ? state : { ...state, pickQueued: null },
  };
}

export interface ReloadKeyRead {
  reload: boolean;
  state: KeyboardState;
}

/**
 * Whether the reload key was pressed since the last step, and the state after it (the press is
 * consumed). The weapon decides what a press means (`handleMagazine`, `lib/magazine.ts`).
 */
export function readReloadKey(state: KeyboardState): ReloadKeyRead {
  return {
    reload: state.reloadQueued,
    state: state.reloadQueued ? { ...state, reloadQueued: false } : state,
  };
}
