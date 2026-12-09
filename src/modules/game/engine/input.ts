import type { MoveInput } from '@/modules/game/lib/physics';

/**
 * Bindings by `KeyboardEvent.code`, the *physical* key: WASD stays in the same place on AZERTY or
 * Dvorak layouts, where `event.key` would put "forward" somewhere else.
 */
export const KEY_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  backward: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
} as const;

const BOUND_CODES = new Set<string>(Object.values(KEY_BINDINGS).flat());

/**
 * Keyboard state for the game, listening on the game's own element rather than `window`, so keys
 * only drive the character while the game has focus and never fight the rest of the page (Space
 * on a focused header button, arrow keys in a future text field).
 */
export class KeyboardInput {
  private readonly pressed = new Set<string>();
  /** A jump press waits here until a physics step reads it, so a frame with no step can't drop it. */
  private jumpQueued = false;

  constructor(private readonly target: HTMLElement) {
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    // A key released while focus was elsewhere never sends its keyup here: forget everything.
    target.addEventListener('blur', this.reset);
  }

  /** The intent for one physics step. Consumes a queued jump. */
  read(): MoveInput {
    const axis = (negative: readonly string[], positive: readonly string[]) =>
      Number(positive.some((code) => this.pressed.has(code))) -
      Number(negative.some((code) => this.pressed.has(code)));

    const jump = this.jumpQueued;
    this.jumpQueued = false;

    return {
      x: axis(KEY_BINDINGS.left, KEY_BINDINGS.right),
      // Forward is away from the camera, which looks down -z.
      z: axis(KEY_BINDINGS.forward, KEY_BINDINGS.backward),
      jump,
    };
  }

  dispose() {
    this.target.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('blur', this.reset);
    this.reset();
  }

  private readonly onKeyDown = (event: KeyboardEvent) => {
    // Leave browser and OS shortcuts (Cmd+W, Ctrl+R, …) alone.
    if (!BOUND_CODES.has(event.code) || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }

    // Arrow keys and Space would otherwise scroll the page.
    event.preventDefault();

    if (KEY_BINDINGS.jump.includes(event.code as 'Space') && !event.repeat) {
      this.jumpQueued = true;
    }

    this.pressed.add(event.code);
  };

  private readonly onKeyUp = (event: KeyboardEvent) => {
    this.pressed.delete(event.code);
  };

  private readonly reset = () => {
    this.pressed.clear();
    this.jumpQueued = false;
  };
}
