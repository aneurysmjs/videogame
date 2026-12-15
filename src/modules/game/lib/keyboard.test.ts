import { describe, expect, it } from 'vitest';
import {
  INITIAL_KEYBOARD,
  isGameKey,
  keyDown,
  type KeyboardState,
  type KeyPress,
  keyUp,
  readIntent,
  readLaserKey,
  readReloadKey,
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

  it('leaves Q and E to the page', () => {
    expect(isGameKey(press('KeyQ'))).toBe(false);
    expect(isGameKey(press('KeyE'))).toBe(false);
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
  });

  it('does not mutate the state it is given', () => {
    keyDown(INITIAL_KEYBOARD, press('KeyW'));
    expect(INITIAL_KEYBOARD.pressed.size).toBe(0);
  });
});

describe('readLaserKey', () => {
  it('reports a press of F once, then consumes it', () => {
    const first = readLaserKey(down('KeyF'));

    expect(first.toggled).toBe(true);
    expect(readLaserKey(first.state).toggled).toBe(false);
  });

  it('does not count a held key as more presses', () => {
    const held = readLaserKey(down('KeyF')).state;

    expect(readLaserKey(keyDown(held, press('KeyF', { repeat: true }))).toggled).toBe(false);
  });

  it('cancels two presses made before a step could read them: on and off again', () => {
    const twice = keyDown(keyUp(down('KeyF'), 'KeyF'), press('KeyF'));

    expect(readLaserKey(twice).toggled).toBe(false);
  });

  it('leaves the rest of the keyboard as it was', () => {
    const state = down('KeyW', 'KeyF');
    const read = readLaserKey(state);

    expect(readIntent(read.state).intent.forward).toBe(1);
    expect(readLaserKey(down('KeyW')).state).toEqual(down('KeyW'));
  });
});

describe('readWeaponKey', () => {
  it('picks the gun with 1, the launcher with 2 and the grenade launcher with 3, once a press', () => {
    const first = readWeaponKey(down('Digit2'));

    expect(first.pick).toBe(2);
    expect(readWeaponKey(first.state).pick).toBeNull();
    expect(readWeaponKey(down('Digit1')).pick).toBe(1);
    expect(readWeaponKey(down('Digit3')).pick).toBe(3);
  });

  it('keeps the later of two picks made before a step could read them', () => {
    expect(readWeaponKey(down('Digit2', 'Digit1')).pick).toBe(1);
    expect(readWeaponKey(down('Digit1', 'Digit2')).pick).toBe(2);
  });

  it('picks nothing with other keys, nor with a modifier held', () => {
    expect(readWeaponKey(down('KeyW', 'Digit4')).pick).toBeNull();
    expect(
      readWeaponKey(keyDown(INITIAL_KEYBOARD, press('Digit2', { ctrlKey: true }))).pick,
    ).toBeNull();
  });

  it('leaves the rest of the keyboard as it was', () => {
    const read = readWeaponKey(down('KeyW', 'KeyF', 'Digit2'));

    expect(readIntent(read.state).intent.forward).toBe(1);
    expect(readLaserKey(read.state).toggled).toBe(true);
    expect(readWeaponKey(down('KeyW')).state).toEqual(down('KeyW'));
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
    const read = readReloadKey(down('KeyW', 'KeyF', 'KeyR'));

    expect(readIntent(read.state).intent.forward).toBe(1);
    expect(readLaserKey(read.state).toggled).toBe(true);
    expect(readReloadKey(down('KeyW')).state).toEqual(down('KeyW'));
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
    expect(isGameKey(press('Digit4'))).toBe(false);
    expect(isGameKey(press('Tab'))).toBe(false);
    expect(isGameKey(press('KeyW', { ctrlKey: true }))).toBe(false);
  });
});
