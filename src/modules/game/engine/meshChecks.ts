import * as THREE from 'three';

/**
 * What a cut left: measures of a geometry's surface, for the slicer's tests and the cut bench
 * (`engine/cutBench.ts`, `pnpm bench:cuts`). Nothing here is used by the game while it runs.
 *
 * Places are welded by position (`WELD`, a fraction of the geometry's size), so a seam that
 * repeats a vertex for its UVs, and the copies a cut face makes of the outline, count as one
 * place.
 */

/** Two vertices closer than this fraction of the geometry's size are one place. */
const WELD = 1e-6;
/** A triangle with less area than this fraction of the size squared has none. */
const NO_AREA = 1e-10;

/** The corners of every triangle, three vertex numbers each. */
function cornersOf(geometry: THREE.BufferGeometry): number[] {
  const index = geometry.getIndex();
  const count = index ? index.count : geometry.getAttribute('position').count;

  return Array.from({ length: count - (count % 3) }, (_, corner) =>
    index ? index.getX(corner) : corner,
  );
}

/** How big the geometry is: the radius of the sphere round it. */
function sizeOf(geometry: THREE.BufferGeometry): number {
  geometry.computeBoundingSphere();

  return Math.max(geometry.boundingSphere?.radius ?? 1, 1e-9);
}

/** Each vertex's place: the same number for vertices within `WELD` of each other. */
function placesOf(geometry: THREE.BufferGeometry): Int32Array {
  const position = geometry.getAttribute('position');
  const step = sizeOf(geometry) * WELD;
  const found = new Map<string, number>();
  const places = new Int32Array(position.count);

  for (let vertex = 0; vertex < position.count; vertex++) {
    const key = [position.getX(vertex), position.getY(vertex), position.getZ(vertex)]
      .map((value) => Math.round(value / step))
      .join(':');
    let place = found.get(key);

    if (place === undefined) {
      place = found.size;
      found.set(key, place);
    }
    places[vertex] = place;
  }

  return places;
}

/**
 * How far the surface is from closed: the length of the sum of every triangle's area as a
 * vector along its normal. Zero over a closed surface, however its vertices are shared; a hole
 * leaves about its own area.
 */
export function openingOf(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position');
  const corners = cornersOf(geometry);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const sum = new THREE.Vector3();

  for (let corner = 0; corner < corners.length; corner += 3) {
    a.fromBufferAttribute(position, corners[corner]);
    b.fromBufferAttribute(position, corners[corner + 1]).sub(a);
    c.fromBufferAttribute(position, corners[corner + 2]).sub(a);
    sum.addScaledVector(b.cross(c), 0.5);
  }

  return sum.length();
}

/** The area of the triangles in material slot `slot`, or of all of them. */
export function areaOf(geometry: THREE.BufferGeometry, slot?: number): number {
  const position = geometry.getAttribute('position');
  const corners = cornersOf(geometry);
  const groups =
    slot === undefined
      ? [{ start: 0, count: corners.length }]
      : geometry.groups.filter((group) => group.materialIndex === slot);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let area = 0;

  for (const { start, count } of groups) {
    for (let corner = start; corner + 2 < start + count; corner += 3) {
      a.fromBufferAttribute(position, corners[corner]);
      b.fromBufferAttribute(position, corners[corner + 1]).sub(a);
      c.fromBufferAttribute(position, corners[corner + 2]).sub(a);
      area += b.cross(c).length() / 2;
    }
  }

  return area;
}

/** The number of triangles. */
export function triangleCount(geometry: THREE.BufferGeometry): number {
  return Math.floor(cornersOf(geometry).length / 3);
}

/**
 * How many separate lumps the geometry is: sets of triangles joined to each other through the
 * places they share. A piece of two shins with air between them is 2.
 */
export function lumpsOf(geometry: THREE.BufferGeometry): number {
  const places = placesOf(geometry);
  const corners = cornersOf(geometry);
  const parent = Int32Array.from({ length: places.length }, (_, place) => place);
  const rootOf = (place: number): number => {
    let at = place;
    while (parent[at] !== at) {
      parent[at] = parent[parent[at]];
      at = parent[at];
    }
    return at;
  };

  for (let corner = 0; corner < corners.length; corner += 3) {
    const first = rootOf(places[corners[corner]]);
    for (const other of [corners[corner + 1], corners[corner + 2]]) {
      parent[rootOf(places[other])] = first;
    }
  }

  return new Set(corners.map((vertex) => rootOf(places[vertex]))).size;
}

/**
 * Edges used by one triangle only, after welding: the rim of a hole, or an edge whose other side
 * runs through a vertex it does not have (the earcut faces of a piece cut again). A closed mesh
 * with every edge shared has none.
 */
export function openEdgesOf(geometry: THREE.BufferGeometry): number {
  const places = placesOf(geometry);
  const corners = cornersOf(geometry);
  const uses = new Map<string, number>();

  for (let corner = 0; corner < corners.length; corner += 3) {
    for (let k = 0; k < 3; k++) {
      const from = places[corners[corner + k]];
      const to = places[corners[corner + ((k + 1) % 3)]];

      if (from !== to) {
        const key = from < to ? `${from}:${to}` : `${to}:${from}`;
        uses.set(key, (uses.get(key) ?? 0) + 1);
      }
    }
  }

  return [...uses.values()].filter((count) => count === 1).length;
}

/** Triangles with no area to speak of (`NO_AREA`): drawn and cut again for nothing. */
export function zeroAreaTriangles(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position');
  const corners = cornersOf(geometry);
  const tiny = sizeOf(geometry) ** 2 * NO_AREA;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  let found = 0;

  for (let corner = 0; corner < corners.length; corner += 3) {
    a.fromBufferAttribute(position, corners[corner]);
    b.fromBufferAttribute(position, corners[corner + 1]).sub(a);
    c.fromBufferAttribute(position, corners[corner + 2]).sub(a);
    if (b.cross(c).length() / 2 <= tiny) {
      found += 1;
    }
  }

  return found;
}
