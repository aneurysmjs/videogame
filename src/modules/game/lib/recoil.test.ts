import { describe, expect, it } from 'vitest';
import { TEST_RECOIL } from '@/modules/game/lib/fixtures';
import { kickedPose, kickLeft, kickOf, NO_KICK, viewKickOf } from '@/modules/game/lib/recoil';
import { dot, length, sub } from '@/modules/game/lib/vec3';
import type { WeaponPose } from '@/modules/game/lib/weapon';

const DEGREE = Math.PI / 180;
/** A weapon held level, pointing at +z. */
const level: WeaponPose = { pivot: { x: 0.2, y: 1.3, z: 0.1 }, direction: { x: 0, y: 0, z: 1 } };

describe('kickLeft', () => {
  it('is all of it at the shot, easing back to none by `settle`', () => {
    expect(kickLeft(0, 0.25)).toBe(1);
    expect(kickLeft(0.125, 0.25)).toBeCloseTo(0.25);
    expect(kickLeft(0.25, 0.25)).toBe(0);
    expect(kickLeft(5, 0.25)).toBe(0);
  });

  it('only comes down', () => {
    const left = [0, 0.05, 0.1, 0.15, 0.2, 0.24].map((since) => kickLeft(since, 0.25));

    expect(left).toEqual([...left].sort((a, b) => b - a));
  });

  it('is none before a shot, and with nothing to settle', () => {
    expect(kickLeft(-0.1, 0.25)).toBe(0);
    expect(kickLeft(0, 0)).toBe(0);
  });
});

describe('kickOf', () => {
  it('is the recoil whole at the shot, in metres and radians', () => {
    const kick = kickOf(TEST_RECOIL, 0);

    expect(kick.back).toBeCloseTo(TEST_RECOIL.kick);
    expect(kick.climb).toBeCloseTo(TEST_RECOIL.climb * DEGREE);
  });

  it('is none once it has settled', () => {
    expect(kickOf(TEST_RECOIL, TEST_RECOIL.settle)).toBe(NO_KICK);
  });
});

describe('viewKickOf', () => {
  it('tips the view up by `view` degrees at the shot, and settles as the weapon does', () => {
    expect(viewKickOf(TEST_RECOIL, 0)).toBeCloseTo(TEST_RECOIL.view * DEGREE);
    expect(viewKickOf(TEST_RECOIL, TEST_RECOIL.settle / 2)).toBeCloseTo(
      (TEST_RECOIL.view * DEGREE) / 4,
    );
    expect(viewKickOf(TEST_RECOIL, TEST_RECOIL.settle)).toBe(0);
  });
});

describe('kickedPose', () => {
  it('moves the held end back along the barrel and tips the barrel up by the climb', () => {
    const kicked = kickedPose(level, { back: 0.08, climb: 8 * DEGREE });

    expect(kicked.pivot.z).toBeCloseTo(level.pivot.z - 0.08);
    expect(kicked.pivot.x).toBeCloseTo(level.pivot.x);
    expect(kicked.pivot.y).toBeCloseTo(level.pivot.y);
    expect(length(kicked.direction)).toBeCloseTo(1);
    expect(Math.acos(dot(kicked.direction, level.direction))).toBeCloseTo(8 * DEGREE);
    expect(kicked.direction.y).toBeGreaterThan(0);
  });

  it('tips a barrel aimed down up too, toward the sky, not along it', () => {
    const down: WeaponPose = { pivot: level.pivot, direction: { x: 0, y: -0.6, z: 0.8 } };
    const kicked = kickedPose(down, { back: 0, climb: 10 * DEGREE });

    expect(kicked.direction.y).toBeGreaterThan(down.direction.y);
    expect(kicked.direction.x).toBeCloseTo(0);
    expect(Math.acos(dot(kicked.direction, down.direction))).toBeCloseTo(10 * DEGREE);
  });

  it('only pushes back a barrel pointing straight up', () => {
    const up: WeaponPose = { pivot: level.pivot, direction: { x: 0, y: 1, z: 0 } };
    const kicked = kickedPose(up, { back: 0.1, climb: 10 * DEGREE });

    expect(kicked.direction).toEqual(up.direction);
    expect(length(sub(kicked.pivot, up.pivot))).toBeCloseTo(0.1);
  });

  it('is the pose itself with no kick', () => {
    expect(kickedPose(level, NO_KICK)).toBe(level);
  });
});
