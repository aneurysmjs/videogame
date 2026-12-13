import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cutAgainAndAgain, cutGap, cutStem } from '@/modules/game/engine/cutBench';
import { measureGeometry, sliceGeometry } from '@/modules/game/engine/geometrySlicer';
import { legs, stemWithCap, TEST_SOLIDS } from '@/modules/game/engine/testShapes';

const plane = (normal: [number, number, number], through: [number, number, number]) =>
  new THREE.Plane().setFromNormalAndCoplanarPoint(
    new THREE.Vector3(...normal).normalize(),
    new THREE.Vector3(...through),
  );

function triangles(geometry: THREE.BufferGeometry): THREE.Vector3[][] {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const corners = index ? index.count : position.count;
  const found: THREE.Vector3[][] = [];

  for (let corner = 0; corner < corners; corner += 3) {
    found.push(
      [0, 1, 2].map((k) =>
        new THREE.Vector3().fromBufferAttribute(
          position,
          index ? index.getX(corner + k) : corner + k,
        ),
      ),
    );
  }

  return found;
}

/**
 * How far the surface is from closed: the sum of every triangle's area, as a vector along its
 * normal. Over a closed surface that is zero; a hole leaves the area of the hole.
 */
function opening(geometry: THREE.BufferGeometry): number {
  const sum = new THREE.Vector3();

  for (const [a, b, c] of triangles(geometry)) {
    sum.add(b.clone().sub(a).cross(c.clone().sub(a)).multiplyScalar(0.5));
  }

  return sum.length();
}

/** The triangles in a material slot. */
function inSlot(geometry: THREE.BufferGeometry, slot: number): THREE.Vector3[][] {
  const all = triangles(geometry);

  return geometry.groups
    .filter((group) => group.materialIndex === slot)
    .flatMap((group) => all.slice(group.start / 3, (group.start + group.count) / 3));
}

function expectSolid(geometry: THREE.BufferGeometry | null): asserts geometry {
  expect(geometry).not.toBeNull();
  expect(opening(geometry as THREE.BufferGeometry)).toBeLessThan(1e-6);
  // Faces outward: a solid turned inside out measures a negative volume.
  expect(measureGeometry(geometry as THREE.BufferGeometry).volume).toBeGreaterThan(0);
}

