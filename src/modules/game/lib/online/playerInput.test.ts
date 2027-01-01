import { describe, expect, it } from 'vitest';
import { TEST_INPUT } from '@/modules/game/lib/fixtures';
import {
  asksAnything,
  gameInputOf,
  pressesOf,
  stillAs,
  withPresses,
} from '@/modules/game/lib/online/playerInput';
import type { PlayerInput } from '@/modules/game/lib/online/protocol';

/** An input that asks for nothing, unless `change` says otherwise. */
const input = (change: Partial<PlayerInput> = {}): PlayerInput => ({
  ...stillAs({ ...TEST_INPUT, seq: 1 }),
  ...change,
});

const aimed = (x: number, y: number, z: number): PlayerInput =>
  input({ aim: { origin: { x: 1, y: 2, z: 3 }, direction: { x, y, z }, near: 1 } });

describe('an input as the step reads it', () => {
  it('has an aim one metre long, whatever length was sent', () => {
    for (const sent of [aimed(0, 3, 4), aimed(0, 0.003, 0.004), aimed(0, 0.6, 0.8)]) {
      const { direction } = gameInputOf(sent).aim;
      expect(direction.x).toBe(0);
      expect(direction.y).toBeCloseTo(0.6, 12);
      expect(direction.z).toBeCloseTo(0.8, 12);
    }
  });

  it('aims ahead when the direction sent is none', () => {
    expect(gameInputOf(aimed(0, 0, 0)).aim).toEqual({
      origin: { x: 1, y: 2, z: 3 },
      direction: { x: 0, y: 0, z: -1 },
      near: 1,
    });
  });
});

describe('what was pressed on an input', () => {
  it('is nothing on one that only holds keys', () => {
    const holding = input({ forward: 1, trigger: { held: true, pressed: false, released: false } });

    expect(pressesOf(holding)).toBeNull();
    expect(withPresses(holding, null)).toBe(holding);
  });

  it('is added to the next: every key, and the button down and up', () => {
    const dropped = input({
      jump: true,
      reload: true,
      detonate: true,
      trigger: { held: true, pressed: true, released: false },
    });
    const next = input({ trigger: { held: false, pressed: false, released: true } });

    expect(withPresses(next, pressesOf(dropped))).toMatchObject({
      jump: true,
      reload: true,
      detonate: true,
      trigger: { held: false, pressed: true, released: true },
    });
  });

  it('keeps the later of two weapon keys, or of a key and Q', () => {
    const key = (pick: PlayerInput['pick']) => input({ pick });
    const q = input({ swap: true });

    expect(withPresses(key(2), pressesOf(key(1)))).toMatchObject({ pick: 2, swap: false });
    expect(withPresses(q, pressesOf(key(1)))).toMatchObject({ pick: null, swap: true });
    expect(withPresses(key(2), pressesOf(q))).toMatchObject({ pick: 2, swap: false });
    expect(withPresses(input(), pressesOf(key(1)))).toMatchObject({ pick: 1, swap: false });
  });
});

describe('an input that asks for anything', () => {
  it('is a move, a turn, the trigger or a key, and not where she looks', () => {
    expect(asksAnything(input({ yaw: 2, run: true }))).toBe(false);
    for (const change of [
      { forward: 1 },
      { strafe: -1 },
      { turn: 1 },
      { jump: true },
      { pick: 1 },
      { swap: true },
      { reload: true },
      { detonate: true },
      { trigger: { held: true, pressed: false, released: false } },
    ] satisfies Partial<PlayerInput>[]) {
      expect(asksAnything(input(change)), JSON.stringify(change)).toBe(true);
    }
  });
});
