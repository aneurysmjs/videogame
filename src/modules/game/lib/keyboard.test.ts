import { describe, expect, it } from 'vitest';
import {
  INITIAL_KEYBOARD,
  isGameKey,
  isRunning,
  keyDown,
  type KeyboardState,
  type KeyPress,
  keyUp,
  readIntent,
  readDetonateKey,
  readMarkKey,
  readReloadKey,
  readSwapKey,
  readWeaponKey,
} from '@/modules/game/lib/keyboard';

const press = (code: string, extra: Partial<KeyPress> = {}): KeyPress => ({
  code,
  repeat: false,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  ...extra,
});

const down = (...codes: string[]): KeyboardState =>
  codes.reduce((state, code) => keyDown(state, press(code)), INITIAL_KEYBOARD);

describe('readIntent', () => {
  it('walks with W and S, and steps sideways with A and D', () => {
    expect(readIntent(down('KeyW', 'KeyD')).intent).toEqual({
      forward: 1,
      turn: 0,
      strafe: 1,
      jump: false,
    });
    expect(readIntent(down('KeyS', 'KeyA')).intent).toEqual({
      forward: -1,
      turn: 0,
      strafe: -1,
      jump: false,
    });
  });

  it('walks and turns with the arrow keys, for the keyboard alone', () => {
    expect(readIntent(down('ArrowUp', 'ArrowRight')).intent).toEqual({
      forward: 1,
      turn: 1,
      strafe: 0,
      jump: false,
    });
    expect(readIntent(down('ArrowDown', 'ArrowLeft')).intent).toEqual({
      forward: -1,
      turn: -1,
      strafe: 0,
      jump: false,
    });
  });

  it('leaves E to the page, and takes Q (her other weapon)', () => {
    expect(isGameKey(press('KeyE'))).toBe(false);
    expect(isGameKey(press('KeyQ'))).toBe(true);
  });

  it('cancels out opposite keys', () => {
    expect(readIntent(down('KeyA', 'KeyD')).intent.strafe).toBe(0);
    expect(readIntent(down('ArrowLeft', 'ArrowRight')).intent.turn).toBe(0);
  });

  it('reports a jump once per press, then consumes it', () => {
    const first = readIntent(down('Space'));
    expect(first.intent.jump).toBe(true);
    expect(readIntent(first.state).intent.jump).toBe(false);
  });

  it('returns the same state when there is nothing to consume', () => {
    const state = down('KeyW');
    expect(readIntent(state).state).toBe(state);
  });
});

describe('keyDown', () => {
  it('does not queue a jump for an auto-repeated Space', () => {
    const held = readIntent(down('Space')).state;
    const repeated = keyDown(held, press('Space', { repeat: true }));

    expect(readIntent(repeated).intent.jump).toBe(false);
  });

  it('ignores keys with modifiers, and keys the game does not use', () => {
    expect(keyDown(INITIAL_KEYBOARD, press('KeyW', { metaKey: true }))).toBe(INITIAL_KEYBOARD);
    expect(keyDown(INITIAL_KEYBOARD, press('Tab'))).toBe(INITIAL_KEYBOARD);
    expect(keyDown(INITIAL_KEYBOARD, press('KeyT'))).toBe(INITIAL_KEYBOARD);
  });

  it('does not mutate the state it is given', () => {
    keyDown(INITIAL_KEYBOARD, press('KeyW'));
    expect(INITIAL_KEYBOARD.pressed.size).toBe(0);
  });
});

describe('the laser', () => {
  it('is not switched by F: F sets off her charges, and 4 takes the laser up', () => {
    expect(readWeaponKey(down('KeyF')).pick).toBeNull();
    expect(readWeaponKey(down('Digit4')).pick).toBe(4);
  });
});

