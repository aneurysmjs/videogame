import * as THREE from 'three';
import { attributeValues, type SlicedFace, withRoom } from '@/modules/game/engine/geometrySlicer';

/**
 * What a cut leaves, lump by lump: triangles that hang together are one lump, and lumps that
 * touch are one piece. So a cut at the knees leaves two shins, not one piece of both, and a cut
 * the beam took across one arm leaves the body beside it whole.
 *
 * - **A lump** is the triangles of one solid's split that share a corner, or a place (two corners
 *   at the same place, give or take rounding: a seam in the mesh), each side of the plane apart,
 *   the faces that closed the cut included. A face the cut did not go through is taken out of
 *   both sides, and its two sides are one lump across it again.
 * - **A piece** is lumps of different shells (closed surfaces: a mesh, or a part of one that
 *   touches the rest nowhere) that touch (their boxes meet), as a robot's head sits on its body and
 *   a weapon is in its hands, joined the most overlapping first, never across the plane, and never
 *   two lumps of one shell: what the cut parted stays parted, whatever it lies against.
 *
 * It works on typed arrays kept from one cut to the next, as the slicer does.
 */

/** One solid of a cut, as the slicer left it. */
export interface SplitPart {
  /** Its piece in front of the plane and its piece behind, `null` where it has none. */
  front: THREE.BufferGeometry | null;
  back: THREE.BufferGeometry | null;
  /** The faces between the two (`Sliced.faces`), and which of them the cut goes through. */
  faces: readonly SlicedFace[];
  cut: readonly boolean[];
}

/** Triangles of one solid's split that hang together. */
export interface Lump {
  /** The solid it is of, as `SplitPart`s are listed. */
  part: number;
  /**
   * The closed surface of that solid it was part of before the cut: lumps of one shell are never
   * joined but through a face the cut did not go through.
   */
  shell: number;
  /** 1: in front of the plane; -1: behind it; 0: both, held together by a face not cut. */
  side: 1 | 0 | -1;
  volume: number;
  /** Its first moment: its centre of mass times its volume. */
  moment: THREE.Vector3;
  /**
   * Its second moments about the origin of the cut's frame, for a density of 1 (R8): the
   * integrals of xx, yy, zz, xy, yz and zx over it. What it takes to turn it.
   */
  second: Float64Array;
  /** The box round it. */
  box: THREE.Box3;
}

/** Each triangle's lump, of one piece of a split: -1 for one taken out (a face not cut). */
export interface PartLumps {
  front: Int32Array | null;
  back: Int32Array | null;
}

/** The lumps a cut left, and which lump each triangle of each split is in. */
export interface CutLumps {
  lumps: Lump[];
  /** As `SplitPart`s are listed. */
  parts: PartLumps[];
}

/** Places closer than this, a share of the largest coordinate, are one (a seam in the mesh). */
const WELD = 1e-6;

/** The arrays lumps are found in, kept from one cut to the next. */
const ROOM = {
  parent: new Int32Array(0),
  canon: new Int32Array(0),
  lumpOf: new Int32Array(0),
  table: new Int32Array(0),
  rounded: new Int32Array(0),
};

/** The root of `vertex`'s set, halving the way there. */
function find(parent: Int32Array, vertex: number): number {
  let at = vertex;

  while (parent[at] !== at) {
    parent[at] = parent[parent[at]];
    at = parent[at];
  }

  return at;
}

function join(parent: Int32Array, a: number, b: number) {
  const rootA = find(parent, a);
  const rootB = find(parent, b);

  if (rootA !== rootB) {
    // The smaller root is kept, so the same mesh gives the same lumps, whatever the order.
    if (rootA < rootB) {
      parent[rootB] = rootA;
    } else {
      parent[rootA] = rootB;
    }
  }
}

/** A geometry's index, or the corners counted out for one with none. */
function cornersOf(geometry: THREE.BufferGeometry): ArrayLike<number> {
  const index = geometry.getIndex();

  if (index) {
    return index.array;
  }

  return Uint32Array.from({ length: geometry.getAttribute('position').count }, (_, at) => at);
}

/** The largest coordinate of any place of `geometries`: the size their weld goes by. */
function largestOf(geometries: readonly (THREE.BufferGeometry | null)[]): number {
  let largest = 0;

  for (const geometry of geometries) {
    if (!geometry) {
      continue;
    }
    const places = attributeValues(geometry.getAttribute('position'));
    for (let at = 0; at < places.length; at++) {
      largest = Math.max(largest, Math.abs(places[at]));
    }
  }

  return largest;
}

