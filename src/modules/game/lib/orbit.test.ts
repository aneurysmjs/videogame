import { describe, expect, it } from 'vitest';
import {
  cameraRelative,
  DEFAULT_ORBIT,
  look,
  ORBIT_LIMITS,
  orbitOffset,
  zoom,
} from '@/modules/game/lib/orbit';

const forward = { x: 0, z: -1, jump: false };
const right = { x: 1, z: 0, jump: false };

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

describe('zoom', () => {
  it('pulls back on scroll down and clamps both ways', () => {
    expect(zoom(DEFAULT_ORBIT, 100).distance).toBeGreaterThan(DEFAULT_ORBIT.distance);
    expect(zoom(DEFAULT_ORBIT, 100_000).distance).toBe(ORBIT_LIMITS.maxDistance);
    expect(zoom(DEFAULT_ORBIT, -100_000).distance).toBe(ORBIT_LIMITS.minDistance);
  });
});

describe('cameraRelative', () => {
  it('is unchanged when the camera faces the default way', () => {
    const moved = cameraRelative(forward, 0);

    expect(moved.x).toBeCloseTo(0);
    expect(moved.z).toBeCloseTo(-1);
  });

  it('moves "forward" in the direction the camera looks, at any yaw', () => {
    for (const yaw of [0.3, Math.PI / 2, 2, -2.5]) {
      const offset = orbitOffset({ ...DEFAULT_ORBIT, yaw });
      const look = { x: -offset.x, z: -offset.z };
      const lookLength = Math.hypot(look.x, look.z);
      const moved = cameraRelative(forward, yaw);

      expect(moved.x).toBeCloseTo(look.x / lookLength);
      expect(moved.z).toBeCloseTo(look.z / lookLength);
    }
  });

  it('moves "right" to the right of the view', () => {
    const yaw = Math.PI / 2; // camera on +x, looking toward -x: its right is -z
    const moved = cameraRelative(right, yaw);

    expect(moved.x).toBeCloseTo(0);
    expect(moved.z).toBeCloseTo(-1);
  });

  it('keeps the jump flag', () => {
    expect(cameraRelative({ ...forward, jump: true }, 1).jump).toBe(true);
  });
});