describe('readWeaponKey', () => {
  it('picks the gun with 1, the launcher with 2, the grenade launcher with 3 and the laser with 4, once a press', () => {
    const first = readWeaponKey(down('Digit2'));

    expect(first.pick).toBe(2);
    expect(readWeaponKey(first.state).pick).toBeNull();
    expect(readWeaponKey(down('Digit1')).pick).toBe(1);
    expect(readWeaponKey(down('Digit3')).pick).toBe(3);
    expect(readWeaponKey(down('Digit4')).pick).toBe(4);
  });

  it('keeps the later of two picks made before a step could read them', () => {
    expect(readWeaponKey(down('Digit2', 'Digit1')).pick).toBe(1);
    expect(readWeaponKey(down('Digit1', 'Digit2')).pick).toBe(2);
  });

  it('picks nothing with other keys, nor with a modifier held', () => {
    expect(readWeaponKey(down('KeyW', 'Digit5')).pick).toBeNull();
    expect(
      readWeaponKey(keyDown(INITIAL_KEYBOARD, press('Digit2', { ctrlKey: true }))).pick,
    ).toBeNull();
  });

  it('leaves the rest of the keyboard as it was', () => {
    const read = readWeaponKey(down('KeyW', 'KeyR', 'Digit2'));

    expect(readIntent(read.state).intent.forward).toBe(1);
    expect(readReloadKey(read.state).reload).toBe(true);
    expect(readWeaponKey(down('KeyW')).state).toEqual(down('KeyW'));
  });
});

describe('readWeaponKey and readSwapKey', () => {
  it('picks nothing again on a held key repeating: once a press', () => {
    const held = keyDown(readWeaponKey(down('Digit2')).state, press('Digit2', { repeat: true }));

    expect(readWeaponKey(held).pick).toBeNull();
  });

  it('keeps the later of a key and Q pressed before a step could read them', () => {
    const keyThenQ = down('Digit2', 'KeyQ');
    const qThenKey = down('KeyQ', 'Digit2');

    expect(readWeaponKey(keyThenQ).pick).toBeNull();
    expect(readSwapKey(keyThenQ).swap).toBe(true);
    expect(readWeaponKey(qThenKey).pick).toBe(2);
    expect(readSwapKey(qThenKey).swap).toBe(false);
  });

  it('keeps Q pressed when a held key repeats after it', () => {
    const held = keyDown(down('Digit2', 'KeyQ'), press('Digit2', { repeat: true }));

    expect(readSwapKey(held).swap).toBe(true);
  });
});

describe('readSwapKey', () => {
  it('says Q was pressed once a press, then consumes it', () => {
    const first = readSwapKey(down('KeyQ'));

    expect(first.swap).toBe(true);
    expect(readSwapKey(first.state).swap).toBe(false);
    expect(readSwapKey(down('KeyQ', 'KeyQ')).swap).toBe(true);
  });

  it('is not pressed again by a held Q repeating, nor with a modifier held', () => {
    const read = readSwapKey(down('KeyQ'));

    expect(readSwapKey(keyDown(read.state, press('KeyQ', { repeat: true }))).swap).toBe(false);
    expect(readSwapKey(keyDown(INITIAL_KEYBOARD, press('KeyQ', { ctrlKey: true }))).swap).toBe(
      false,
    );
  });

  it('leaves the rest of the keyboard as it was', () => {
    const read = readSwapKey(down('KeyW', 'KeyR', 'KeyQ'));

    expect(readIntent(read.state).intent.forward).toBe(1);
    expect(readReloadKey(read.state).reload).toBe(true);
    expect(readSwapKey(down('KeyW')).state).toEqual(down('KeyW'));
  });
});

describe('readReloadKey', () => {
  it('reports a press of R once, then consumes it', () => {
    const first = readReloadKey(down('KeyR'));

    expect(first.reload).toBe(true);
    expect(readReloadKey(first.state).reload).toBe(false);
  });

  it('does not count a held key as more presses, nor two presses as two reloads', () => {
    const held = readReloadKey(down('KeyR')).state;
    const twice = keyDown(keyUp(down('KeyR'), 'KeyR'), press('KeyR'));

    expect(readReloadKey(keyDown(held, press('KeyR', { repeat: true }))).reload).toBe(false);
    expect(readReloadKey(twice).reload).toBe(true);
  });

  it('is not pressed with a modifier held (Cmd+R reloads the page, not the weapon)', () => {
    expect(isGameKey(press('KeyR'))).toBe(true);
    expect(isGameKey(press('KeyR', { metaKey: true }))).toBe(false);
    expect(readReloadKey(keyDown(INITIAL_KEYBOARD, press('KeyR', { ctrlKey: true }))).reload).toBe(
      false,
    );
  });

  it('leaves the rest of the keyboard as it was', () => {
    const read = readReloadKey(down('KeyW', 'Digit3', 'KeyR'));

    expect(readIntent(read.state).intent.forward).toBe(1);
    expect(readWeaponKey(read.state).pick).toBe(3);
    expect(readReloadKey(down('KeyW')).state).toEqual(down('KeyW'));
  });
});