interface WeldParams {
  places: ArrayLike<number>;
  count: number;
  /** The first vertex's number in `canon`. */
  offset: number;
  grain: number;
}

/**
 * Give every vertex the first vertex at its place, rounded to `grain`, as the one it is (`canon`):
 * a hash of the rounded places. A seam in the mesh is then no gap, and the sets are found over
 * those alone.
 */
function weld(canon: Int32Array, { places, count, offset, grain }: WeldParams) {
  const room = 2 ** Math.ceil(Math.log2(count * 2 + 2));
  const mask = room - 1;
  const scale = 1 / grain;
  ROOM.table = withRoom(ROOM.table, room);
  ROOM.rounded = withRoom(ROOM.rounded, count * 3);
  const { table, rounded } = ROOM;
  table.fill(-1, 0, room);

  for (let vertex = 0; vertex < count; vertex++) {
    const rx = Math.round(places[vertex * 3] * scale);
    const ry = Math.round(places[vertex * 3 + 1] * scale);
    const rz = Math.round(places[vertex * 3 + 2] * scale);
    rounded[vertex * 3] = rx;
    rounded[vertex * 3 + 1] = ry;
    rounded[vertex * 3 + 2] = rz;
    let slot =
      (Math.imul(rx, 73_856_093) ^ Math.imul(ry, 19_349_663) ^ Math.imul(rz, 83_492_791)) & mask;
    let same = vertex;

    for (let other = table[slot]; other >= 0; other = table[slot]) {
      if (
        rounded[other * 3] === rx &&
        rounded[other * 3 + 1] === ry &&
        rounded[other * 3 + 2] === rz
      ) {
        same = other;
        break;
      }
      slot = (slot + 1) & mask;
    }

    if (same === vertex) {
      table[slot] = vertex;
    }
    canon[vertex + offset] = same + offset;
  }
}

interface StitchParams {
  part: SplitPart;
  front: ArrayLike<number>;
  back: ArrayLike<number>;
  /** Each vertex as it is welded (`weld`); the back piece's from `offset` on. */
  canon: Int32Array;
  offset: number;
  /** Stitch the faces the cut goes through (`true`), or those it does not. */
  cut: boolean;
}

/**
 * Join the two sides across the faces: each corner of a face's triangles in the front piece to
 * the same corner in the back piece. The slicer lays each triangle as (a, b, c) in the back piece
 * and (a, c, b) in the front, one after the other.
 */
function stitch(parent: Int32Array, { part, front, back, canon, offset, cut }: StitchParams) {
  part.faces.forEach((face, index) => {
    if (part.cut[index] !== cut) {
      return;
    }
    for (let k = 0; k < face.front.count; k += 3) {
      const f = face.front.start + k;
      const b = face.back.start + k;
      join(parent, canon[front[f]], canon[back[b] + offset]);
      join(parent, canon[front[f + 1]], canon[back[b + 2] + offset]);
      join(parent, canon[front[f + 2]], canon[back[b + 1] + offset]);
    }
  });
}

/** Mark the triangles of the faces the cut does not go through, in one piece, as taken out. */
function takeOut(labels: Int32Array, runs: readonly SlicedFace['front'][]) {
  for (const { start, count } of runs) {
    labels.fill(-2, start / 3, (start + count) / 3);
  }
}

/**
 * Numbers summed a lump while its triangles are measured: volume, first moment, box, second
 * moments (xx, yy, zz, xy, yz, zx).
 */
const SUMS = 16;

/** `count` lumps' sums, ready to add to: nothing yet, and a box round nothing. */
function emptySums(count: number): Float64Array {
  const sums = new Float64Array(count * SUMS);
  for (let lump = 0; lump < count; lump++) {
    sums.fill(Infinity, lump * SUMS + 4, lump * SUMS + 7);
    sums.fill(-Infinity, lump * SUMS + 7, lump * SUMS + 10);
  }

  return sums;
}

interface MeasureSideParams {
  corners: ArrayLike<number>;
  places: ArrayLike<number>;
  /** Each triangle's lump, `first` and up; one below 0 is left out. */
  own: Int32Array;
  first: number;
  sums: Float64Array;
}