describe('sliceGeometry', () => {
  it('cuts a box in two closed halves', () => {
    const box = new THREE.BoxGeometry(2, 2, 2);
    const { front, back } = sliceGeometry(box, plane([0, 1, 0], [0, 0.5, 0]));

    expectSolid(front);
    expectSolid(back);
    expect(measureGeometry(front).volume).toBeCloseTo(2 * 0.5 * 2);
    expect(measureGeometry(back).volume).toBeCloseTo(2 * 1.5 * 2);
    expect(measureGeometry(front).center.y).toBeCloseTo(0.75);
    expect(measureGeometry(back).center.y).toBeCloseTo(-0.25);
  });

  it('puts every vertex of each piece on its own side of the plane', () => {
    const cut = plane([1, 2, -1], [0.1, 0.2, 0]);
    const { front, back } = sliceGeometry(new THREE.SphereGeometry(1, 16, 12), cut);

    for (const corner of triangles(front as THREE.BufferGeometry).flat()) {
      expect(cut.distanceToPoint(corner)).toBeGreaterThan(-1e-5);
    }
    for (const corner of triangles(back as THREE.BufferGeometry).flat()) {
      expect(cut.distanceToPoint(corner)).toBeLessThan(1e-5);
    }
  });

  it.each([
    ['a sphere', new THREE.SphereGeometry(0.7, 16, 12)],
    ['a cylinder', new THREE.CylinderGeometry(0.3, 0.45, 1, 16)],
    ['a capsule', new THREE.CapsuleGeometry(0.4, 1, 8, 16)],
    ['a box without an index', new THREE.BoxGeometry(1, 2, 3).toNonIndexed()],
  ])('keeps the volume of %s, at any place and angle', (_name, solid) => {
    const whole = measureGeometry(solid).volume;

    for (const cut of [
      plane([0, 1, 0], [0, 0.1, 0]),
      plane([1, 0, 0], [-0.13, 0, 0]),
      plane([1, 1, 0], [0.05, 0, 0.1]),
      plane([0.3, -0.8, 0.5], [0.02, -0.1, 0.07]),
      // Straight through the rings of vertices round the middle.
      plane([0, 1, 0], [0, 0, 0]),
    ]) {
      const { front, back } = sliceGeometry(solid, cut);

      expectSolid(front);
      expectSolid(back);
      expect(measureGeometry(front).volume + measureGeometry(back).volume).toBeCloseTo(whole, 5);
    }
  });

  it('faces the new surface of each piece across the cut, with flat normals', () => {
    const cut = plane([1, 1, 0], [0, 0, 0]);
    // A box uses slots 0 to 5 for its sides.
    const { front, back } = sliceGeometry(new THREE.BoxGeometry(1, 1, 1), cut, {
      capMaterialIndex: 7,
    });

    for (const [piece, facing] of [
      [front, cut.normal.clone().negate()],
      [back, cut.normal],
    ] as const) {
      const cap = inSlot(piece as THREE.BufferGeometry, 7);

      expect(cap.length).toBeGreaterThan(0);
      for (const [a, b, c] of cap) {
        const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        expect(normal.dot(facing)).toBeCloseTo(1);
        expect(cut.distanceToPoint(a)).toBeCloseTo(0);
      }
    }

    // The normals stored for those faces say the same.
    const normals = (front as THREE.BufferGeometry).getAttribute('normal');
    const index = (front as THREE.BufferGeometry).getIndex() as THREE.BufferAttribute;
    const group = (front as THREE.BufferGeometry).groups.find((g) => g.materialIndex === 7);
    const vertex = index.getX(group?.start ?? 0);
    expect(normals.getX(vertex)).toBeCloseTo(-Math.SQRT1_2);
    expect(normals.getY(vertex)).toBeCloseTo(-Math.SQRT1_2);
  });

  it('keeps the material slots, and gives the cut one of its own', () => {
    // A box has a slot per side: 0 to 5.
    const { front, back } = sliceGeometry(
      new THREE.BoxGeometry(1, 1, 1),
      plane([1, 0, 0], [0, 0, 0]),
    );
    const slots = (geometry: THREE.BufferGeometry | null) =>
      geometry?.groups.map((group) => group.materialIndex);

    // +x keeps its own side and loses -x (slot 1); the cut is slot 6.
    expect(slots(front)).toEqual([0, 2, 3, 4, 5, 6]);
    expect(slots(back)).toEqual([1, 2, 3, 4, 5, 6]);
    // Every triangle is in a slot.
    for (const piece of [front, back] as THREE.BufferGeometry[]) {
      const counted = piece.groups.reduce((sum, group) => sum + group.count, 0);
      expect(counted).toBe(piece.getIndex()?.count);
    }
  });

  it('carries normals and UVs over, interpolated along the cut', () => {
    const box = new THREE.BoxGeometry(2, 2, 2);
    const { front } = sliceGeometry(box, plane([0, 1, 0], [0, 0.5, 0]), { capMaterialIndex: 9 });
    const piece = front as THREE.BufferGeometry;
    const position = piece.getAttribute('position');
    const normal = piece.getAttribute('normal');
    const uv = piece.getAttribute('uv');
    const capVertices = new Set<number>();
    const index = piece.getIndex() as THREE.BufferAttribute;
    for (const group of piece.groups.filter((g) => g.materialIndex === 9)) {
      for (let i = group.start; i < group.start + group.count; i++) {
        capVertices.add(index.getX(i));
      }
    }

    expect(piece.attributes).toHaveProperty('uv');
    const everyVertex = Array.from({ length: position.count }, (_, i) => i);
    // Unit normals everywhere.
    for (const i of everyVertex) {
      expect(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i))).toBeCloseTo(1);
    }

    // On the +x side of a box, u runs along -z and v up: the vertices made by the cut, a quarter
    // of the way down from the top, have v = 0.75.
    const alongTheCut = everyVertex.filter(
      (i) =>
        normal.getX(i) > 0.99 && !capVertices.has(i) && Math.abs(position.getY(i) - 0.5) < 1e-6,
    );
    expect(alongTheCut.length).toBeGreaterThanOrEqual(2);
    for (const i of alongTheCut) {
      expect(uv.getY(i)).toBeCloseTo(0.75);
    }
  });

  it('cuts a piece again, and again', () => {
    // One material all over (a cylinder comes with a slot each for its side and its ends).
    const whole = new THREE.CylinderGeometry(0.4, 0.4, 1.5, 16);
    whole.clearGroups();
    const total = measureGeometry(whole).volume;
    const first = sliceGeometry(whole, plane([0, 1, 0], [0, 0.2, 0]), { capMaterialIndex: 1 });
    const second = sliceGeometry(
      first.back as THREE.BufferGeometry,
      plane([1, 0.5, 0], [0.05, -0.3, 0]),
      { capMaterialIndex: 1 },
    );
    const third = sliceGeometry(
      second.front as THREE.BufferGeometry,
      plane([0, 0.2, 1], [0, 0, 0.02]),
      { capMaterialIndex: 1 },
    );
    const pieces = [first.front, second.back, third.front, third.back];

    for (const piece of pieces) {
      expectSolid(piece);
      // Only ever two slots: the surface it had, and cut faces.
      expect(piece.groups.map((group) => group.materialIndex)).toEqual([0, 1]);
    }
    expect(pieces.reduce((sum, piece) => sum + measureGeometry(piece!).volume, 0)).toBeCloseTo(
      total,
      5,
    );
  });

  it('leaves the hole open when it cuts across a ring', () => {
    // Flat through a torus: the cut is a ring, an outline with a hole in it.
    const torus = new THREE.TorusGeometry(1, 0.3, 12, 24);
    const whole = measureGeometry(torus).volume;
    const { front, back } = sliceGeometry(torus, plane([0, 0, 1], [0, 0, 0.05]), {
      capMaterialIndex: 1,
    });

    expectSolid(front);
    expectSolid(back);
    expect(measureGeometry(front).volume + measureGeometry(back).volume).toBeCloseTo(whole, 5);

    // The new face covers the ring, not the hole in the middle of it.
    const capArea = inSlot(back as THREE.BufferGeometry, 1).reduce(
      (sum, [a, b, c]) => sum + b.clone().sub(a).cross(c.clone().sub(a)).length() / 2,
      0,
    );
    expect(capArea).toBeGreaterThan(1.5);
    expect(capArea).toBeLessThan(Math.PI * (1.3 ** 2 - 0.7 ** 2) + 0.01);
  });

  it('closes each part when it cuts a ring into two', () => {
    // Edge-on through a torus: two separate round faces on each piece.
    const torus = new THREE.TorusGeometry(1, 0.3, 12, 24);
    const whole = measureGeometry(torus).volume;
    const { front, back } = sliceGeometry(torus, plane([1, 0, 0], [0.1, 0, 0]));

    expectSolid(front);
    expectSolid(back);
    expect(measureGeometry(front).volume + measureGeometry(back).volume).toBeCloseTo(whole, 5);
  });

  it('gives back the geometry itself when the plane misses it', () => {
    const box = new THREE.BoxGeometry(1, 1, 1);

    expect(sliceGeometry(box, plane([0, 1, 0], [0, 2, 0]))).toEqual({ front: null, back: box });
    expect(sliceGeometry(box, plane([0, 1, 0], [0, -2, 0]))).toEqual({ front: box, back: null });
    // Flat against a side is not a cut either.
    expect(sliceGeometry(box, plane([0, 1, 0], [0, 0.5, 0])).front).toBeNull();
    expect(sliceGeometry(box, plane([0, 1, 0], [0, -0.5, 0])).back).toBeNull();
  });

  it('does not change the geometry it is given', () => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const before = Array.from(box.getAttribute('position').array);
    const indexBefore = Array.from(box.getIndex()?.array ?? []);

    sliceGeometry(box, plane([1, 1, 1], [0, 0, 0]));

    expect(Array.from(box.getAttribute('position').array)).toEqual(before);
    expect(Array.from(box.getIndex()?.array ?? [])).toEqual(indexBefore);
    expect(box.groups).toHaveLength(6);
  });
});

