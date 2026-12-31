import { describe, expect, it } from 'vitest';
import type { Explosion } from '@/modules/game/lib/explosions';
import { TEST_SHRAPNEL } from '@/modules/game/lib/fixtures';
import type { RayTarget } from '@/modules/game/lib/hitscan';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { SHOOTING } from '@/modules/game/lib/shooting';
import {
  castShrapnel,
  type CastShrapnelParams,
  shrapnelTracers,
  sphereRays,
} from '@/modules/game/lib/shrapnel';
import { length, sub } from '@/modules/game/lib/vec3';

const AT: Vec3 = { x: 0, y: 1, z: 0 };

const cast = (more: Partial<CastShrapnelParams> = {}) =>
  castShrapnel({ at: AT, shrapnel: TEST_SHRAPNEL, roll: [7, 3], blocks: [], targets: [], ...more });

describe('sphereRays', () => {
  const rays = sphereRays({ count: 200, roll: [1, 1] });

  it('are unit vectors, evenly every way', () => {
    expect(rays).toHaveLength(200);
    for (const ray of rays) {
      expect(length(ray)).toBeCloseTo(1, 12);
    }
    // As many in each of the eight corners, or nearly: 25.
    for (const [x, y, z] of [0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n & 1, n & 2, n & 4])) {
      const there = rays.filter(
        (ray) => ray.x > 0 === !!x && ray.y > 0 === !!y && ray.z > 0 === !!z,
      );
      expect(Math.abs(there.length - 25)).toBeLessThanOrEqual(4);
    }
    // And no two close together: evenly, they are some 14° apart.
    const nearest = rays.map((ray, n) =>
      Math.min(...rays.filter((_, m) => m !== n).map((other) => length(sub(ray, other)))),
    );
    expect(Math.min(...nearest)).toBeGreaterThan(0.15);
  });

  it('are the same for the same seed and id, and others for another', () => {
    const of = (...roll: number[]) => sphereRays({ count: 40, roll });

    expect(of(7, 3)).toEqual(of(7, 3));
    expect(of(7, 4)).not.toEqual(of(7, 3));
    expect(of(8, 3)).not.toEqual(of(7, 3));
  });
});

describe('castShrapnel', () => {
  it('goes out to its range in the open, and stops on the floor', () => {
    const rays = cast();

    expect(rays).toHaveLength(TEST_SHRAPNEL.count);
    for (const { to, target } of rays) {
      expect(target).toBeNull();
      expect(to.y).toBeGreaterThan(-1e-9);
      expect(length(sub(to, AT))).toBeLessThanOrEqual(TEST_SHRAPNEL.range + 1e-9);
    }
    expect(rays.some(({ to }) => Math.abs(to.y) < 1e-6)).toBe(true);
    expect(rays.some(({ to }) => length(sub(to, AT)) > TEST_SHRAPNEL.range - 1e-6)).toBe(true);
  });

  const someone: RayTarget = {
    id: 5,
    min: { x: -0.4, y: 0, z: -2.4 },
    max: { x: 0.4, y: 1.8, z: -1.6 },
  };

  it('hits the first person it meets, and no one behind them', () => {
    const behind: RayTarget = {
      id: 6,
      min: { x: -0.4, y: 0, z: -3.4 },
      max: { x: 0.4, y: 1.8, z: -2.6 },
    };
    const both = cast({ targets: [behind, someone] }).map(({ target }) => target);

    expect(both.filter((id) => id === 5).length).toBeGreaterThan(0);
    // Exactly hidden: smaller to the eye than the one before them.
    expect(both).not.toContain(6);
  });

  it('is stopped by a wall', () => {
    const wall: Box = { min: { x: -4, y: 0, z: -1.2 }, max: { x: 4, y: 6, z: -1 } };

    expect(cast({ blocks: [wall], targets: [someone] }).map(({ target }) => target)).not.toContain(
      5,
    );
  });
});

describe('shrapnelTracers', () => {
  const explosion: Explosion = {
    id: 1,
    at: AT,
    radius: 5,
    weapon: 'frag-grenade',
    age: 0.01,
    among: [],
    shrapnel: [
      { x: 1, y: 1, z: 0 },
      { x: 0, y: 1, z: 1 },
    ],
  };

  it('are one from the burst to where each piece ended, as old as it', () => {
    expect(shrapnelTracers(explosion)).toEqual([
      { id: 0, from: AT, to: { x: 1, y: 1, z: 0 }, age: 0.01 },
      { id: 1, from: AT, to: { x: 0, y: 1, z: 1 }, age: 0.01 },
    ]);
  });

  it('are none from a burst without any, nor once they have gone by', () => {
    const { shrapnel: _, ...plain } = explosion;

    expect(shrapnelTracers(plain)).toEqual([]);
    expect(shrapnelTracers({ ...explosion, age: SHOOTING.tracerLifetime })).toEqual([]);
  });
});
