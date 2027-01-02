import { describe, expect, it } from 'vitest';
import { type PlayerInput, readClientMessage } from '@/modules/game/lib/online/protocol';
import {
  axisOf,
  inputFor,
  NOTHING_PRESSED,
  sentAim,
  sentAngle,
  type StepControls,
} from '@/modules/game/lib/onlineClient/inputs';

const AIM: StepControls['aim'] = {
  origin: { x: 0, y: 2, z: 0 },
  direction: { x: 0, y: -1, z: 0 },
  near: 1,
};
const STILL: StepControls = { ...NOTHING_PRESSED, yaw: 0, aim: AIM, seen: 41.25 };

/** Whether the server would take `input`. */
const isRead = (input: PlayerInput): boolean =>
  readClientMessage(JSON.stringify({ t: 'input', ...input, at: 0 })).ok;

describe('an input as sent', () => {
  it('takes each axis as its sign', () => {
    expect([-1, -0.4, 0, 0.2, 1, Number.NaN].map(axisOf)).toEqual([-1, -1, 0, 1, 1, 0]);
  });

  it('wraps every angle to within half a turn, however far the camera has turned', () => {
    for (const angle of [0, 3, -3, 4, -4, 7, 40, -40, 1e6]) {
      const sent = sentAngle(angle);
      expect(Math.abs(sent)).toBeLessThanOrEqual(Math.PI);
      expect(Math.cos(sent)).toBeCloseTo(Math.cos(angle));
      expect(Math.sin(sent)).toBeCloseTo(Math.sin(angle));
    }
    expect(sentAngle(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('is one the server reads, after the camera has turned many times round', () => {
    const input = inputFor(7, {
      ...STILL,
      intent: { forward: 1, strafe: -0.5, turn: 1, jump: true },
      yaw: 25,
      run: true,
      trigger: { held: true, pressed: true },
      pick: 2,
      reload: true,
    });

    expect(input).toMatchObject({ seq: 7, forward: 1, strafe: -1, turn: 1, jump: true, run: true });
    expect(input.trigger).toEqual({ held: true, pressed: true, released: false });
    expect(isRead(input)).toBe(true);
  });

  it('presses nothing when nothing is pressed', () => {
    expect(inputFor(3, { ...STILL, yaw: 1 })).toEqual({
      seq: 3,
      forward: 0,
      strafe: 0,
      turn: 0,
      jump: false,
      yaw: 1,
      run: false,
      trigger: { held: false, pressed: false, released: false },
      aim: AIM,
      pick: null,
      swap: false,
      reload: false,
      detonate: false,
      seen: 41.25,
    });
  });
});

describe('an aim as sent', () => {
  it('is the camera’s own, to the last digit', () => {
    const aim = {
      origin: { x: 1.1, y: 2.2, z: -3.3 },
      direction: { x: 0.6, y: 0, z: -0.8 },
      near: 4.4,
    };

    expect(sentAim(aim)).toEqual(aim);
  });

  it.each([
    ['not a number', { ...AIM, origin: { x: Number.NaN, y: 0, z: 0 }, near: Number.NaN }],
    ['far off the level', { ...AIM, origin: { x: 1e9, y: -1e9, z: 0 }, near: 1e9 }],
    ['behind itself', { ...AIM, near: -1 }],
    ['nowhere', { ...AIM, direction: { x: 0, y: 0, z: 0 } }],
    ['at infinity', { ...AIM, direction: { x: Number.POSITIVE_INFINITY, y: 0, z: 0 } }],
  ])('is one the server reads, %s', (_, aim) => {
    expect(isRead(inputFor(1, { ...STILL, aim }))).toBe(true);
  });
});
