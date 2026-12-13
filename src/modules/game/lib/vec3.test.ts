import { describe, expect, it } from 'vitest';
import {
  angleBetween,
  facingAlong,
  type Quat,
  rotate,
  turnBetween,
  unit,
  UNTURNED,
} from '@/modules/game/lib/vec3';

/** A turn of `angle` radians about the vertical. */
function aboutUp(angle: number): Quat {
  return { x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) };
}

/** The same turn written the other way: every number negated. */
function negated({ x, y, z, w }: Quat): Quat {
  return { x: -x, y: -y, z: -z, w: -w };
}

describe('angleBetween', () => {
  it('is how far apart two turns are, in radians', () => {
    expect(angleBetween(UNTURNED, UNTURNED)).toBe(0);
    expect(angleBetween(UNTURNED, aboutUp(0.3))).toBeCloseTo(0.3);
    expect(angleBetween(aboutUp(-0.2), aboutUp(0.5))).toBeCloseTo(0.7);
  });

  it('takes a turn written the other way as the same turn', () => {
    expect(angleBetween(aboutUp(0.4), negated(aboutUp(0.4)))).toBeCloseTo(0);
  });
});

describe('turnBetween', () => {
  it('starts at the first turn and ends at the second', () => {
    const [a, b] = [aboutUp(0.1), aboutUp(0.6)];

    expect(angleBetween(turnBetween(a, b, 0), a)).toBeCloseTo(0);
    expect(angleBetween(turnBetween(a, b, 1), b)).toBeCloseTo(0);
  });

  it('turns about as far as `t` says, in a step’s small turn', () => {
    const half = turnBetween(aboutUp(0), aboutUp(0.4), 0.5);

    expect(angleBetween(half, aboutUp(0.2))).toBeCloseTo(0, 6);
  });

  it('goes the short way round, however the second turn is written', () => {
    const half = turnBetween(aboutUp(0), negated(aboutUp(0.4)), 0.5);

    expect(angleBetween(half, aboutUp(0.2))).toBeCloseTo(0, 6);
    expect(Math.hypot(half.x, half.y, half.z, half.w)).toBeCloseTo(1);
  });
});

describe('facingAlong', () => {
  const FORWARD = { x: 0, y: 0, z: 1 };

  it('turns +z onto the direction, whichever way it goes', () => {
    for (const direction of [
      { x: 1, y: 0, z: 0 },
      { x: 0, y: -1, z: 0 },
      unit({ x: 0.3, y: 0.5, z: -0.8 })!,
      unit({ x: -2, y: 0.1, z: 1 })!,
      { x: 0, y: 0, z: -1 },
    ]) {
      const turned = rotate(facingAlong(direction), FORWARD);

      expect(turned.x).toBeCloseTo(direction.x, 9);
      expect(turned.y).toBeCloseTo(direction.y, 9);
      expect(turned.z).toBeCloseTo(direction.z, 9);
    }
  });

  it('does not turn what already points along +z', () => {
    expect(angleBetween(facingAlong(FORWARD), UNTURNED)).toBeCloseTo(0, 9);
  });
});
