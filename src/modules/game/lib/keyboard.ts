import type { ControlIntent } from '@/modules/game/lib/controls';
import type { WeaponKey } from '@/modules/game/lib/inventory';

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
  /** Held: she runs (her run speed); let go, she walks. */
  run: ['ShiftLeft', 'ShiftRight'],
  /** Reloads the weapon in her hand, if it has a magazine that is not full. */
  reload: ['KeyR'],
  /** Sets off every armed charge she has planted, whatever she holds (`lib/planted.ts`). */
  detonate: ['KeyF'],
  /**
   * Online only: marks a glitch the player saw, for the game server's log (the page's report). A
   * game on its own reads nothing from it.
   */
  mark: ['KeyG'],
  /**
   * What the left button fires: the weapon on key 1, 2, 3 or 4, in the order she carries them (her
   * loadout's first on 1). A key she carries nothing on does nothing.
   */
  weapon1: ['Digit1'],
  weapon2: ['Digit2'],
  weapon3: ['Digit3'],
  weapon4: ['Digit4'],
  /**
   * Takes up her other weapon: with two, the one not in her hand; with more, the one she had
   * before it (`otherKey`, `lib/inventory.ts`). With one, it does nothing. The mouse wheel switches
   * nothing (it does nothing in the game: no zoom either).
   */
  swap: ['KeyQ'],
} as const;

const BOUND_CODES: ReadonlySet<string> = new Set(Object.values(KEY_BINDINGS).flat());
const JUMP_CODES: ReadonlySet<string> = new Set(KEY_BINDINGS.jump);
const RELOAD_CODES: ReadonlySet<string> = new Set(KEY_BINDINGS.reload);
const DETONATE_CODES: ReadonlySet<string> = new Set(KEY_BINDINGS.detonate);
const RUN_CODES: readonly string[] = KEY_BINDINGS.run;
const MARK_CODES: ReadonlySet<string> = new Set(KEY_BINDINGS.mark);
const SWAP_CODES: ReadonlySet<string> = new Set(KEY_BINDINGS.swap);

/** The weapon each key picks. */
const PICKS: ReadonlyMap<string, WeaponKey> = new Map([
  ...KEY_BINDINGS.weapon1.map((code) => [code, 1] as const),
  ...KEY_BINDINGS.weapon2.map((code) => [code, 2] as const),
  ...KEY_BINDINGS.weapon3.map((code) => [code, 3] as const),
  ...KEY_BINDINGS.weapon4.map((code) => [code, 4] as const),
]);

export interface KeyboardState {
  pressed: ReadonlySet<string>;
  /** A jump press waits here until a physics step reads it, so a frame with no step can't drop it. */
  jumpQueued: boolean;
  /**
   * The weapon last picked since a step last read it: the later of two presses wins, Q's
   * (`swapQueued`) among them.
   */
  pickQueued: WeaponKey | null;
  /**
   * Whether Q was pressed since a step last read it, after any number key: two presses are one, and
   * a number key pressed after it takes its place.
   */
  swapQueued: boolean;
  /** Whether the reload key has been pressed since a step last read it: two presses are one. */
  reloadQueued: boolean;
  /** Whether F has been pressed since a step last read it: two presses are one. */
  detonateQueued: boolean;
  /** The mark key's presses since a step last read them: each press is a mark. */
  marksQueued: number;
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
  pickQueued: null,
  swapQueued: false,
  reloadQueued: false,
  detonateQueued: false,
  marksQueued: 0,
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

  // A held key's auto-repeat picks nothing again: a pick and Q are each once a press.
  const picked = press.repeat ? undefined : PICKS.get(press.code);
  const swapped = !press.repeat && SWAP_CODES.has(press.code);

  return {
    pressed: new Set(state.pressed).add(press.code),
    // Auto-repeat of a held Space is not a new jump.
    jumpQueued: state.jumpQueued || (JUMP_CODES.has(press.code) && !press.repeat),
    // The later of a number key and Q is the one the step reads.
    pickQueued: swapped ? null : (picked ?? state.pickQueued),
    swapQueued: picked === undefined ? state.swapQueued || swapped : false,
    // A held reload key is not pressed again and again.
    reloadQueued: state.reloadQueued || (RELOAD_CODES.has(press.code) && !press.repeat),
    // Nor is a held F: once a press.
    detonateQueued: state.detonateQueued || (DETONATE_CODES.has(press.code) && !press.repeat),
    // Nor is a held mark key.
    marksQueued: state.marksQueued + Number(MARK_CODES.has(press.code) && !press.repeat),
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

export interface WeaponKeyRead {
  pick: WeaponKey | null;
  state: KeyboardState;
}

/**
 * The weapon picked since the last step (1 to 4), or null, and the state after it (the pick is
 * consumed). The step decides whether she can take it up (`stepGame`).
 */
export function readWeaponKey(state: KeyboardState): WeaponKeyRead {
  return {
    pick: state.pickQueued,
    state: state.pickQueued === null ? state : { ...state, pickQueued: null },
  };
}

export interface SwapKeyRead {
  swap: boolean;
  state: KeyboardState;
}

/**
 * Whether Q was pressed since the last step (and no number key after it), and the state after it
 * (the press is consumed). The step decides which weapon that is, and whether she can take it up
 * (`otherKey`, then `pick`).
 */
export function readSwapKey(state: KeyboardState): SwapKeyRead {
  return {
    swap: state.swapQueued,
    state: state.swapQueued ? { ...state, swapQueued: false } : state,
  };
}

export interface ReloadKeyRead {
  reload: boolean;
  state: KeyboardState;
}

/**
 * Whether the reload key was pressed since the last step, and the state after it (the press is
 * consumed). The weapon decides what a press means (`canReload`, `lib/weaponState.ts`).
 */
export function readReloadKey(state: KeyboardState): ReloadKeyRead {
  return {
    reload: state.reloadQueued,
    state: state.reloadQueued ? { ...state, reloadQueued: false } : state,
  };
}

export interface DetonateKeyRead {
  detonate: boolean;
  state: KeyboardState;
}

/**
 * Whether F was pressed since the last step, and the state after it (the press is consumed). What
 * goes off, if anything, is the step's (`stepHerCharges`).
 */
export function readDetonateKey(state: KeyboardState): DetonateKeyRead {
  return {
    detonate: state.detonateQueued,
    state: state.detonateQueued ? { ...state, detonateQueued: false } : state,
  };
}

/**
 * Whether the run key is held: she runs while it is, and walks once it is let go. Read every
 * step and never consumed, as the movement keys are; a blur forgets it with the rest.
 */
export function isRunning(state: KeyboardState): boolean {
  return RUN_CODES.some((code) => state.pressed.has(code));
}

export interface MarkKeyRead {
  marks: number;
  state: KeyboardState;
}

/** How many times the mark key was pressed since the last step, and the state after it (consumed). */
export function readMarkKey(state: KeyboardState): MarkKeyRead {
  return {
    marks: state.marksQueued,
    state: state.marksQueued === 0 ? state : { ...state, marksQueued: 0 },
  };
}
