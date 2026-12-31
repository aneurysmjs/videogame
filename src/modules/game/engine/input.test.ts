import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKeyboardInput, type KeyboardInput } from '@/modules/game/engine/input';

// The key rules are tested on the pure functions (lib/keyboard.test.ts). This covers the wiring:
// real DOM events in, page scrolling suppressed, state dropped on blur and dispose.
describe('createKeyboardInput', () => {
  let target: HTMLDivElement;
  let input: KeyboardInput;

  const press = (code: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };

  beforeEach(() => {
    target = document.createElement('div');
    target.tabIndex = 0;
    document.body.append(target);
    input = createKeyboardInput(target);
  });

  afterEach(() => {
    input.dispose();
    target.remove();
  });

  it('reads keys pressed on the element', () => {
    press('KeyW');
    press('Space');

    expect(input.read()).toEqual({ forward: 1, turn: 0, strafe: 0, jump: true });
    expect(input.read().jump).toBe(false);
  });

  it('leaves a key the game does not use to the browser: the laser is on 4', () => {
    expect(press('KeyT').defaultPrevented).toBe(false);
    expect(press('Digit4').defaultPrevented).toBe(true);

    expect(input.readWeaponKey()).toBe(4);
  });

  it('reads a press of the reload key once', () => {
    expect(press('KeyR').defaultPrevented).toBe(true);
    press('KeyR', { repeat: true });

    expect(input.readReloadKey()).toBe(true);
    expect(input.readReloadKey()).toBe(false);
  });

  it('reads a press of F once, and claims it from the page', () => {
    expect(press('KeyF').defaultPrevented).toBe(true);
    press('KeyF', { repeat: true });

    expect(input.readDetonateKey()).toBe(true);
    expect(input.readDetonateKey()).toBe(false);
  });

  it('reads a press of Q once, and claims it from the page', () => {
    expect(press('KeyQ').defaultPrevented).toBe(true);
    press('KeyQ', { repeat: true });

    expect(input.readSwapKey()).toBe(true);
    expect(input.readSwapKey()).toBe(false);
  });

  it('reads each press of the mark key once', () => {
    expect(press('KeyG').defaultPrevented).toBe(true);
    press('KeyG', { repeat: true });
    target.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyG', bubbles: true }));
    press('KeyG');

    expect(input.readMarkKey()).toBe(2);
    expect(input.readMarkKey()).toBe(0);
  });

  it('releases keys on keyup', () => {
    press('KeyW');
    target.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', bubbles: true }));

    expect(input.read().forward).toBe(0);
  });

  it('stops the page scrolling for game keys only', () => {
    expect(press('Space').defaultPrevented).toBe(true);
    expect(press('ArrowUp').defaultPrevented).toBe(true);
    expect(press('Tab').defaultPrevented).toBe(false);
    expect(press('KeyW', { metaKey: true }).defaultPrevented).toBe(false);
  });

  it('forgets held keys when the game loses focus', () => {
    target.focus();
    press('KeyW');
    press('Space');
    target.blur();

    expect(input.read()).toEqual({ forward: 0, turn: 0, strafe: 0, jump: false });
  });

  it('stops listening once disposed', () => {
    input.dispose();
    press('KeyW');

    expect(input.read().forward).toBe(0);
  });
});