describe('isRunning', () => {
  it('runs while either Shift is held, with the keys that move her, and walks once it is let go', () => {
    expect(isRunning(down('KeyW'))).toBe(false);
    expect(isRunning(down('ShiftLeft', 'KeyW'))).toBe(true);
    expect(isRunning(down('KeyW', 'ShiftRight'))).toBe(true);
    expect(isRunning(keyUp(down('ShiftLeft', 'KeyW'), 'ShiftLeft'))).toBe(false);
  });

  it('is read every step and never consumed, and takes nothing from what moves her', () => {
    const held = down('ShiftLeft', 'KeyW');
    const read = readIntent(held);

    expect(isRunning(read.state)).toBe(true);
    expect(read.intent).toEqual({ forward: 1, turn: 0, strafe: 0, jump: false });
  });
});

describe('keyUp', () => {
  it('releases a held key', () => {
    expect(readIntent(keyUp(down('KeyW'), 'KeyW')).intent.forward).toBe(0);
  });

  it('returns the same state for a key that was not held', () => {
    const state = down('KeyW');
    expect(keyUp(state, 'KeyS')).toBe(state);
  });
});

describe('isGameKey', () => {
  it('claims bound keys only, without modifiers', () => {
    expect(isGameKey(press('Space'))).toBe(true);
    expect(isGameKey(press('ArrowUp'))).toBe(true);
    expect(isGameKey(press('Digit1'))).toBe(true);
    expect(isGameKey(press('Digit2'))).toBe(true);
    expect(isGameKey(press('Digit3'))).toBe(true);
    expect(isGameKey(press('Digit4'))).toBe(true);
    expect(isGameKey(press('Digit5'))).toBe(false);
    expect(isGameKey(press('KeyF'))).toBe(true);
    expect(isGameKey(press('KeyT'))).toBe(false);
    expect(isGameKey(press('Tab'))).toBe(false);
    expect(isGameKey(press('KeyW', { ctrlKey: true }))).toBe(false);
  });
});

describe('readDetonateKey', () => {
  it('reads a press of F once, however long it is held', () => {
    const held = keyDown(down('KeyF'), press('KeyF', { repeat: true }));
    const read = readDetonateKey(held);

    expect(read.detonate).toBe(true);
    expect(readDetonateKey(read.state).detonate).toBe(false);
    // Still held: the browser repeats it, and it is no press.
    const repeated = keyDown(read.state, press('KeyF', { repeat: true }));
    expect(readDetonateKey(repeated).detonate).toBe(false);
    expect(readDetonateKey(INITIAL_KEYBOARD)).toEqual({ detonate: false, state: INITIAL_KEYBOARD });
  });
});

describe('readMarkKey', () => {
  it('counts each press of G once, then consumes them', () => {
    const twice = keyDown(keyUp(down('KeyG'), 'KeyG'), press('KeyG'));
    const read = readMarkKey(twice);

    expect(read.marks).toBe(2);
    expect(readMarkKey(read.state).marks).toBe(0);
  });

  it('does not count a held key as more presses, nor a press with a modifier', () => {
    const held = keyDown(readMarkKey(down('KeyG')).state, press('KeyG', { repeat: true }));

    expect(readMarkKey(held).marks).toBe(0);
    expect(isGameKey(press('KeyG', { metaKey: true }))).toBe(false);
    expect(readMarkKey(keyDown(INITIAL_KEYBOARD, press('KeyG', { ctrlKey: true }))).marks).toBe(0);
  });

  it('leaves the rest of the keyboard as it was', () => {
    const read = readMarkKey(down('KeyW', 'KeyR', 'KeyG'));

    expect(readIntent(read.state).intent.forward).toBe(1);
    expect(readReloadKey(read.state).reload).toBe(true);
    expect(readMarkKey(down('KeyW')).state).toEqual(down('KeyW'));
  });
});