describe('measureGeometry', () => {
  it('measures a box wherever it is', () => {
    const box = new THREE.BoxGeometry(1, 2, 3).translate(4, 5, 6);
    const { volume, center } = measureGeometry(box);

    expect(volume).toBeCloseTo(6);
    expect(center.x).toBeCloseTo(4);
    expect(center.y).toBeCloseTo(5);
    expect(center.z).toBeCloseTo(6);
  });
});

describe('sliceGeometry, cut again and again', () => {
  /** Each cut is of one of the pieces so far, picked and placed at random: the same every run. */
  const cutUp = (make: () => THREE.BufferGeometry) =>
    cutAgainAndAgain({ geometry: make(), cuts: 100, seed: 1 });

  it.each(TEST_SOLIDS.filter(({ name }) => name !== 'box').map((solid) => [solid.name, solid]))(
    'leaves every piece of a %s closed, and all its volume, over 100 seeded cuts',
    (_name, { make }) => {
      const run = cutUp(make);

      expect(run.cuts).toBe(100);
      expect(run.pieces).toBe(101);
      expect(run.open).toBe(0);
      expect(run.volumeKept).toBeCloseTo(1, 5);
    },
  );

  it('keeps all the volume of a box over 100 seeded cuts', () => {
    expect(cutUp(TEST_SOLIDS[0].make).volumeKept).toBeCloseTo(1, 5);
  });

  /**
   * The 81st cut of the box's run meets a piece cut so often that its outline has points 9 to
   * 32 µm apart, further than the weld joins (6 µm there): the walk round it breaks, as at a gap
   * (F3), and both pieces lose 0.106 of the new face. Put right with F3, in phase 2.
   */
  it.fails('leaves every piece of a box closed over 100 seeded cuts (F3, after many cuts)', () => {
    expect(cutUp(TEST_SOLIDS[0].make).open).toBe(0);
  });
});

