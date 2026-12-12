import { describe, expect, it } from 'vitest';
import { orbitOf } from '@/modules/game/lib/camera';
import { TEST_CAMERA } from '@/modules/game/lib/fixtures';
import {
  cameraYawBehind,
  headingFromCameraYaw,
  look,
  ORBIT_LIMITS,
  orbitOffset,
  wrapAngle,
} from '@/modules/game/lib/orbit';

/** The camera at its normal view: where every game starts. */
const DEFAULT_ORBIT = orbitOf(TEST_CAMERA);

describe('orbitOffset', () => {
  it('puts the default camera behind (+z) and above the player', () => {
    const offset = orbitOffset(DEFAULT_ORBIT);

    expect(offset.x).toBeCloseTo(0);
    expect(offset.y).toBeGreaterThan(0);
    expect(offset.z).toBeGreaterThan(0);
    expect(Math.hypot(offset.x, offset.y, offset.z)).toBeCloseTo(DEFAULT_ORBIT.distance);
  });

  it('swings round to the +x side at a quarter turn', () => {
    const offset = orbitOffset({ ...DEFAULT_ORBIT, yaw: Math.PI / 2 });

    expect(offset.x).toBeGreaterThan(0);
    expect(offset.z).toBeCloseTo(0);
  });
});

describe('look', () => {
  it('turns the view right when the mouse moves right', () => {
    const turned = look(DEFAULT_ORBIT, 200, 0);
    const offset = orbitOffset(turned);
    // The camera looks from its offset toward the player, i.e. along -offset.
    const viewX = -offset.x;

    expect(viewX).toBeGreaterThan(0);
  });

  it('looks up (lowers the camera) when the mouse moves up', () => {
    expect(look(DEFAULT_ORBIT, 0, -100).pitch).toBeLessThan(DEFAULT_ORBIT.pitch);
  });

  it('keeps the camera between level and overhead', () => {
    expect(look(DEFAULT_ORBIT, 0, -100_000).pitch).toBe(ORBIT_LIMITS.minPitch);
    expect(look(DEFAULT_ORBIT, 0, 100_000).pitch).toBe(ORBIT_LIMITS.maxPitch);
  });

  it('keeps yaw wrapped to one turn', () => {
    let orbit = DEFAULT_ORBIT;
    for (let i = 0; i < 100; i++) {
      orbit = look(orbit, 1000, 0);
    }

    expect(Math.abs(orbit.yaw)).toBeLessThanOrEqual(Math.PI);
  });
});

describe('the distance', () => {
  it('is left alone by looking round: nothing a player does zooms', () => {
    expect(look(DEFAULT_ORBIT, 400, -300).distance).toBe(DEFAULT_ORBIT.distance);
  });
});

describe('camera and heading', () => {
  it('agree on which way is "behind"', () => {
    for (const heading of [0, 1, Math.PI, -2]) {
      const yaw = cameraYawBehind(heading);
      const offset = orbitOffset({ ...DEFAULT_ORBIT, yaw });
      // The camera sits opposite the way the character faces: (sin h, cos h).
      const length = Math.hypot(offset.x, offset.z);

      expect(offset.x / length).toBeCloseTo(-Math.sin(heading));
      expect(offset.z / length).toBeCloseTo(-Math.cos(heading));
      expect(headingFromCameraYaw(yaw)).toBeCloseTo(wrapAngle(heading));
    }
  });
});
