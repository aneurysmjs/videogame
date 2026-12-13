import * as THREE from 'three';

/**
 * Shapes to cut, for the slicer's tests and the cut bench (`engine/cutBench.ts`): closed solids
 * of the kinds the game cuts, and four made for the faults the slicer's review found (F1 to F4):
 * cases it got wrong before phase 2 of its plan, and separate lumps (F1), which it still keeps
 * as one piece. Each call makes a new geometry.
 */

/** A closed solid to cut, by name. */
export interface TestSolid {
  name: string;
  make(): THREE.BufferGeometry;
}

/** Five closed solids: flat sides, a ring of vertices, a hole through it, and no index. */
export const TEST_SOLIDS: readonly TestSolid[] = [
  { name: 'box', make: () => new THREE.BoxGeometry(1, 2, 3).toNonIndexed() },
  { name: 'sphere', make: () => new THREE.SphereGeometry(0.7, 16, 12) },
  { name: 'cylinder', make: () => new THREE.CylinderGeometry(0.3, 0.45, 1, 16) },
  { name: 'capsule', make: () => new THREE.CapsuleGeometry(0.4, 1, 8, 16) },
  { name: 'torus', make: () => new THREE.TorusGeometry(1, 0.3, 12, 24) },
];

/** How tall `legs()` stands, and how high its legs reach: the hips are above. */
export const LEGS = { height: 2, legs: 1 } as const;

/**
 * Two legs under a pair of hips, as one closed mesh (an arch, 2 wide, 2 tall and 0.5 deep, its
 * legs 0.6 wide and 1 tall), standing on the floor. Cut level through the legs, the piece below
 * is two shins with air between them (F1).
 */
export function legs(): THREE.BufferGeometry {
  const shape = new THREE.Shape([
    new THREE.Vector2(-1, 0),
    new THREE.Vector2(-0.4, 0),
    new THREE.Vector2(-0.4, LEGS.legs),
    new THREE.Vector2(0.4, LEGS.legs),
    new THREE.Vector2(0.4, 0),
    new THREE.Vector2(1, 0),
    new THREE.Vector2(1, LEGS.height),
    new THREE.Vector2(-1, LEGS.height),
  ]);

  return new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false }).translate(
    0,
    0,
    -0.25,
  );
}

/** How `tee()` is made: its trunk's half width and height, its arms' reach either side and top. */
export const TEE = { trunk: 0.3, height: 2, reach: 1.5, top: 2.6 } as const;

/**
 * A trunk with an arm out either side at the top, as one closed mesh (a T, 3 wide, 2.6 tall and
 * 0.5 deep, its trunk 0.6 wide), standing on the floor. A plane can cross one arm and the trunk
 * apart, with air between: a stroke across the arm should take its end off and leave the trunk
 * whole (R2).
 */
export function tee(): THREE.BufferGeometry {
  const { trunk, height, reach, top } = TEE;
  const shape = new THREE.Shape([
    new THREE.Vector2(-trunk, 0),
    new THREE.Vector2(trunk, 0),
    new THREE.Vector2(trunk, height),
    new THREE.Vector2(reach, height),
    new THREE.Vector2(reach, top),
    new THREE.Vector2(-reach, top),
    new THREE.Vector2(-reach, height),
    new THREE.Vector2(-trunk, height),
  ]);

  return new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false }).translate(
    0,
    0,
    -0.25,
  );
}

/** How `stemWithCap()` is made: the stem's half width, the cap's, and where the cap starts. */
export const STEM = { half: 0.25, capHalf: 1, underside: 1, top: 1.5 } as const;

/**
 * A cap on a stem, as one closed mesh whose vertices are shared: a stem 0.5 square and 1 tall,
 * under a cap 2 square and 0.5 thick. The cap's underside is a flat ring round the top of the
 * stem, at `STEM.underside`. Cut along it, the ring lies in the cut plane (F2).
 */
