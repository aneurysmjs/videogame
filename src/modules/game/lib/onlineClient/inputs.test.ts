import { describe, expect, it } from 'vitest';
import { readClientMessage } from '@/modules/game/lib/online/protocol';
import {
  axisOf,
  inputFor,
  NOTHING_PRESSED,
  sentAngle,
} from '@/modules/game/lib/onlineClient/inputs';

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
      intent: { forward: 1, strafe: -0.5, turn: 1, jump: true },
      yaw: 25,
      pointing: -19,
    });

    expect(input).toMatchObject({ seq: 7, forward: 1, strafe: -1, turn: 1, jump: true });
    const read = readClientMessage(JSON.stringify({ t: 'input', ...input, at: 0 }));
    expect(read.ok).toBe(true);
  });

  it('points at nothing when there is nothing to point at', () => {
    expect(inputFor(1, { intent: NOTHING_PRESSED, yaw: 0, pointing: null }).pointing).toBeNull();
    expect(
      inputFor(1, { intent: NOTHING_PRESSED, yaw: 0, pointing: Number.NaN }).pointing,
    ).toBeNull();
  });

  it('presses nothing when nothing is pressed', () => {
    expect(inputFor(3, { intent: NOTHING_PRESSED, yaw: 1, pointing: null })).toEqual({
      seq: 3,
      forward: 0,
      strafe: 0,
      turn: 0,
      jump: false,
      yaw: 1,
      pointing: null,
    });
  });
});
