import * as THREE from 'three';
import { attributeValues, type SlicedFace, withRoom } from '@/modules/game/engine/geometrySlicer';

/**
 * Where a cut has marked a piece: every vertex of every piece carries its scar (`SCAR`), three
 * numbers the cut's look reads (`engine/cutLook.ts`): how far it is from the nearest cut that went
 * through it, when that cut was made, and the cut face it shows. So one material draws every
 * cut face, and one variant of each surface draws the scorched rim along every cut, whichever
 * piece it is on and however old: nothing of a piece is in a material.
 *
 * - **The distance** is worked out as the cut is made (`markSplit`), from the faces the cut went
 *   through: 0 on them, then outward over the surface, as far as `SCAR.reach`. A face of the
 *   plane the cut did not go through (an arm cut off beside the trunk, R2) marks nothing: the
 *   trunk shows no line round it where the plane crossed it.
 * - **The time** is the game's (`CutMarks.now`): the face and the rim cool from it.
 * - **The cut face** is an index into the look's palette, given when the solid is first cut: the
 *   slicer carries it into every piece and every face it closes, as it carries any attribute.
 */

/** The scar's attribute, and what is in it. */
export const SCAR = {
  attribute: 'scar',
  /** How far from a cut the rim is worked out, in metres: past this the surface is as it was. */
  reach: 0.03,
  /** No cut near: further than any rim reaches. */
  none: 1e3,
} as const;

/** Off the plane by less than this (a share of the solid's size), a vertex is on it. */
const ON_PLANE = 1e-6;
/** Places closer than this (metres) are one: a seam in the mesh, or a face's copy of a corner. */
const GRAIN = 1e5;
/** The most rounds the rim is spread over the surface: it reaches its edge in two or three. */
const ROUNDS = 8;

/** Give `geometry` a scar if it has none: no cut near, showing cut face `face`. */
export function addScar(geometry: THREE.BufferGeometry, face: number) {
  if (geometry.getAttribute(SCAR.attribute)) {
    return;
  }

  const count = geometry.getAttribute('position').count;
  const values = new Float32Array(count * 3);
  for (let at = 0; at < values.length; at += 3) {
    values[at] = SCAR.none;
    values[at + 2] = face;
  }
  geometry.setAttribute(SCAR.attribute, new THREE.BufferAttribute(values, 3));
}

/** The arrays the rim is spread in, kept from one cut to the next. */
const ROOM = {
  away: new Float64Array(0),
  canon: new Int32Array(0),
  table: new Int32Array(0),
  rounded: new Float64Array(0),
  reach: new Float64Array(0),
  near: new Int32Array(0),
};

export interface MarkSplitParams {
  /** One solid's split: its piece in front of the plane and behind it, `null` where none. */
  sides: readonly (THREE.BufferGeometry | null)[];
  /** The faces between them (`Sliced.faces`), and which of them the cut goes through. */
  faces: readonly SlicedFace[];
  cut: readonly boolean[];
  plane: THREE.Plane;
  /** The game's time as the cut is made, in seconds. */
  now: number;
}

/**
 * Mark the cut on both sides of one solid's split, in place: the faces it went through scarred
 * at 0, as of `now`; and the surface round them, as far as `SCAR.reach` over it, at how far each
 * vertex is from them, where that is nearer than any earlier cut. Each side must have a scar
 * (`addScar`): the slicer carried it over from the solid.
 */
export function markSplit({ sides, faces, cut, plane, now }: MarkSplitParams) {
  sides.forEach((geometry, side) => {
    if (geometry) {
      const runs = faces
        .filter((_, face) => cut[face])
        .map((face) => (side === 0 ? face.front : face.back));
      markSide(geometry, { runs, plane, now });
    }
  });
}

interface MarkSideParams {
  /** The triangles of the faces the cut went through, in this side's index. */
  runs: readonly SlicedFace['front'][];
  plane: THREE.Plane;
  now: number;
}

/**
 * One side of a split marked: its faces of the cut at 0, then the rim spread from where they
 * meet the surface. A vertex's distance is how far it is off the plane where it is next to the
 * cut's edge (the edge lies in the plane: that is exact over a triangle there), and one edge more
 * each step out, never further than `SCAR.reach` but for the last. A vertex on the plane that is
 * no corner of a face cut is the edge of a face the cut did not go through: the rim stops there.
 */
