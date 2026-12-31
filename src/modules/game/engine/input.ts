import type { ControlIntent } from '@/modules/game/lib/controls';
import type { WeaponKey } from '@/modules/game/lib/inventory';
import {
  INITIAL_KEYBOARD,
  isGameKey,
  keyDown,
  type KeyboardState,
  keyUp,
  isRunning,
  readDetonateKey,
  readIntent,
  readMarkKey,
  readReloadKey,
  readSwapKey,
  readWeaponKey,
} from '@/modules/game/lib/keyboard';

export interface KeyboardInput {
  /** The intent for one physics step. Consumes a queued jump. */
  read(): ControlIntent;
  /** The weapon picked (1 to 4) since the last step, or null. Consumes the pick. */
  readWeaponKey(): WeaponKey | null;
  /** Whether Q (her other weapon) was pressed since the last step. Consumes the press. */
  readSwapKey(): boolean;
  /** Whether the reload key was pressed since the last step. Consumes the press. */
  readReloadKey(): boolean;
  /** Whether F (set off her charges) was pressed since the last step. Consumes the press. */
  readDetonateKey(): boolean;
  /** Whether the run key (Shift) is held now. Consumes nothing. */
  running(): boolean;
  /** How many times the mark key was pressed since the last step. Consumes the presses. */
  readMarkKey(): number;
  dispose(): void;
}

/**
 * Wire the keyboard to the game: listens on the game's own element rather than `window`, so keys
 * only drive the character while the game has focus and never fight the rest of the page (Space
 * on a focused header button, arrow keys in a future text field). All decisions are the pure
 * transitions in `lib/keyboard.ts`; this only holds the latest state.
 */
export function createKeyboardInput(target: HTMLElement): KeyboardInput {
  let state: KeyboardState = INITIAL_KEYBOARD;

  const onKeyDown = (event: KeyboardEvent) => {
    if (isGameKey(event)) {
      event.preventDefault();
    }

    state = keyDown(state, event);
  };

  const onKeyUp = (event: KeyboardEvent) => {
    state = keyUp(state, event.code);
  };

  // A key released while focus was elsewhere never sends its keyup here: forget everything.
  const onBlur = () => {
    state = INITIAL_KEYBOARD;
  };

  target.addEventListener('keydown', onKeyDown);
  target.addEventListener('keyup', onKeyUp);
  target.addEventListener('blur', onBlur);

  return {
    read() {
      const result = readIntent(state);
      state = result.state;

      return result.intent;
    },

    readWeaponKey() {
      const result = readWeaponKey(state);
      state = result.state;

      return result.pick;
    },

    readSwapKey() {
      const result = readSwapKey(state);
      state = result.state;

      return result.swap;
    },

    readReloadKey() {
      const result = readReloadKey(state);
      state = result.state;

      return result.reload;
    },

    readDetonateKey() {
      const result = readDetonateKey(state);
      state = result.state;

      return result.detonate;
    },

    running: () => isRunning(state),

    readMarkKey() {
      const result = readMarkKey(state);
      state = result.state;

      return result.marks;
    },

    dispose() {
      target.removeEventListener('keydown', onKeyDown);
      target.removeEventListener('keyup', onKeyUp);
      target.removeEventListener('blur', onBlur);
      state = INITIAL_KEYBOARD;
    },
  };
}
