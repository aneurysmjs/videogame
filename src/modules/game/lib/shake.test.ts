import { describe, expect, it } from 'vitest';
import type { Vec3 } from '@/modules/game/lib/level';
import {
  feltAt,
  jolt,
  SHAKE,
  type Shake,
  settle,
  shakeTurn,
  STILL,
  UNSHAKEN,
} from '@/modules/game/lib/shake';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** The largest turn, degrees, over a second of a shake from `from` with `strength`. */
function largestTurn(from: Shake, strength: number): number {
  let shake = from;
  let most = 0;
  for (let n = 0; n < 60; n++) {
    shake = settle(shake, 1 / 60);
    const { pitch, yaw, roll } = shakeTurn(shake, strength);
    most = Math.max(most, Math.abs(pitch), Math.abs(yaw), Math.abs(roll));
  }

  return (most * 180) / Math.PI;
}

describe('feltAt', () => {
  it('is all of a blast within its radius, less further off, none from its reach on', () => {
    expect(feltAt(0, 6)).toBe(1);
    expect(feltAt(6, 6)).toBe(1);
    expect(feltAt(10, 6)).toBeLessThan(1);
    expect(feltAt(10, 6)).toBeGreaterThan(feltAt(14, 6));
    expect(feltAt(6 * SHAKE.reach, 6)).toBe(0);
    expect(feltAt(100, 6)).toBe(0);
  });

  it('is a bigger blast felt from further off', () => {
    expect(feltAt(12, 6)).toBeGreaterThan(feltAt(12, 3.5));
    expect(feltAt(1, 0)).toBe(0);
  });
});

describe('jolt and settle', () => {
  const her = vec(0, 0, 0);

  it('shakes as much as it is felt where she is, never past all', () => {
    const near = jolt(STILL, { at: vec(1, 0, 0), radius: 6, from: her });
    const far = jolt(STILL, { at: vec(14, 0, 0), radius: 6, from: her });

    expect(near.trauma).toBe(1);
    expect(far.trauma).toBeGreaterThan(0);
    expect(far.trauma).toBeLessThan(0.5);
    expect(jolt(near, { at: vec(1, 0, 0), radius: 6, from: her }).trauma).toBe(1);
    expect(jolt(STILL, { at: vec(40, 0, 0), radius: 6, from: her })).toEqual(STILL);
  });

  it('dies away in its time, and is still after', () => {
    const shaken: Shake = { trauma: 1, time: 0 };

    expect(settle(shaken, SHAKE.settles / 2).trauma).toBeCloseTo(0.5, 9);
    expect(settle(shaken, SHAKE.settles).trauma).toBe(0);
    expect(settle(settle(shaken, SHAKE.settles), 0.1)).toEqual(STILL);
  });
});

describe('shakeTurn', () => {
  const shaken: Shake = { trauma: 1, time: 0 };

  it('turns the view no further than the camera’s shake, and does turn it', () => {
    const most = largestTurn(shaken, 2);

    expect(most).toBeLessThanOrEqual(2);
    expect(most).toBeGreaterThan(0.5);
  });

  it('turns it far less for a blast barely felt: as the trauma squared', () => {
    expect(largestTurn({ trauma: 0.3, time: 0 }, 2)).toBeLessThan(0.2);
  });

  it('is no turn at all still, or with the camera’s shake at 0', () => {
    expect(shakeTurn(STILL, 2)).toEqual(UNSHAKEN);
    expect(shakeTurn(shaken, 0)).toEqual(UNSHAKEN);
  });

  it('moves smoothly from frame to frame, and the same every time', () => {
    const a = shakeTurn({ trauma: 1, time: 0.2 }, 2);
    const b = shakeTurn({ trauma: 1, time: 0.2 + 1 / 240 }, 2);
    const step = (Math.abs(a.pitch - b.pitch) * 180) / Math.PI;

    expect(step).toBeLessThan(0.5);
    expect(shakeTurn({ trauma: 1, time: 0.2 }, 2)).toEqual(a);
  });
});
