import { describe, expect, it } from 'vitest';
import type { Vec3 } from '@/modules/game/lib/level';
import { handPlaces, type Positions, weaponFrame } from '@/modules/game/lib/weaponModel';

/**
 * A box from `min` to `max`, as a flat list of points: its four long edges, a point every
 * centimetre along x (as a mesh has points all along a weapon, not only at its ends).
 */
function box(min: Vec3, max: Vec3): number[] {
  const steps = Math.round((max.x - min.x) / 0.01);
  const xs = Array.from(
    { length: steps + 1 },
    (_, step) => min.x + (step / steps) * (max.x - min.x),
  );

  return xs.flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].flatMap((z) => [x, y, z])));
}

/**
 * A rifle a metre long lying along x as Meshy exports one, muzzle toward −x: a thin barrel
 * (2 cm across, its middle 3 cm up), a receiver, a stock 16 cm tall at the back, and a grip
 * hanging under it.
 */
const RIFLE = [
  ...box({ x: -0.5, y: 0.02, z: -0.01 }, { x: -0.1, y: 0.04, z: 0.01 }),
  ...box({ x: -0.1, y: -0.04, z: -0.03 }, { x: 0.25, y: 0.07, z: 0.03 }),
  ...box({ x: 0.25, y: -0.09, z: -0.025 }, { x: 0.5, y: 0.07, z: 0.025 }),
  ...box({ x: 0.15, y: -0.16, z: -0.02 }, { x: 0.2, y: -0.04, z: 0.02 }),
];

/** `positions` moved by a 4×4 matrix in columns. */
function laid(positions: Positions, matrix: readonly number[]): Vec3[] {
  const points: Vec3[] = [];
  for (let index = 0; index < positions.length; index += 3) {
    const [x, y, z] = [positions[index], positions[index + 1], positions[index + 2]];
    points.push({
      x: matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12],
      y: matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13],
      z: matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14],
    });
  }

  return points;
}

/** The same points turned a quarter (or more) about y, as a model exported another way round. */
function turned(positions: Positions, quarters: number): number[] {
  const out: number[] = [];
  for (let index = 0; index < positions.length; index += 3) {
    let [x, z] = [positions[index], positions[index + 2]];
    for (let turn = 0; turn < quarters; turn += 1) {
      [x, z] = [z, -x];
    }
    out.push(x, positions[index + 1], z);
  }

  return out;
}

describe('weaponFrame', () => {
  it.each([0, 1, 2, 3])(
    'lays a rifle along +z, its butt at 0 and its barrel on the axis, however it was turned (%i quarters)',
    (quarters) => {
      const { matrix, length } = weaponFrame(turned(RIFLE, quarters));
      const points = laid(turned(RIFLE, quarters), matrix);
      const zs = points.map(({ z }) => z);

      expect(length).toBeCloseTo(1);
      expect(Math.min(...zs)).toBeCloseTo(0);
      expect(Math.max(...zs)).toBeCloseTo(1);
      // The barrel's tip: the points at the front are 2 cm across, round the axis.
      const tip = points.filter(({ z }) => z > 0.99);
      for (const { x, y } of tip) {
        expect(Math.abs(x)).toBeCloseTo(0.01);
        expect(Math.abs(y)).toBeCloseTo(0.01);
      }
      // Still the right way up, and not mirrored: the grip hangs under, at the back half.
      const grip = points.filter(({ y }) => y < -0.15);
      expect(grip.length).toBeGreaterThan(0);
      expect(grip.every(({ z }) => z > 0.25 && z < 0.4)).toBe(true);
    },
  );

  it('finds the muzzle from the ends alone: a mesh with points only at its corners', () => {
    // The rifle as eight corners a box, as a mesh of boxes has: nothing between its ends.
    const corners = [
      [-0.5, 0.02, -0.01, -0.1, 0.04, 0.01],
      [0.25, -0.09, -0.025, 0.5, 0.07, 0.025],
    ].flatMap(([x0, y0, z0, x1, y1, z1]) =>
      [x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].flatMap((z) => [x, y, z]))),
    );
    const points = laid(corners, weaponFrame(corners).matrix);

    // The barrel's tip forward, round the axis; the stock at the back.
    expect(points.filter(({ z }) => z > 0.99).every(({ y }) => Math.abs(y) < 0.011)).toBe(true);
    expect(Math.min(...points.map(({ y }) => y))).toBeCloseTo(-0.12);
  });

  it('turns, never mirrors: its matrix keeps handedness', () => {
    const { matrix } = weaponFrame(RIFLE);
    const [a, b, c, d, e, f, g, h, i] = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((k) => matrix[k]);

    expect(a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e)).toBeCloseTo(1);
  });

  it('refuses a model standing up, and one with no points', () => {
    const standing = box({ x: -0.05, y: 0, z: -0.05 }, { x: 0.05, y: 1, z: 0.05 });

    expect(() => weaponFrame(standing)).toThrow('taller than it is long');
    expect(() => weaponFrame([])).toThrow('no points');
  });
});

describe('handPlaces', () => {
  const { matrix } = weaponFrame(RIFLE);
  const inFrame = laid(RIFLE, matrix).flatMap(({ x, y, z }) => [x, y, z]);

  it('puts the left hand round the middle of what is where it steadies, the right under it', () => {
    // Drawn at half size: half a metre long. The support is on the receiver, the grip over the
    // grip that hangs under it.
    const places = handPlaces(inFrame, { grip: 0.16, support: 0.25, scale: 0.5 });

    // The receiver, 6 cm wide at full size (3 at half), spans 11 cm up round the barrel's 3.
    expect(places.support.z).toBe(0.25);
    expect(places.support.x).toBeCloseTo(0);
    expect(places.supportWidth).toBeCloseTo(0.015);
    expect(places.support.y).toBeCloseTo(((-0.04 + 0.07) / 2 - 0.03) * 0.5);
    // The grip hangs under the barrel: the right hand is under the axis.
    expect(places.grip.z).toBe(0.16);
    expect(places.grip.y).toBeLessThan(0);
    expect(places.gripWidth).toBeGreaterThan(0);
  });

  it('puts a hand on the axis where there is nothing to hold', () => {
    const places = handPlaces(inFrame, { grip: 3, support: 4, scale: 1 });

    expect(places.grip).toEqual({ x: 0, y: 0, z: 3 });
    expect(places.support).toEqual({ x: 0, y: 0, z: 4 });
    expect(places.supportWidth).toBe(0);
  });
});
