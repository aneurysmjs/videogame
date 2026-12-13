import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cutAgainAndAgain, cutGap, cutStem, GAP_CUTS } from '@/modules/game/engine/cutBench';
import { measureGeometry, sliceGeometry } from '@/modules/game/engine/geometrySlicer';
import { openEdgesOf } from '@/modules/game/engine/meshChecks';
import {
  FOLD,
  legs,
  prismOn,
  sphereWithGap,
  STAR,
  stemWithCap,
  TEST_SOLIDS,
} from '@/modules/game/engine/testShapes';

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

  it('gives back each face it closed: its outlines on the plane, its triangles in both pieces', () => {
    // A torus cut flat (one face, a ring with a hole) and edge-on (two faces, each round).
    const torus = new THREE.TorusGeometry(1, 0.3, 12, 24);
    const flat = plane([0, 0, 1], [0, 0, 0.05]);
    const edgeOn = plane([1, 0, 0], [0.1, 0, 0]);
    const across = sliceGeometry(torus, flat, { capMaterialIndex: 1 });
    const through = sliceGeometry(torus, edgeOn, { capMaterialIndex: 1 });

    expect(across.faces.map((face) => face.rings.length)).toEqual([2]);
    expect(through.faces.map((face) => face.rings.length)).toEqual([1, 1]);

    for (const [{ front, back, faces }, cut] of [
      [across, flat],
      [through, edgeOn],
    ] as const) {
      const cap = (geometry: THREE.BufferGeometry | null) =>
        geometry?.groups.find((group) => group.materialIndex === 1);
      // Their triangles are the faces closing the cut, all of them, and as many in each piece.
      expect(faces.reduce((sum, face) => sum + face.front.count, 0)).toBe(cap(front)?.count);
      expect(faces.reduce((sum, face) => sum + face.back.count, 0)).toBe(cap(back)?.count);
      for (const face of faces) {
        expect(face.front.count).toBe(face.back.count);
        // Its outlines lie on the plane.
        for (const ring of face.rings) {
          for (let at = 0; at < ring.length; at += 3) {
            const point = new THREE.Vector3(ring[at], ring[at + 1], ring[at + 2]);
            expect(Math.abs(cut.distanceToPoint(point))).toBeLessThan(1e-9);
          }
        }
        // A face's first corner is the same point in both pieces.
        const corner = (geometry: THREE.BufferGeometry | null, at: number) =>
          new THREE.Vector3().fromBufferAttribute(
            (geometry as THREE.BufferGeometry).getAttribute('position'),
            (geometry as THREE.BufferGeometry).getIndex()!.getX(at),
          );
        expect(corner(front, face.front.start).distanceTo(corner(back, face.back.start))).toBe(0);
      }
    }
  });

  it('gives back the geometry itself when the plane misses it', () => {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const closing = { outlines: 0, mended: 0, fanned: 0, open: 0 };

    expect(sliceGeometry(box, plane([0, 1, 0], [0, 2, 0]))).toEqual({
      front: null,
      back: box,
      closing,
      faces: [],
    });
    expect(sliceGeometry(box, plane([0, 1, 0], [0, -2, 0]))).toEqual({
      front: box,
      back: null,
      closing,
      faces: [],
    });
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
  const runs = TEST_SOLIDS.flatMap(({ name, make }) =>
    [false, true].map((turned) => ({
      name,
      make,
      turned,
      how: turned ? 'turned round' : 'as drawn',
    })),
  );

  /**
   * Each cut is of one of the pieces so far, picked and placed at random: the same every run. Then
   * the same again with every plane turned round, which swaps the pieces' sides.
   */
  it.each(runs)(
    'leaves every piece of a $name closed over 1,000 seeded cuts, the planes $how',
    ({ make, turned }) => {
      const run = cutAgainAndAgain({ geometry: make(), cuts: 1000, seed: 1, turned });

      expect(run.cuts).toBe(1000);
      expect(run.pieces).toBe(1001);
      expect(run.open).toBe(0);
      expect(run.closing.open).toBe(0);
      expect(run.volumeKept).toBeCloseTo(1, 5);
      // F5: triangles with no area no longer pile up (6% of them, before phase 2).
      expect(run.zeroArea).toBeLessThan(run.triangles / 200);
    },
  );
});

