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
  it('maps WASD and the arrow keys to the same axes', () => {
    expect(readIntent(down('KeyW', 'KeyD')).intent).toEqual({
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

  it('strafes with Q and E', () => {
    expect(readIntent(down('KeyQ')).intent.strafe).toBe(-1);
    expect(readIntent(down('KeyE')).intent.strafe).toBe(1);
  });

  it('cancels out opposite keys', () => {
    expect(readIntent(down('KeyA', 'KeyD')).intent.turn).toBe(0);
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
    expect(isGameKey(press('Tab'))).toBe(false);
    expect(isGameKey(press('KeyW', { ctrlKey: true }))).toBe(false);
  });
});