/**
 * Add each triangle of one piece to its lump's sums: the tetrahedron it makes with the origin
 * (as `measureGeometry`: a · (b × c) / 6, and a quarter of its corners for its centre), its box,
 * and the tetrahedron's second moments (over one with a corner at the origin, the integral of
 * x·y is its volume / 20 times the sum of x·y at the other three corners plus the sum of their
 * x's times the sum of their y's).
 */
function measureSide({ corners, places, own, first, sums }: MeasureSideParams) {
  for (let triangle = 0; triangle < own.length; triangle++) {
    if (own[triangle] < 0) {
      continue;
    }
    const at = (own[triangle] - first) * SUMS;
    const a = corners[triangle * 3] * 3;
    const b = corners[triangle * 3 + 1] * 3;
    const c = corners[triangle * 3 + 2] * 3;
    const ax = places[a];
    const ay = places[a + 1];
    const az = places[a + 2];
    const bx = places[b];
    const by = places[b + 1];
    const bz = places[b + 2];
    const cx = places[c];
    const cy = places[c + 1];
    const cz = places[c + 2];
    const part =
      (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    const weight = part / 4;
    sums[at] += part;
    sums[at + 1] += (ax + bx + cx) * weight;
    sums[at + 2] += (ay + by + cy) * weight;
    sums[at + 3] += (az + bz + cz) * weight;
    sums[at + 4] = Math.min(sums[at + 4], ax, bx, cx);
    sums[at + 5] = Math.min(sums[at + 5], ay, by, cy);
    sums[at + 6] = Math.min(sums[at + 6], az, bz, cz);
    sums[at + 7] = Math.max(sums[at + 7], ax, bx, cx);
    sums[at + 8] = Math.max(sums[at + 8], ay, by, cy);
    sums[at + 9] = Math.max(sums[at + 9], az, bz, cz);
    const sx = ax + bx + cx;
    const sy = ay + by + cy;
    const sz = az + bz + cz;
    const twentieth = part / 20;
    sums[at + 10] += (ax * ax + bx * bx + cx * cx + sx * sx) * twentieth;
    sums[at + 11] += (ay * ay + by * by + cy * cy + sy * sy) * twentieth;
    sums[at + 12] += (az * az + bz * bz + cz * cz + sz * sz) * twentieth;
    sums[at + 13] += (ax * ay + bx * by + cx * cy + sx * sy) * twentieth;
    sums[at + 14] += (ay * az + by * bz + cy * cz + sy * sz) * twentieth;
    sums[at + 15] += (az * ax + bz * bx + cz * cx + sz * sx) * twentieth;
  }
}

/** Lump `index` of `sums` as a `Lump`. */
interface LumpFromSumsParams {
  sums: Float64Array;
  index: number;
  part: number;
  shell: number;
  side: Lump['side'];
}

function lumpFromSums({ sums, index, part, shell, side }: LumpFromSumsParams): Lump {
  const at = index * SUMS;

  return {
    part,
    shell,
    side,
    volume: sums[at],
    moment: new THREE.Vector3(sums[at + 1], sums[at + 2], sums[at + 3]),
    second: sums.slice(at + 10, at + 16),
    box: new THREE.Box3(
      new THREE.Vector3(sums[at + 4], sums[at + 5], sums[at + 6]),
      new THREE.Vector3(sums[at + 7], sums[at + 8], sums[at + 9]),
    ),
  };
}

/** The lumps of one solid the plane went through, added to `lumps`; their shells from `shells`. */
interface SplitLumpsParams {
  part: SplitPart;
  index: number;
  lumps: Lump[];
  shells: number;
}

interface SplitLumps {
  labels: PartLumps;
  /** Shells there are, these included. */
  shells: number;
}

function splitLumps({ part, index, lumps, shells }: SplitLumpsParams): SplitLumps {
  const front = part.front as THREE.BufferGeometry;
  const back = part.back as THREE.BufferGeometry;
  const frontCount = front.getAttribute('position').count;
  const backCount = back.getAttribute('position').count;
  const total = frontCount + backCount;
  ROOM.parent = withRoom(ROOM.parent, total);
  ROOM.canon = withRoom(ROOM.canon, total);
  ROOM.lumpOf = withRoom(ROOM.lumpOf, total);
  const { parent, canon, lumpOf } = ROOM;
  for (let vertex = 0; vertex < total; vertex++) {
    parent[vertex] = vertex;
  }
  lumpOf.fill(-1, 0, total);

  const frontCorners = cornersOf(front);
  const backCorners = cornersOf(back);
  const frontPlaces = attributeValues(front.getAttribute('position'));
  const backPlaces = attributeValues(back.getAttribute('position'));
  const frontLabels = new Int32Array(frontCorners.length / 3);
  const backLabels = new Int32Array(backCorners.length / 3);
  const notCut = part.faces.filter((_, face) => !part.cut[face]);
  takeOut(
    frontLabels,
    notCut.map((face) => face.front),
  );
  takeOut(
    backLabels,
    notCut.map((face) => face.back),
  );

  const sides = [
    { corners: frontCorners, places: frontPlaces, count: frontCount, offset: 0, own: frontLabels },
    {
      corners: backCorners,
      places: backPlaces,
      count: backCount,
      offset: frontCount,
      own: backLabels,
    },
  ];

  const grain = Math.max(largestOf([front, back]), 1e-9) * WELD;
  for (const { places, count, offset } of sides) {
    weld(canon, { places, count, offset, grain });
  }
  for (const { corners, own, offset } of sides) {
    for (let triangle = 0; triangle < own.length; triangle++) {
      if (own[triangle] === -2) {
        continue;
      }
      const a = canon[corners[triangle * 3] + offset];
      join(parent, a, canon[corners[triangle * 3 + 1] + offset]);
      join(parent, a, canon[corners[triangle * 3 + 2] + offset]);
    }
  }
  const across = { part, front: frontCorners, back: backCorners, canon, offset: frontCount };
  stitch(parent, { ...across, cut: false });

  // Each triangle's lump, numbered from `first` as they are come to, and which sides each has.
  const first = lumps.length;
  /** A vertex of each lump, to find its shell by, and its sides: 1 front, 2 back, 3 both. */
  const anchors: number[] = [];
  const sidesOf: number[] = [];
  sides.forEach(({ corners, own, offset }, side) => {
    for (let triangle = 0; triangle < own.length; triangle++) {
      if (own[triangle] === -2) {
        own[triangle] = -1;
        continue;
      }
      const root = find(parent, canon[corners[triangle * 3] + offset]);
      if (lumpOf[root] < 0) {
        lumpOf[root] = first + anchors.length;
        anchors.push(root);
        sidesOf.push(0);
      }
      own[triangle] = lumpOf[root];
      sidesOf[lumpOf[root] - first] |= side + 1;
    }
  });

  // How much of each there is, and the box round it.
  const sums = emptySums(anchors.length);
  for (const { corners, places, own } of sides) {
    measureSide({ corners, places, own, first, sums });
  }

  // Their shells: the lumps joined again across the faces the cut does go through.
  stitch(parent, { ...across, cut: true });
  const shellOf = new Map<number, number>();
  let next = shells;
  anchors.forEach((anchor, at) => {
    const root = find(parent, anchor);
    if (!shellOf.has(root)) {
      shellOf.set(root, next++);
    }
    const side = sidesOf[at] === 1 ? 1 : sidesOf[at] === 2 ? -1 : 0;
    lumps.push(
      lumpFromSums({ sums, index: at, part: index, shell: shellOf.get(root) as number, side }),
    );
  });

  return { labels: { front: frontLabels, back: backLabels }, shells: next };
}

/**
 * The lumps of every solid of a cut, and each triangle's lump. A solid the plane missed is one
 * lump; one it went through is as many as hang together.
 */
export function lumpsOf(parts: readonly SplitPart[]): CutLumps {
  const lumps: Lump[] = [];
  const labels: PartLumps[] = [];
  let shells = 0;

  parts.forEach((part, index) => {
    if (part.front && part.back) {
      const split = splitLumps({ part, index, lumps, shells });
      labels.push(split.labels);
      shells = split.shells;
      return;
    }

    // The plane missed it: one lump, whatever it is made of, on the side it is on.
    const whole = (part.front ?? part.back) as THREE.BufferGeometry;
    const corners = cornersOf(whole);
    const own = new Int32Array(Math.floor(corners.length / 3));
    // A solid with no triangles is no lump at all.
    if (own.length > 0) {
      const sums = emptySums(1);
      measureSide({
        corners,
        places: attributeValues(whole.getAttribute('position')),
        own,
        first: 0,
        sums,
      });
      own.fill(lumps.length);
      const side = part.front ? 1 : -1;
      lumps.push(lumpFromSums({ sums, index: 0, part: index, shell: shells++, side }));
    }
    labels.push(part.front ? { front: own, back: null } : { front: null, back: own });
  });

  return { lumps, parts: labels };
}

/** Lumps joined into pieces: each lump's piece, and how many pieces there are. */
export interface LumpPieces {
  pieceOf: Int32Array;
  count: number;
}

/** Two lumps that may be joined, and how much their boxes overlap. */
interface Touch {
  a: number;
  b: number;
  overlap: number;
}

/**
 * Join lumps that touch into pieces: two lumps of different shells whose boxes, each grown by
 * `skin`, meet, on the same side of the plane (or either on both), the most overlapping first;
 * but never two pieces that already hold lumps of the same shell. Each lump's piece is numbered
 * in the order of its first lump.
 */
export function piecesOf(lumps: readonly Lump[], skin: number): LumpPieces {
  const touches: Touch[] = [];
  const grown = lumps.map((lump) => lump.box.clone().expandByScalar(skin));

  for (let a = 0; a < lumps.length; a++) {
    for (let b = a + 1; b < lumps.length; b++) {
      const sides = lumps[a].side === lumps[b].side || lumps[a].side === 0 || lumps[b].side === 0;
      if (lumps[a].shell === lumps[b].shell || !sides || !grown[a].intersectsBox(grown[b])) {
        continue;
      }
      const both = grown[a].clone().intersect(grown[b]).getSize(new THREE.Vector3());
      touches.push({ a, b, overlap: both.x * both.y * both.z });
    }
  }
  touches.sort((one, other) => other.overlap - one.overlap || one.a - other.a || one.b - other.b);

  const group = lumps.map((_, lump) => lump);
  const shells = lumps.map((lump) => new Set([lump.shell]));
  const rootOf = (lump: number): number => {
    let at = lump;
    while (group[at] !== at) {
      at = group[at];
    }
    return at;
  };

  for (const { a, b } of touches) {
    const rootA = rootOf(a);
    const rootB = rootOf(b);
    if (rootA === rootB || [...shells[rootB]].some((shell) => shells[rootA].has(shell))) {
      continue;
    }
    const [kept, joined] = rootA < rootB ? [rootA, rootB] : [rootB, rootA];
    group[joined] = kept;
    for (const shell of shells[joined]) {
      shells[kept].add(shell);
    }
  }

  const pieceOf = new Int32Array(lumps.length);
  const numbered = new Map<number, number>();
  for (let lump = 0; lump < lumps.length; lump++) {
    const root = rootOf(lump);
    if (!numbered.has(root)) {
      numbered.set(root, numbered.size);
    }
    pieceOf[lump] = numbered.get(root) as number;
  }

  return { pieceOf, count: numbered.size };
}

interface GatherParams {
  /** The split's two pieces (either may be `null`), and each triangle's lump in them. */
  sides: readonly (THREE.BufferGeometry | null)[];
  labels: readonly (Int32Array | null)[];
  /** Each lump's piece, and the pieces to make a geometry for. */
  pieceOf: Int32Array;
  wanted: readonly number[];
}

/** The arrays `gather` works in, kept from one call to the next. */
const GATHER = {
  /** Each vertex of the sides' place in its piece, -1 until taken. */
  newOf: new Int32Array(0),
  /** Every piece's corners, one after another, and its vertices' vertex in the sides. */
  corners: new Uint32Array(0),
  origins: new Int32Array(0),
};

interface GeometryOfParams {
  sides: readonly (THREE.BufferGeometry | null)[];
  /** Its corners in `GATHER.corners`, and its vertices in `GATHER.origins`. */
  first: number;
  corners: number;
  vertices: number;
  groups: readonly THREE.GeometryGroup[];
}

/** A new geometry of a piece's vertices of `sides`: every attribute, its index and its slots. */
function geometryOf({ sides, first, corners, vertices, groups }: GeometryOfParams) {
  const present = sides.find((side) => side !== null) as THREE.BufferGeometry;
  const frontCount = sides[0]?.getAttribute('position').count ?? 0;
  const origins = GATHER.origins;
  const geometry = new THREE.BufferGeometry();

  for (const name of Object.keys(present.attributes)) {
    const size = present.getAttribute(name).itemSize;
    const empty = new Float32Array(0);
    const [front, back] = sides.map((side) =>
      side ? (attributeValues(side.getAttribute(name)) as Float32Array) : empty,
    );
    const array = new Float32Array(vertices * size);
    for (let vertex = 0; vertex < vertices; vertex++) {
      const origin = origins[first + vertex];
      const from = origin < frontCount ? front : back;
      const own = (origin < frontCount ? origin : origin - frontCount) * size;
      const at = vertex * size;
      for (let c = 0; c < size; c++) {
        array[at + c] = from[own + c];
      }
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  }

  // As three's `setIndex` picks: 16 bits unless a corner needs more.
  const indices = vertices > 65535 ? new Uint32Array(corners) : new Uint16Array(corners);
  indices.set(GATHER.corners.subarray(first, first + corners));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  for (const group of groups) {
    geometry.addGroup(group.start, group.count, group.materialIndex);
  }

  return geometry;
}

/**
 * A new geometry for each piece of `wanted`, of the triangles of the split's two pieces whose
 * lump is in it: every attribute, the vertices they use only, their material slots, each slot's
 * triangles together. One pass over the triangles for all of them: a vertex is in one lump only.
 */
export function gather({ sides, labels, pieceOf, wanted }: GatherParams): THREE.BufferGeometry[] {
  const counts = sides.map((side) => side?.getAttribute('position').count ?? 0);
  const total = counts[0] + counts[1];

  // Each piece's place in `wanted`, how many corners it will have, and where they start.
  const placeOf = new Int32Array(Math.max(0, ...pieceOf) + 1).fill(-1);
  wanted.forEach((piece, place) => {
    placeOf[piece] = place;
  });
  const starts = new Int32Array(wanted.length + 1);
  for (const own of labels) {
    for (const lump of own ?? []) {
      if (lump >= 0 && placeOf[pieceOf[lump]] >= 0) {
        starts[placeOf[pieceOf[lump]] + 1] += 3;
      }
    }
  }
  for (let place = 0; place < wanted.length; place++) {
    starts[place + 1] += starts[place];
  }
  GATHER.newOf = withRoom(GATHER.newOf, total);
  GATHER.corners = withRoom(GATHER.corners, starts[wanted.length]);
  GATHER.origins = withRoom(GATHER.origins, starts[wanted.length]);
  const { newOf, corners: out, origins } = GATHER;
  newOf.fill(-1, 0, total);
  /** Each piece's corners so far, and its vertices. */
  const at = starts.slice(0, wanted.length);
  const vertices = new Int32Array(wanted.length);
  const groups = wanted.map((): THREE.GeometryGroup[] => []);

  const slots = [
    ...new Set(
      sides.flatMap((side) => side?.groups.map((group) => group.materialIndex ?? 0) ?? []),
    ),
  ].sort((a, b) => a - b);

  for (const slot of slots) {
    const before = at.slice();
    for (let s = 0; s < sides.length; s++) {
      const side = sides[s];
      const own = labels[s];
      if (!side || !own) {
        continue;
      }
      const corners = cornersOf(side);
      const offset = s === 0 ? 0 : counts[0];
      for (const group of side.groups) {
        if ((group.materialIndex ?? 0) !== slot) {
          continue;
        }
        const end = group.start + group.count;
        for (let corner = group.start; corner + 2 < end; corner += 3) {
          const lump = own[corner / 3];
          const place = lump < 0 ? -1 : placeOf[pieceOf[lump]];
          if (place < 0) {
            continue;
          }
          for (let k = 0; k < 3; k++) {
            const vertex = corners[corner + k] + offset;
            if (newOf[vertex] < 0) {
              newOf[vertex] = vertices[place];
              origins[starts[place] + vertices[place]] = vertex;
              vertices[place] += 1;
            }
            out[at[place]++] = newOf[vertex];
          }
        }
      }
    }
    for (let place = 0; place < wanted.length; place++) {
      if (at[place] > before[place]) {
        groups[place].push({
          start: before[place] - starts[place],
          count: at[place] - before[place],
          materialIndex: slot,
        });
      }
    }
  }

  return wanted.map((_, place) =>
    geometryOf({
      sides,
      first: starts[place],
      corners: starts[place + 1] - starts[place],
      vertices: vertices[place],
      groups: groups[place],
    }),
  );
}
