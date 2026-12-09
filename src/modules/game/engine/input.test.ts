import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KeyboardInput } from '@/modules/game/engine/input';

describe('KeyboardInput', () => {
  let target: HTMLDivElement;
  let input: KeyboardInput;

  const press = (code: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  };
  const release = (code: string) =>
    target.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));

  beforeEach(() => {
    target = document.createElement('div');
    target.tabIndex = 0;
    document.body.append(target);
    input = new KeyboardInput(target);
  });

  afterEach(() => {
    input.dispose();
    target.remove();
  });

  it('maps WASD and the arrow keys to the same axes', () => {
    press('KeyW');
    press('KeyD');
    expect(input.read()).toEqual({ x: 1, z: -1, jump: false });

    release('KeyW');
    release('KeyD');
    press('ArrowDown');
    press('ArrowLeft');
    expect(input.read()).toEqual({ x: -1, z: 1, jump: false });
  });

  it('cancels out opposite keys', () => {
    press('KeyA');
    press('KeyD');
    expect(input.read().x).toBe(0);
  });

  it('reports a jump once per press, not while Space is held', () => {
    press('Space');
    expect(input.read().jump).toBe(true);
    expect(input.read().jump).toBe(false);

    press('Space', { repeat: true });
    expect(input.read().jump).toBe(false);
  });

  it('stops the page scrolling for game keys only', () => {
    expect(press('Space').defaultPrevented).toBe(true);
    expect(press('ArrowUp').defaultPrevented).toBe(true);
    expect(press('Tab').defaultPrevented).toBe(false);
  });

  it('leaves shortcuts with modifiers to the browser', () => {
    const event = press('KeyW', { metaKey: true });

    expect(event.defaultPrevented).toBe(false);
    expect(input.read().z).toBe(0);
  });

  it('forgets held keys when the game loses focus', () => {
    target.focus();
    press('KeyW');
    press('Space');
    target.blur();

    expect(input.read()).toEqual({ x: 0, z: 0, jump: false });
  });

  it('stops listening once disposed', () => {
    input.dispose();
    press('KeyW');

    expect(input.read().z).toBe(0);
  });
});
