import { describe, expect, it } from 'vitest';
import type { Vec3 } from '@/modules/game/lib/level';
import { fitSun, type SunBox, sunTexel } from '@/modules/game/lib/sunFit';
import { cross, dot, length, sub, unit } from '@/modules/game/lib/vec3';

/** Where the game's sun stands (`createLights`), and a level the size of the yard. */
const SUN: Vec3 = { x: 15, y: 25, z: 10 };
const YARD = { sun: SUN, halfExtent: 30, height: 10 };

/** A point as the box's camera sees it: across and up its picture, and how far from the sun. */
function seen(box: SunBox, sun: Vec3, point: Vec3) {
  const toSun = unit(sun) as Vec3;
  const across = cross(box.up, toSun);

  return {
    across: dot(sub(point, sun), across),
    up: dot(sub(point, sun), box.up),
    away: dot(sub(sun, point), toSun),
  };
}

/** What two ways of working out the same length may differ by, metres. */
const CLOSE = 1e-9;

function holds(box: SunBox, sun: Vec3, point: Vec3): boolean {
  const at = seen(box, sun, point);

  return (
    at.across >= box.left - CLOSE &&
    at.across <= box.right + CLOSE &&
    at.up >= box.bottom - CLOSE &&
    at.up <= box.top + CLOSE &&
    at.away >= box.near - CLOSE &&
    at.away <= box.far + CLOSE
  );
}

function cornersOf(halfExtent: number, height: number): Vec3[] {
  return [-halfExtent, halfExtent].flatMap((x) =>
    [0, height].flatMap((y) => [-halfExtent, halfExtent].map((z) => ({ x, y, z }))),
  );
}

describe('fitSun', () => {
  it('holds every corner of the level, on the floor and at its height', () => {
    const box = fitSun(YARD);

    for (const corner of cornersOf(YARD.halfExtent, YARD.height)) {
      expect(holds(box, SUN, corner)).toBe(true);
    }
  });

  it('holds the corners the box a game always had left out', () => {
    // As it was: the level's half extent each way, upright, from 1 m to 80 m.
    const asEver: SunBox = {
      up: unit(cross(unit(SUN) as Vec3, unit(cross({ x: 0, y: 1, z: 0 }, SUN)) as Vec3)) as Vec3,
      left: -30,
      right: 30,
      bottom: -30,
      top: 30,
      near: 1,
      far: 80,
    };
    const corner = { x: 25, y: 0, z: -22 };

    expect(holds(asEver, SUN, corner)).toBe(false);
    expect(holds(fitSun(YARD), SUN, corner)).toBe(true);
  });

  it('holds one of the upright picture a camera keeps: its up is square to the sun, length 1', () => {
    const { up } = fitSun(YARD);

    expect(length(up)).toBeCloseTo(1);
    expect(dot(up, unit(SUN) as Vec3)).toBeCloseTo(0);
  });

  it('runs one side of the floor along the picture', () => {
    const box = fitSun(YARD);
    const from = seen(box, SUN, { x: -30, y: 0, z: -30 });
    const alongX = seen(box, SUN, { x: 30, y: 0, z: -30 });
    const alongZ = seen(box, SUN, { x: -30, y: 0, z: 30 });

    // One of the two sides from a corner stays at one height of the picture.
    const level = [alongX.up - from.up, alongZ.up - from.up].map(Math.abs);
    expect(Math.min(...level)).toBeCloseTo(0);
  });

  it('is smaller than the upright box that holds the same level', () => {
    const box = fitSun(YARD);
    const toSun = unit(SUN) as Vec3;
    const across = unit(cross({ x: 0, y: 1, z: 0 }, toSun)) as Vec3;
    const up = cross(toSun, across);
    const corners = cornersOf(YARD.halfExtent, YARD.height);
    const spanOf = (axis: Vec3) => {
      const values = corners.map((corner) => dot(corner, axis));
      return Math.max(...values) - Math.min(...values);
    };
    const upright = spanOf(across) * spanOf(up);

    expect((box.right - box.left) * (box.top - box.bottom)).toBeLessThan(upright * 0.8);
  });

  it('leaves the margin asked for round the level, and none when none is asked', () => {
    const tight = fitSun({ ...YARD, margin: 0 });
    const loose = fitSun({ ...YARD, margin: 2 });

    expect(loose.right - loose.left).toBeCloseTo(tight.right - tight.left + 4);
    expect(loose.top - loose.bottom).toBeCloseTo(tight.top - tight.bottom + 4);
    expect(loose.far - loose.near).toBeCloseTo(tight.far - tight.near + 8);
    // On the tight one a corner of the level is on the box's side.
    const edges = cornersOf(YARD.halfExtent, YARD.height).map(
      (corner) => seen(tight, SUN, corner).across,
    );
    expect(Math.min(...edges)).toBeCloseTo(tight.left);
  });

  it('grows up the picture with the height it is to hold, and never across', () => {
    const low = fitSun({ ...YARD, height: 0 });
    const high = fitSun({ ...YARD, height: 20 });

    expect(high.top - high.bottom).toBeGreaterThan(low.top - low.bottom);
    expect(high.right - high.left).toBeGreaterThanOrEqual(low.right - low.left);
  });

  it('fits a sun straight overhead to the floor itself', () => {
    const box = fitSun({ sun: { x: 0, y: 40, z: 0 }, halfExtent: 10, height: 5, margin: 0 });

    expect(box.right - box.left).toBeCloseTo(20);
    expect(box.top - box.bottom).toBeCloseTo(20);
    expect(box.near).toBeCloseTo(35);
    expect(box.far).toBeCloseTo(40);
  });

  it('fits a sun in line with one side of the floor along the other', () => {
    const sun = { x: 20, y: 20, z: 0 };
    const box = fitSun({ sun, halfExtent: 10, height: 0, margin: 0 });

    for (const corner of cornersOf(10, 0)) {
      expect(holds(box, sun, corner)).toBe(true);
    }
    expect(box.right - box.left).toBeCloseTo(20);
  });

  it('begins behind the sun where the level reaches past it: nothing tall is cut off', () => {
    // A sun that stands inside the level's own height, as the game's does over a far corner.
    const sun = { x: 1, y: 2, z: 1 };
    const box = fitSun({ sun, halfExtent: 30, height: 10 });

    expect(box.near).toBeLessThan(0);
    for (const corner of cornersOf(30, 10)) {
      expect(holds(box, sun, corner)).toBe(true);
    }
    // The yard's corner nearest the game's sun, 10 m up, is behind where it stands.
    expect(fitSun(YARD).near).toBeLessThan(0);
  });

  it('refuses a sun at the middle of the level', () => {
    expect(() => fitSun({ sun: { x: 0, y: 0, z: 0 }, halfExtent: 10, height: 1 })).toThrow(
      'no direction',
    );
  });
});

describe('sunTexel', () => {
  it('is the box over the map, each way', () => {
    const box = fitSun({ sun: { x: 0, y: 40, z: 0 }, halfExtent: 10, height: 5, margin: 0 });

    expect(sunTexel(box, 2000)).toEqual({ across: 0.01, up: 0.01 });
  });
});
