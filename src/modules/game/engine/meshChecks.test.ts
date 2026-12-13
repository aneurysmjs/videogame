import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import {
  areaOf,
  lumpsOf,
  openEdgesOf,
  openingOf,
  triangleCount,
  zeroAreaTriangles,
} from '@/modules/game/engine/meshChecks';
import { sphereWithGap } from '@/modules/game/engine/testShapes';

/** A box with one side (slot 2, +y) taken out. */
function openBox(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(1, 2, 3);
  const index = Array.from(box.getIndex()?.array ?? []);
  const top = box.groups[2];
  index.splice(top.start, top.count);
  box.setIndex(index);
  box.clearGroups();

  return box;
}

describe('openingOf', () => {
  it('is nothing for a closed solid, however its vertices are shared', () => {
    expect(openingOf(new THREE.BoxGeometry(1, 2, 3))).toBeLessThan(1e-9);
    expect(openingOf(new THREE.BoxGeometry(1, 2, 3).toNonIndexed())).toBeLessThan(1e-9);
    expect(openingOf(new THREE.SphereGeometry(1, 16, 12))).toBeLessThan(1e-6);
  });

  it('is the area of the hole a missing side leaves', () => {
    expect(openingOf(openBox())).toBeCloseTo(1 * 3);
  });
});

describe('areaOf', () => {
  it('is the whole surface, or that of one material slot', () => {
    const box = new THREE.BoxGeometry(1, 2, 3);

    expect(areaOf(box)).toBeCloseTo(2 * (1 * 2 + 2 * 3 + 1 * 3));
    // Slot 0 is the +x side: 2 by 3.
    expect(areaOf(box, 0)).toBeCloseTo(6);
    expect(areaOf(box, 9)).toBe(0);
  });
});

describe('lumpsOf', () => {
  it('counts a solid as one lump, its sides joined at their corners', () => {
    expect(lumpsOf(new THREE.BoxGeometry(1, 1, 1))).toBe(1);
    expect(lumpsOf(new THREE.BoxGeometry(1, 1, 1).toNonIndexed())).toBe(1);
    expect(lumpsOf(new THREE.SphereGeometry(1, 16, 12))).toBe(1);
  });

  it('counts solids apart in one geometry as so many lumps', () => {
    const two = mergeGeometries([
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.BoxGeometry(1, 1, 1).translate(3, 0, 0),
    ]);

    expect(lumpsOf(two)).toBe(2);
  });
});

describe('openEdgesOf', () => {
  it('finds none in a closed mesh', () => {
    expect(openEdgesOf(new THREE.BoxGeometry(1, 2, 3).toNonIndexed())).toBe(0);
    expect(openEdgesOf(new THREE.SphereGeometry(1, 16, 12))).toBe(0);
  });

  it('finds the rim of a hole', () => {
    expect(openEdgesOf(openBox())).toBe(4);
    expect(openEdgesOf(sphereWithGap(0.01).geometry)).toBe(3);
  });
});

describe('zeroAreaTriangles', () => {
  it('counts the triangles with no area', () => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    expect(zeroAreaTriangles(box)).toBe(0);

    // A triangle down one edge of it: three corners on a line.
    const position = box.getAttribute('position');
    const index = Array.from(box.getIndex()?.array ?? []);
    const [a, b] = [index[0], index[1]];
    const middle = position.count;
    const points = Array.from(position.array);
    points.push(
      (position.getX(a) + position.getX(b)) / 2,
      (position.getY(a) + position.getY(b)) / 2,
      (position.getZ(a) + position.getZ(b)) / 2,
    );
    const flat = new THREE.BufferGeometry();
    flat.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    flat.setIndex([...index, a, middle, b]);

    expect(triangleCount(flat)).toBe(13);
    expect(zeroAreaTriangles(flat)).toBe(1);
  });
});