export function stemWithCap(): THREE.BufferGeometry {
  const { half, capHalf, underside, top } = STEM;
  const square = (size: number, y: number) => [
    [-size, y, -size],
    [size, y, -size],
    [size, y, size],
    [-size, y, size],
  ];
  // The stem's foot, the top of the stem, the cap's outer edge underneath, and the cap's top.
  const foot = 0;
  const neck = 4;
  const rim = 8;
  const crown = 12;
  const points = [
    ...square(half, 0),
    ...square(half, underside),
    ...square(capHalf, underside),
    ...square(capHalf, top),
  ].flat();
  const ring = [0, 1, 2, 3];
  const next = (k: number) => (k + 1) % 4;
  /** Each a quad's corners, counter-clockwise from outside: two triangles. */
  const quads = [
    // Sides of the stem, then of the cap.
    ...ring.map((k) => [foot + k, neck + k, neck + next(k), foot + next(k)]),
    ...ring.map((k) => [rim + k, crown + k, crown + next(k), rim + next(k)]),
    // The underside of the cap: a ring round the stem, facing down.
    ...ring.map((k) => [rim + k, rim + next(k), neck + next(k), neck + k]),
    // The foot, facing down, and the top, facing up.
    [foot, foot + 1, foot + 2, foot + 3],
    [crown, crown + 3, crown + 2, crown + 1],
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]));
  geometry.computeVertexNormals();

  return geometry;
}

/** A sphere with a gap: the shape, and the area the missing triangle leaves open. */
export interface SphereWithGap {
  geometry: THREE.BufferGeometry;
  gap: number;
}

/**
 * A sphere 0.7 across with one triangle taken out, the first one a level cut at `throughY`
 * passes through: a mesh with a gap, as a model that was never closed has (F3).
 */
export function sphereWithGap(throughY: number): SphereWithGap {
  const geometry = new THREE.SphereGeometry(0.7, 16, 12);
  const position = geometry.getAttribute('position');
  const corners = Array.from(geometry.getIndex()?.array ?? []);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();

  for (let corner = 0; corner < corners.length; corner += 3) {
    const ys = [0, 1, 2].map((k) => position.getY(corners[corner + k]));

    if (Math.min(...ys) < throughY && Math.max(...ys) > throughY) {
      a.fromBufferAttribute(position, corners[corner]);
      b.fromBufferAttribute(position, corners[corner + 1]).sub(a);
      c.fromBufferAttribute(position, corners[corner + 2]).sub(a);
      corners.splice(corner, 3);
      geometry.setIndex(corners);
      geometry.clearGroups();

      return { geometry, gap: b.cross(c).length() / 2 };
    }
  }

  throw new Error(`No triangle of the sphere crosses y = ${throughY}`);
}

/** A corner of a prism's floor: its x and z. */
export type FloorCorner = readonly [number, number];

/**
 * A five-pointed star drawn in one stroke, its points 1 from its middle: the pentagon in the
 * middle is gone round twice. Cut level, a prism on it has an outline that crosses itself five
 * times (F4).
 */
export const STAR: readonly FloorCorner[] = [0, 2, 4, 1, 3].map((k) => {
  const angle = Math.PI / 2 + (2 * Math.PI * k) / 5;

  return [Math.cos(angle), -Math.sin(angle)] as const;
});

/**
 * A figure of eight with one loop four times the other (2 and 0.5 of area): the small one goes
 * round the other way, as where a model's surface folds through itself. A prism on it holds 1.5
 * of volume a unit of height, the fold taken off. Cut level, its outline crosses itself once,
 * and three's triangulation covers both loops alike (F4).
 */
export const FOLD: readonly FloorCorner[] = [
  [0, 0],
  [3, 2],
  [3, 0],
  [0, 1],
];

/**
 * A prism 1 tall standing on `floor`, a shape drawn in one stroke that may cross itself, as one
 * closed mesh: each edge is used once each way, and where the stroke crosses itself, so do its
 * sides.
 */
export function prismOn(floor: readonly FloorCorner[]): THREE.BufferGeometry {
  const count = floor.length;
  const points = [0, 1].flatMap((y) => floor.flatMap(([x, z]) => [x, y, z]));
  const bottom = (k: number) => k % count;
  const top = (k: number) => count + (k % count);
  const around = Array.from({ length: count }, (_, k) => k);
  const corners = [
    // Each side two triangles, then the bottom and the top as fans from the first corner.
    ...around.flatMap((k) => [
      [bottom(k), bottom(k + 1), top(k + 1)],
      [bottom(k), top(k + 1), top(k)],
    ]),
    ...around.slice(1, -1).flatMap((k) => [
      [bottom(0), bottom(k + 1), bottom(k)],
      [top(0), top(k), top(k + 1)],
    ]),
  ].flat();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setIndex(corners);
  geometry.computeVertexNormals();

  return geometry;
}
