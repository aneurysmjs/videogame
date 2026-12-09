import { describe, expect, it } from 'vitest';
import type { Box } from '@/modules/game/lib/level';
import { clearLine, rayEntersBox } from '@/modules/game/lib/ray';

const origin = { x: 0, y: 1, z: 0 };
const towardPlusZ = { x: 0, y: 0, z: 1 };
const wall: Box = { min: { x: -2, y: 0, z: 4 }, max: { x: 2, y: 3, z: 5 } };

describe('rayEntersBox', () => {
  it('finds where the ray enters a box in front of it', () => {
    expect(rayEntersBox(origin, towardPlusZ, wall)).toBeCloseTo(4);
  });

  it('misses a box behind it or beside it', () => {
    expect(rayEntersBox(origin, { x: 0, y: 0, z: -1 }, wall)).toBeNull();
    expect(rayEntersBox({ x: 5, y: 1, z: 0 }, towardPlusZ, wall)).toBeNull();
  });

  it('enters at 0 when it starts inside', () => {
    expect(rayEntersBox({ x: 0, y: 1, z: 4.5 }, towardPlusZ, wall)).toBe(0);
  });

  it('handles diagonal rays', () => {
    const diagonal = { x: Math.SQRT1_2, y: 0, z: Math.SQRT1_2 };
    const box: Box = { min: { x: 3, y: 0, z: 3 }, max: { x: 4, y: 2, z: 4 } };

    expect(rayEntersBox(origin, diagonal, box)).toBeCloseTo(3 * Math.SQRT2);
  });
});

describe('clearLine', () => {
  it('is clear with nothing in between, and blocked by a box on the way', () => {
    expect(clearLine(origin, { x: 0, y: 1, z: 3 }, [wall])).toBe(true);
    expect(clearLine(origin, { x: 0, y: 1, z: 8 }, [wall])).toBe(false);
  });

  it('ignores a box beyond the far point, or off to the side', () => {
    expect(clearLine(origin, { x: 0, y: 1, z: -8 }, [wall])).toBe(true);
    expect(clearLine(origin, { x: 6, y: 1, z: 8 }, [wall])).toBe(true);
  });

  it('is clear between a point and itself', () => {
    expect(clearLine(origin, origin, [wall])).toBe(true);
  });
});