function markSide(geometry: THREE.BufferGeometry, { runs, plane, now }: MarkSideParams) {
  const scarAttribute = geometry.getAttribute(SCAR.attribute) as THREE.BufferAttribute | undefined;
  const index = geometry.getIndex();

  if (!scarAttribute || !index) {
    return;
  }

  const scar = scarAttribute.array as Float32Array;
  const corners = index.array;
  const places = attributeValues(geometry.getAttribute('position'));
  const count = places.length / 3;
  const { normal, constant } = plane;

  // How far each vertex is off the plane, and how big the solid is, for what is on it.
  ROOM.away = withRoom(ROOM.away, count);
  const { away } = ROOM;
  let largest = 0;
  for (let vertex = 0; vertex < count; vertex++) {
    const x = places[vertex * 3];
    const y = places[vertex * 3 + 1];
    const z = places[vertex * 3 + 2];
    away[vertex] = Math.abs(normal.x * x + normal.y * y + normal.z * z + constant);
    largest = Math.max(largest, Math.abs(x), Math.abs(y), Math.abs(z));
  }
  const onPlane = ON_PLANE * (1 + largest);

  // The faces of the cut: at 0, as of now.
  for (const { start, count: length } of runs) {
    for (let at = start; at < start + length; at++) {
      const vertex = corners[at];
      scar[vertex * 3] = 0;
      scar[vertex * 3 + 1] = now;
    }
  }

  // The triangles near the plane: the rim is spread over these alone. A face of the cut is among
  // them, and gives the edge its places.
  const triangles = corners.length / 3;
  ROOM.near = withRoom(ROOM.near, triangles);
  const { near } = ROOM;
  let nearCount = 0;
  for (let triangle = 0; triangle < triangles; triangle++) {
    const a = corners[triangle * 3];
    const b = corners[triangle * 3 + 1];
    const c = corners[triangle * 3 + 2];
    if (Math.min(away[a], away[b], away[c]) < SCAR.reach) {
      near[nearCount++] = triangle;
    }
  }

  if (nearCount === 0 || runs.length === 0) {
    return;
  }

  // Each vertex of those triangles is the first at its place (`canon`), so the rim crosses a
  // seam in the mesh, and a face of the cut's corner is the surface's vertex at the same place.
  const canon = canonOf({ corners, places, near, nearCount, count });
  ROOM.reach = withRoom(ROOM.reach, count);
  const { reach } = ROOM;
  reach.fill(Infinity, 0, count);
  for (const { start, count: length } of runs) {
    for (let at = start; at < start + length; at++) {
      reach[canon[corners[at]]] = 0;
    }
  }

  // Spread out from the edge of the cut, a round at a time, until nothing changes.
  for (let round = 0; round < ROUNDS; round++) {
    let changed = false;

    for (let at = 0; at < nearCount; at++) {
      const triangle = near[at];
      for (let edge = 0; edge < 3; edge++) {
        const from = corners[triangle * 3 + edge];
        const to = corners[triangle * 3 + ((edge + 1) % 3)];
        changed = spread({ from, to, canon, reach, away, places, onPlane }) || changed;
        changed = spread({ from: to, to: from, canon, reach, away, places, onPlane }) || changed;
      }
    }

    if (!changed) {
      break;
    }
  }

  // The rim, where it is nearer than an earlier cut's.
  for (let at = 0; at < nearCount; at++) {
    const triangle = near[at];
    for (let corner = 0; corner < 3; corner++) {
      const vertex = corners[triangle * 3 + corner];
      const distance = reach[canon[vertex]];
      if (distance < scar[vertex * 3]) {
        scar[vertex * 3] = distance;
        scar[vertex * 3 + 1] = now;
      }
    }
  }
  scarAttribute.needsUpdate = true;
}

interface CanonParams {
  corners: ArrayLike<number>;
  places: ArrayLike<number>;
  near: Int32Array;
  nearCount: number;
  count: number;
}

/**
 * Each vertex of the triangles near the plane, as the first of them at its place (rounded to
 * `GRAIN`): a hash of the rounded places, on typed arrays kept from one cut to the next. Every
 * other vertex is itself.
 */
function canonOf({ corners, places, near, nearCount, count }: CanonParams): Int32Array {
  ROOM.canon = withRoom(ROOM.canon, count);
  const { canon } = ROOM;
  for (let vertex = 0; vertex < count; vertex++) {
    canon[vertex] = vertex;
  }

  // Open addressing, at most half full.
  const room = 2 ** Math.ceil(Math.log2(nearCount * 6 + 2));
  const mask = room - 1;
  ROOM.table = withRoom(ROOM.table, room);
  ROOM.rounded = withRoom(ROOM.rounded, room * 3);
  const { table, rounded } = ROOM;
  table.fill(-1, 0, room);

  for (let at = 0; at < nearCount; at++) {
    for (let corner = 0; corner < 3; corner++) {
      const vertex = corners[near[at] * 3 + corner];
      const rx = Math.round(places[vertex * 3] * GRAIN);
      const ry = Math.round(places[vertex * 3 + 1] * GRAIN);
      const rz = Math.round(places[vertex * 3 + 2] * GRAIN);
      let slot =
        (Math.imul(rx | 0, 73_856_093) ^
          Math.imul(ry | 0, 19_349_663) ^
          Math.imul(rz | 0, 83_492_791)) &
        mask;

      while (table[slot] >= 0) {
        if (
          rounded[slot * 3] === rx &&
          rounded[slot * 3 + 1] === ry &&
          rounded[slot * 3 + 2] === rz
        ) {
          break;
        }
        slot = (slot + 1) & mask;
      }

      if (table[slot] < 0) {
        table[slot] = vertex;
        rounded[slot * 3] = rx;
        rounded[slot * 3 + 1] = ry;
        rounded[slot * 3 + 2] = rz;
      }
      canon[vertex] = table[slot];
    }
  }

  return canon;
}

interface SpreadParams {
  from: number;
  to: number;
  canon: Int32Array;
  reach: Float64Array;
  away: Float64Array;
  places: ArrayLike<number>;
  onPlane: number;
}

/**
 * The rim along one edge, `from` → `to`: `to` is as near the cut as `from` is, plus the edge, or
 * (from the cut's own edge) as far as it is off the plane. Only from a vertex within the rim's
 * reach, and never onto the plane: a vertex there that is not the cut's is another face's edge.
 * Whether `to` came nearer.
 */
function spread({ from, to, canon, reach, away, places, onPlane }: SpreadParams): boolean {
  const start = reach[canon[from]];

  if (!(start < SCAR.reach) || away[to] <= onPlane) {
    return false;
  }

  const dx = places[to * 3] - places[from * 3];
  const dy = places[to * 3 + 1] - places[from * 3 + 1];
  const dz = places[to * 3 + 2] - places[from * 3 + 2];
  const next = start === 0 ? away[to] : start + Math.sqrt(dx * dx + dy * dy + dz * dz);
  const target = canon[to];

  if (next < reach[target]) {
    reach[target] = next;
    return true;
  }

  return false;
}