/**
 * What the slicer gets wrong today, as the slicer's review found it (F2, F3): written as
 * expected failures, so each passes while the slicer still does it, and fails the day it is
 * put right (phase 2), to be turned into an ordinary test then.
 */
describe('sliceGeometry, where it goes wrong today', () => {
  it('closes a stem whose cap is cut off along its underside, the plane facing down', () => {
    const stem = cutStem('down');

    expect(stem.cutFace).toBeCloseTo(0.25);
    expect(stem.opening).toBeLessThan(1e-6);
    expect(stem.openEdges).toBe(0);
  });

  it.fails('closes it the same with the plane facing up (F2: the face in the plane)', () => {
    const stem = cutStem('up');

    expect(stem.cutFace).toBeCloseTo(0.25);
    expect(stem.opening).toBeLessThan(1e-6);
  });

  it('closes a cut clear of a gap in the mesh: only the gap is left open', () => {
    const { gap, sides } = cutGap('clear of the gap');
    const [above, below] = sides;

    expect(above.opening).toBeCloseTo(gap, 6);
    expect(below.opening).toBeLessThan(1e-6);
    for (const side of sides) {
      expect(side.cutFace).toBeGreaterThan(1);
    }
  });

  it.fails('closes a cut through a gap in the mesh (F3: one gap loses the whole face)', () => {
    const { gap, sides } = cutGap('through the gap');

    for (const side of sides) {
      expect(side.cutFace).toBeGreaterThan(1);
      expect(side.opening).toBeLessThan(gap + 1e-6);
    }
  });
});

/** A geometry as text: its slots, its corners and every attribute, to the millionth. */
function recordOf(geometry: THREE.BufferGeometry | null) {
  if (!geometry) {
    return null;
  }

  const numbers = (values: ArrayLike<number>) =>
    Array.from(values, (value) => String(Number(value.toFixed(6)))).join(' ');

  return {
    groups: geometry.groups
      .map(({ start, count, materialIndex }) => `${start}+${count}:${materialIndex}`)
      .join(' '),
    index: numbers(geometry.getIndex()?.array ?? []),
    ...Object.fromEntries(
      Object.entries(geometry.attributes).map(([name, attribute]) => [
        name,
        numbers(attribute.array),
      ]),
    ),
  };
}

/** Small shapes, each cut twice, and a piece cut again: what the slicer gives today. */
const RECORDED: readonly [string, () => THREE.BufferGeometry][] = [
  ['box', () => new THREE.BoxGeometry(1, 1, 1)],
  ['sphere', () => new THREE.SphereGeometry(0.7, 8, 6)],
  ['cylinder', () => new THREE.CylinderGeometry(0.3, 0.45, 1, 8)],
  ['torus', () => new THREE.TorusGeometry(1, 0.3, 6, 12)],
  ['legs', legs],
  ['stem with a cap', stemWithCap],
];

describe('sliceGeometry, as it cuts today', () => {
  /**
   * The record phase 1 of the slicer's plan is held to: a faster slicer must give these pieces
   * vertex for vertex. Change the record (`vitest -u`) only for a change meant to change them.
   */
  it.each(RECORDED)('cuts a %s as recorded, vertex for vertex', (_name, make) => {
    const solid = make();
    const level = sliceGeometry(solid, plane([0.2, 1, 0.1], [0.05, 0.3, 0]), {
      capMaterialIndex: 9,
    });
    const steep = sliceGeometry(solid, plane([1, -0.4, 0.7], [-0.1, 0.6, 0.05]));
    const again = sliceGeometry(
      level.back as THREE.BufferGeometry,
      plane([0, 0.3, 1], [0, 0, 0.1]),
      {
        capMaterialIndex: 9,
      },
    );

    expect(
      [level, steep, again].map(({ front, back }) => ({
        front: recordOf(front),
        back: recordOf(back),
      })),
    ).toMatchSnapshot();
  });
});