/**
 * What the slicer got wrong before phase 2 of its plan, as its review found it (F2 to F5), and
 * the cases it always got right beside them.
 */
describe('sliceGeometry, faces in the plane, gaps and folds', () => {
  const areaOf = ([a, b, c]: THREE.Vector3[]) =>
    b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;

  it('closes a stem whose cap is cut off along its underside, the plane facing down', () => {
    const stem = cutStem('down');

    expect(stem.cutFace).toBeCloseTo(0.25);
    expect(stem.opening).toBeLessThan(1e-6);
    expect(stem.openEdges).toBe(0);
  });

  it('closes it the same with the plane facing up (F2: the face in the plane)', () => {
    const stem = cutStem('up');

    expect(stem.cutFace).toBeCloseTo(0.25);
    expect(stem.opening).toBeLessThan(1e-6);
    expect(stem.openEdges).toBe(0);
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

  it('closes a cut through a gap in the mesh, across the gap (F3)', () => {
    const { gap, sides } = cutGap('through the gap');

    for (const side of sides) {
      expect(side.cutFace).toBeGreaterThan(1);
      expect(side.opening).toBeLessThan(gap + 1e-6);
    }
    // The outline the gap broke is mended: its ends were near.
    const { closing } = sliceGeometry(
      sphereWithGap(GAP_CUTS.through).geometry,
      plane([0, 1, 0], [0, GAP_CUTS.through, 0]),
    );
    expect(closing).toEqual({ outlines: 1, mended: 1, fanned: 0, open: 0 });
  });

  it.each([
    ['a star, whose outline crosses itself five times', STAR],
    ['a fold, whose outline crosses itself once', FOLD],
  ] as const)('closes %s, either way the plane faces (F4)', (_name, floor) => {
    const prism = prismOn(floor);
    const whole = measureGeometry(prism).volume;

    for (const normal of [1, -1]) {
      const { front, back, closing } = sliceGeometry(prism, plane([0, normal, 0], [0, 0.4, 0]));

      expectSolid(front);
      expectSolid(back);
      // It stands 1 tall: 0.4 of it is below the cut.
      expect(measureGeometry(normal > 0 ? back : front).volume).toBeCloseTo(0.4 * whole, 5);
      expect(measureGeometry(normal > 0 ? front : back).volume).toBeCloseTo(0.6 * whole, 5);
      expect(closing).toMatchObject({ outlines: 1, mended: 0, open: 0 });
    }
  });

  it('fills a fold by a fan, as it is wound: its small loop takes back its own area (F4)', () => {
    // Three's triangulation covers both loops alike, more than the outline holds.
    for (const normal of [1, -1]) {
      const { closing } = sliceGeometry(prismOn(FOLD), plane([0, normal, 0], [0, 0.4, 0]));

      expect(closing.fanned).toBe(1);
    }
  });

  it('fills a cut face with no triangle of no area, and every point of its outline (F5)', () => {
    // At a slant through a box of 8 segments a side, the outline crosses each side's grid in a
    // line: long straight runs, where three's triangulation left triangles with no area (12 of
    // 67 here before phase 2) and points out (9 edges of the piece unpaired).
    const box = new THREE.BoxGeometry(1, 1, 1, 8, 8, 8);
    const { back } = sliceGeometry(box, plane([0.5, 1, 0.3], [0, 0.05, 0]), {
      capMaterialIndex: 9,
    });
    const face = inSlot(back as THREE.BufferGeometry, 9);

    // 72 points: 70 triangles.
    expect(face).toHaveLength(70);
    for (const triangle of face) {
      expect(areaOf(triangle)).toBeGreaterThan(1e-6);
    }
    expect(openEdgesOf(back as THREE.BufferGeometry)).toBe(0);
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
   * The record phase 1 of the slicer's plan was held to (a faster slicer gave these pieces vertex
   * for vertex), changed on purpose by phase 2: its cut faces' triangles, and the order of their
   * points. Change the record (`vitest -u`) only for a change meant to change them.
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
