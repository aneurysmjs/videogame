import { createKeyboardInput, type KeyboardInput } from '@/modules/game/engine/input';
import {
  createMouseLook,
  type MouseLook,
  type MouseLookParams,
} from '@/modules/game/engine/mouseLook';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';

/**
 * What a game reads its player from: her keys and her mouse. A person's are the keyboard and the
 * mouse on the game's element (`createControls`); a game played by a script is given its own
 * (`CreateGameParams.controls`: the workbench's benchmark), which answer the same questions each
 * step and each frame, so the loop and the rules never know who plays.
 */
export interface Controls {
  keyboard: KeyboardInput;
  mouse: MouseLook;
}

/** What controls are made with: what the mouse is, and the game they play, for a script's eyes. */
export interface ControlsParams extends MouseLookParams {
  /** What the game is played on now (`GameSetup`), as the handle's setters have left it. */
  setup(): GameSetup;
  /**
   * The game as the last step left it. A new object after every step, so a script that answers
   * by it gives each step an answer of its own, and the frames between two steps the same one.
   */
  state(): GameState;
}

/** Makes a game's controls on its element. */
export type MakeControls = (target: HTMLElement, params: ControlsParams) => Controls;

/** A person's controls: the keyboard and the mouse on `target`. */
export const createControls: MakeControls = (target, params) => ({
  keyboard: createKeyboardInput(target),
  mouse: createMouseLook(target, params),
});
