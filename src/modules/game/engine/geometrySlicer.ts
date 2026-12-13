import * as THREE from 'three';

/**
 * Cuts a mesh's geometry in two along a plane, for real: the triangles the plane crosses are
 * split, each side becomes a geometry of its own, and the hole the cut leaves in each is closed
 * with a new flat face. Nothing here knows about the game: geometry and a plane in, geometry out.
 *
 * - Every vertex attribute is carried over and interpolated along the cut edges (normals are
 *   re-normalised), so shading and UVs stay right up to the cut. Winding is kept, so both pieces
 *   face outward.
 * - Material slots (`groups`) are kept. The new faces go in a slot of their own
 *   (`capMaterialIndex`), with flat normals and UVs laid out across the cut.
 * - The input is not changed, and a piece can be cut again: the faces of earlier cuts are
 *   triangles like any others.
 *
 * Closing the cut needs a closed mesh (every edge shared by two triangles, wound consistently).
 * The outline is what the front piece's surface leaves open on the plane, each segment the way
 * its triangle winds, so a face lying in the plane is no different from any other. A gap in the
 * mesh breaks its outline into pieces: a piece whose ends are near is closed across the gap
 * (`MEND`), and one that cannot be is left open rather than guessed at. Each outline's face is
 * checked against the area it must cover, and filled by a fan when three's triangulation misses
 * some of it (an outline that crosses itself). Triangles of the face with no area are left out.
 *
 * It works on typed arrays that double as they fill: nothing is made a vertex, a triangle or a
 * point of the cut's outline, and the arrays are kept from one cut to the next, so a cut leaves
 * the garbage collector next to nothing. Three's triangulation (earcut) makes the most of it.
 */

export interface SliceOptions {
  /**
   * The material slot for the faces that close the cut. Default: one past the highest slot the
   * geometry uses, so they can be given a material of their own.
   */
  capMaterialIndex?: number;
}

export interface Sliced {
  /** The part on the side the plane's normal points to, or `null` if nothing is there. */
  front: THREE.BufferGeometry | null;
  /** The part on the other side, or `null`. */
  back: THREE.BufferGeometry | null;
  /** How the cut was closed: the outlines it found, and what was done with each. */
  closing: Closing;
  /** The faces that close it, one an outer edge and its holes: what each piece's are made of. */
  faces: SlicedFace[];
}

/**
 * One face closing the cut: the outlines it fills, and its triangles in each piece. The two
 * pieces' triangles of a face come in the same order, the first corner of each the same point of
 * its outline, so a face can be taken out of both and the pieces joined along it again.
 */
export interface SlicedFace {
  /**
   * Its outlines, in the geometry's frame, three numbers a point: its outer edge first, then the
   * edges of its holes. A hole with no outer edge round it is a face on its own.
   */
  rings: Float64Array[];
  /** Its triangles in the front piece's index, and in the back piece's. */
  front: IndexRun;
  back: IndexRun;
}

/** Corners of a geometry's index, one after another: the first one's place, and how many. */
export interface IndexRun {
  start: number;
  count: number;
}

/** What closing a cut took: its outlines, and how each was filled. */
export interface Closing {
  /** Outlines given a face: outer edges and the edges of holes, one each. */
  outlines: number;
  /** Of those, how many were closed across a gap in the mesh: their ends were near, not joined. */
  mended: number;
  /** Of those, how many were filled by a fan, three's triangulation having missed some of it. */
  fanned: number;
  /** Pieces of outline that could not be closed, and were left open. */
  open: number;
}

/** The closing of a plane that cuts nothing. */
const NOTHING_CLOSED: Closing = { outlines: 0, mended: 0, fanned: 0, open: 0 };

type Numbers = ArrayLike<number>;
type Growing = Uint8Array | Int32Array | Uint32Array | Float32Array | Float64Array;

/** Room for this many to start with (vertices, corners, segments, crossings): doubled when full. */
const FIRST_ROOM = 256;

/** `array`, or a copy of it at least twice as long when it has no room for `needed` numbers. */
export function withRoom<T extends Growing>(array: T, needed: number): T {
  if (needed <= array.length) {
    return array;
  }

  const grown = new (array.constructor as new (length: number) => T)(
    Math.max(needed, array.length * 2),
  );
  grown.set(array);

  return grown;
}

/**
 * An attribute's numbers as they are meant, `itemSize` a vertex: its own array, or, for one
 * stored normalised or interleaved, a copy of what `getComponent` reads.
 */
export function attributeValues(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): Numbers {
  if (!('isInterleavedBufferAttribute' in attribute) && !attribute.normalized) {
    return attribute.array;
  }

  const { count, itemSize } = attribute;
  const values = new Float64Array(count * itemSize);
  for (let vertex = 0; vertex < count; vertex++) {
    for (let c = 0; c < itemSize; c++) {
      values[vertex * itemSize + c] = attribute.getComponent(vertex, c);
    }
  }

  return values;
}

/** What both pieces are made from: the source's attributes, and each vertex's side of the plane. */
interface Source {
  names: readonly string[];
  sizes: readonly number[];
  values: readonly Numbers[];
  vertexCount: number;
  /** Each vertex's distance in front of the plane (0 on it). */
  distance: Float64Array;
}

/** Adds a triangle to one piece, in one material slot. */
type TriangleWriter = (a: number, b: number, c: number) => void;

interface Builder {
  /** The vertex of the source geometry, in this piece. */
  keep(vertex: number): number;
  /**
   * The vertex where the edge from `front` (in front of the plane) to `behind` crosses it:
   * `crossing` names that edge, the same for both pieces (`createCrossings`).
   */
  cross(front: number, behind: number, crossing: number): number;
  /**
   * A copy of one of this piece's vertices for the face closing the cut, at `(u, v)` on it; or
   * of a vertex of the source the piece does not keep, given as `unkept(vertex)`.
   */
  cap(vertex: number, u: number, v: number): number;
  /** What adds this piece's triangles in material slot `slot`. */
  slot(slot: number): TriangleWriter;
  /** Corners added in material slot `slot` so far. */
  filled(slot: number): number;
  build(): THREE.BufferGeometry;
}

/**
 * The arrays one piece is collected in, kept from one cut to the next: a cut only grows them, so
 * cutting the same body again makes none. A cut runs to its end before another starts, so one
 * set for the front piece and one for the back are all there need be.
 */
interface BuilderRoom {
  /** Each source vertex's place in the piece, -1 until it is kept. */
  kept: Int32Array;
  /** Each of the piece's vertices' source vertex, or -1 for one the cut made. */
  sourceOf: Int32Array;
  /** The attributes of the vertices the cut made, by their place in the piece: an array each. */
  made: Float32Array[];
  /** Each crossing's vertex in the piece, -1 until it is made. */
  crossed: Int32Array;
  /** Three numbers a vertex of the face closing the cut: its place in the piece, and its `u`, `v`. */
  caps: Float64Array;
  /** The corners of each slot's triangles, in the order the slots were first asked for. */
  corners: Uint32Array[];
}

function createRoom(): BuilderRoom {
  return {
    kept: new Int32Array(0),
    sourceOf: new Int32Array(FIRST_ROOM),
    made: [],
    crossed: new Int32Array(FIRST_ROOM),
    caps: new Float64Array(FIRST_ROOM * 3),
    corners: [],
  };
}

const FRONT_ROOM = createRoom();
const BACK_ROOM = createRoom();

/** Copy `count` vertices' `size` numbers each from `from` into `to`: each from its source, or `made`. */
interface RowsParams {
  to: Float32Array;
  size: number;
  from: Numbers;
  made: Float32Array;
  sourceOf: Int32Array;
  count: number;
}

function copyRows({ to, size, from, made, sourceOf, count }: RowsParams) {
  // Written out for each size an attribute has (2, 3, 4), so each row is a few plain copies.
  for (let vertex = 0; vertex < count; vertex++) {
    const source = sourceOf[vertex];
    const at = vertex * size;
    const values = source >= 0 ? from : made;
    const own = source >= 0 ? source * size : at;

    to[at] = values[own];
    if (size > 1) {
      to[at + 1] = values[own + 1];
    }
    if (size > 2) {
      to[at + 2] = values[own + 2];
    }
    if (size > 3) {
      to[at + 3] = values[own + 3];
    }
    for (let c = 4; c < size; c++) {
      to[at + c] = values[own + c];
    }
  }
}

/**
 * A source vertex a piece does not keep, as `Builder.cap` takes it: a number below -1, and back.
 * Its own inverse.
 */
const unkept = (vertex: number): number => -2 - vertex;

/**
 * Collects one piece: its vertices (every attribute of the source) and its triangles by slot, in
 * `room`. A source vertex, or a crossing, is found again through an `Int32Array`; a source
 * vertex's attributes are copied once, as the piece is built. The faces closing the cut face
 * along `facing`.
 */
function createBuilder(
  { names, sizes, values, vertexCount, distance }: Source,
  facing: THREE.Vector3,
  room: BuilderRoom,
): Builder {
  const normalAt = names.indexOf('normal');
  const uvAt = names.indexOf('uv');
  const renormalised = normalAt >= 0 && sizes[normalAt] === 3;

  if (room.kept.length < vertexCount) {
    room.kept = new Int32Array(vertexCount);
  }
  room.kept.fill(-1, 0, vertexCount);
  room.crossed.fill(-1);
  const { kept } = room;
  let capacity = room.sourceOf.length;
  let { sourceOf, crossed, caps } = room;
  const made = names.map((_, k) => {
    room.made[k] = withRoom(room.made[k] ?? new Float32Array(0), capacity * sizes[k]);
    return room.made[k];
  });
  /** Each slot's place in `room.corners`, and how many corners it has so far. */
  const slots = new Map<number, number>();
  const lengths: number[] = [];
  let count = 0;
  let capCount = 0;

  /** A new vertex's place, with room made for it. */
  function claim(): number {
    if (count === capacity) {
      capacity *= 2;
      room.sourceOf = sourceOf = withRoom(sourceOf, capacity);
      for (let k = 0; k < made.length; k++) {
        room.made[k] = made[k] = withRoom(made[k], capacity * sizes[k]);
      }
    }

    return count++;
  }

  return {
    keep(vertex) {
      let found = kept[vertex];

      if (found < 0) {
        found = claim();
        kept[vertex] = found;
        sourceOf[found] = vertex;
      }

      return found;
    },

    cross(front, behind, crossing) {
      if (crossing >= crossed.length) {
        const known = crossed.length;
        room.crossed = crossed = withRoom(crossed, crossing + 1);
        crossed.fill(-1, known);
      }

      let found = crossed[crossing];

      if (found < 0) {
        found = claim();
        crossed[crossing] = found;
        sourceOf[found] = -1;
        // Always worked out from the front vertex to the back one, whichever triangle asks: two
        // triangles sharing the edge then get the very same point, to the last bit.
        const t = distance[front] / (distance[front] - distance[behind]);

        for (let k = 0; k < names.length; k++) {
          const size = sizes[k];
          const from = values[k];
          const to = made[k];

          if (k === normalAt && renormalised) {
            const ax = from[front * 3];
            const ay = from[front * 3 + 1];
            const az = from[front * 3 + 2];
            let x = ax + (from[behind * 3] - ax) * t;
            let y = ay + (from[behind * 3 + 1] - ay) * t;
            let z = az + (from[behind * 3 + 2] - az) * t;
            const length = Math.hypot(x, y, z);

            if (length > 0) {
              x /= length;
              y /= length;
              z /= length;
            }
            to[found * 3] = x;
            to[found * 3 + 1] = y;
            to[found * 3 + 2] = z;
            continue;
          }

          for (let c = 0; c < size; c++) {
            const a = from[front * size + c];
            to[found * size + c] = a + (from[behind * size + c] - a) * t;
          }
        }
      }

      return found;
    },

    cap(vertex, u, v) {
      const copy = claim();
      const source = vertex >= 0 ? sourceOf[vertex] : unkept(vertex);
      sourceOf[copy] = source;

      // A vertex the cut made is copied now; a source vertex is copied with the rest.
      if (source < 0) {
        for (let k = 0; k < names.length; k++) {
          const size = sizes[k];
          const own = made[k];
          for (let c = 0; c < size; c++) {
            own[copy * size + c] = own[vertex * size + c];
          }
        }
      }

      room.caps = caps = withRoom(caps, (capCount + 1) * 3);
      caps[capCount * 3] = copy;
      caps[capCount * 3 + 1] = u;
      caps[capCount * 3 + 2] = v;
      capCount += 1;

      return copy;
    },

    slot(slot) {
      let place = slots.get(slot);

      if (place === undefined) {
        place = lengths.length;
        slots.set(slot, place);
        lengths.push(0);
        room.corners[place] ??= new Uint32Array(FIRST_ROOM * 3);
      }

      const own = place;
      return (a, b, c) => {
        const at = lengths[own];
        let corners = room.corners[own];
        if (at + 3 > corners.length) {
          room.corners[own] = corners = withRoom(corners, at + 3);
        }
        corners[at] = a;
        corners[at + 1] = b;
        corners[at + 2] = c;
        lengths[own] = at + 3;
      };
    },

    filled(slot) {
      const place = slots.get(slot);

      return place === undefined ? 0 : lengths[place];
    },

    build() {
      const geometry = new THREE.BufferGeometry();

      for (let k = 0; k < names.length; k++) {
        const size = sizes[k];
        const array = new Float32Array(count * size);
        copyRows({ to: array, size, from: values[k], made: made[k], sourceOf, count });

        // The face closing the cut: flat, facing out of the piece, and laid out across the cut.
        for (let cap = 0; cap < capCount; cap++) {
          const copy = caps[cap * 3];
          if (k === normalAt) {
            array[copy * 3] = facing.x;
            array[copy * 3 + 1] = facing.y;
            array[copy * 3 + 2] = facing.z;
          } else if (k === uvAt) {
            array[copy * 2] = caps[cap * 3 + 1];
            array[copy * 2 + 1] = caps[cap * 3 + 2];
          }
        }

        geometry.setAttribute(names[k], new THREE.BufferAttribute(array, size));
      }

      const filled = [...slots.entries()]
        .filter(([, place]) => lengths[place] > 0)
        .sort(([a], [b]) => a - b);
      const total = filled.reduce((sum, [, place]) => sum + lengths[place], 0);
      // As three's `setIndex` picks: 16 bits unless a corner needs more.
      let largest = 0;
      if (count > 65535) {
        for (const [, place] of filled) {
          const corners = room.corners[place];
          for (let i = 0; i < lengths[place]; i++) {
            largest = Math.max(largest, corners[i]);
          }
        }
      }
      const indices = largest >= 65535 ? new Uint32Array(total) : new Uint16Array(total);

      let at = 0;
      for (const [slot, place] of filled) {
        geometry.addGroup(at, lengths[place], slot);
        indices.set(room.corners[place].subarray(0, lengths[place]), at);
        at += lengths[place];
      }
      geometry.setIndex(new THREE.BufferAttribute(indices, 1));

      return geometry;
    },
  };
}

/** Names each edge the plane crosses, the same for both pieces. */
interface Crossings {
  /** The edge from `ahead` (in front of the plane) to `rear`: a number of its own. */
  idOf(ahead: number, rear: number): number;
}

/** The arrays `createCrossings` keeps from one cut to the next. */
const CROSSING_ROOM = {
  first: new Int32Array(0),
  rears: new Int32Array(FIRST_ROOM),
  next: new Int32Array(FIRST_ROOM),
};

/** Each vertex's crossing edges in a list of their own, on typed arrays kept between cuts. */
function createCrossings(vertexCount: number): Crossings {
  const room = CROSSING_ROOM;
  room.first = withRoom(room.first, vertexCount);
  room.first.fill(-1, 0, vertexCount);
  const { first } = room;
  let { rears, next } = room;
  let count = 0;

  return {
    idOf(ahead, rear) {
      for (let id = first[ahead]; id >= 0; id = next[id]) {
        if (rears[id] === rear) {
          return id;
        }
      }

      room.rears = rears = withRoom(rears, count + 1);
      room.next = next = withRoom(next, count + 1);
      rears[count] = rear;
      next[count] = first[ahead];
      first[ahead] = count;

      return count++;
    },
  };
}

/** Where the plane crosses the solid: segments of a cut's outline, each running the outline's way. */
interface Segments {
  /** Six numbers a segment: where it starts and where it ends. */
  positions: Float64Array;
  /**
   * Four a segment: its start's vertex in the front piece, then in the back one (or
   * `unkept(vertex)`, a source vertex the back piece does not keep), then its end's.
   */
  vertices: Int32Array;
  count: number;
}

/** This triangle's ends of the outline, as `createSegmentList` reads them: two at most. */
interface TriangleEnds {
  /** Three numbers an end: where it is. */
  positions: Float64Array;
  /** Two an end: its vertex in the front piece, then in the back one. */
  vertices: Int32Array;
}

/** Where the outline's segments go, every place the plane crosses a triangle, in order. */
interface SegmentList extends Segments {
  /** Add the segment between this triangle's two ends, from end `first` (0 or 1) to the other. */
  add(first: number): void;
}

function createSegmentList({ positions: ends, vertices: endVertices }: TriangleEnds): SegmentList {
  /** Copy end `end` of the triangle's into place `place` (0: start, 1: end) of segment `at`. */
  const put = (list: SegmentList, end: number, place: number) => {
    const at = list.count * 6 + place * 3;
    list.positions[at] = ends[end * 3];
    list.positions[at + 1] = ends[end * 3 + 1];
    list.positions[at + 2] = ends[end * 3 + 2];
    list.vertices[list.count * 4 + place * 2] = endVertices[end * 2];
    list.vertices[list.count * 4 + place * 2 + 1] = endVertices[end * 2 + 1];
  };

  const list: SegmentList = {
    positions: new Float64Array(FIRST_ROOM * 6),
    vertices: new Int32Array(FIRST_ROOM * 4),
    count: 0,
    add(first) {
      list.positions = withRoom(list.positions, (list.count + 1) * 6);
      list.vertices = withRoom(list.vertices, (list.count + 1) * 4);

      put(list, first, 0);
      put(list, 1 - first, 1);
      list.count += 1;
    },
  };

  return list;
}

/** The cut's outline, welded: each point in the plane's own two axes, and its vertex in each piece. */
interface OutlinePoints {
  x: Float64Array;
  y: Float64Array;
  front: Int32Array;
  back: Int32Array;
  count: number;
}

interface Outline {
  /** Its points, in order: places in `OutlinePoints`. */
  points: Int32Array;
  /** Positive: an outer edge of the solid (counter-clockwise). Negative: the edge of a hole. */
  area: number;
  /** Closed across a gap in the mesh: pieces of outline whose ends were near, joined. */
  mended: boolean;
}

/** Twice the signed area of a polygon, halved: positive when it runs counter-clockwise. */
function signedArea(polygon: Int32Array, { x, y }: OutlinePoints): number {
  let twice = 0;

  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    twice += x[a] * y[b] - x[b] * y[a];
  }

  return twice / 2;
}

function inside(point: number, polygon: Int32Array, { x, y }: OutlinePoints): boolean {
  let within = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];

    if (y[a] > y[point] !== y[b] > y[point]) {
      const across = x[a] + ((y[point] - y[a]) / (y[b] - y[a])) * (x[b] - x[a]);
      within = across > x[point] ? !within : within;
    }
  }

  return within;
}

/** A spot in a hash table of `mask + 1` places for two whole numbers. */
function hashOf(a: number, b: number, mask: number): number {
  return (Math.imul(a | 0, 73_856_093) ^ Math.imul(b | 0, 19_349_663)) & mask;
}

interface OutlinesOfParams {
  u: THREE.Vector3;
  v: THREE.Vector3;
  tolerance: number;
}

/** The cut's outlines, the points they run through, and how many pieces of outline are open. */
interface CutOutlines {
  points: OutlinePoints;
  outlines: Outline[];
  open: number;
}

/**
 * Join the segments of a cut into its outlines. Every segment runs the same way round the solid
 * it came from, so following each to the one that starts where it ends walks an outline:
 * counter-clockwise round the outside of the solid, clockwise round a hole through it.
 *
 * A segment given both ways is an edge two of the front piece's triangles share, inside its
 * surface (two faces lying in the plane, or one and a triangle beside it): the two cancel. A walk
 * that comes back to a point it passed cuts that loop off and goes on, so loops that touch are
 * found each on its own and none is lost. One that runs out is a piece of outline with a gap
 * after it: those are joined up after (`mendChains`).
 */
function outlinesOf(
  { positions, vertices, count }: Segments,
  { u, v, tolerance }: OutlinesOfParams,
): CutOutlines {
  // Ends that are the same place, give or take rounding, become the same point. Each point is
  // filed in a grid cell `tolerance` wide, and a new end looks in the nine cells round its own.
  const most = count * 2;
  const points: OutlinePoints = {
    x: new Float64Array(most),
    y: new Float64Array(most),
    front: new Int32Array(most),
    back: new Int32Array(most),
    count: 0,
  };
  const room = 2 ** Math.ceil(Math.log2(most * 2 + 2));
  const mask = room - 1;
  /** The table of cells: each spot holds a cell, -1 when empty. */
  const table = new Int32Array(room).fill(-1);
  const cellX = new Float64Array(most);
  const cellY = new Float64Array(most);
  /** Each cell's first and last point, and each point's next in its cell: in the order filed. */
  const cellFirst = new Int32Array(most);
  const cellLast = new Int32Array(most);
  const nextInCell = new Int32Array(most).fill(-1);
  let cells = 0;

  /** The spot of cell (`cx`, `cy`): where it is, or the empty spot it would go in. */
  const spotOf = (cx: number, cy: number): number => {
    let spot = hashOf(cx, cy, mask);
    while (table[spot] >= 0 && (cellX[table[spot]] !== cx || cellY[table[spot]] !== cy)) {
      spot = (spot + 1) & mask;
    }

    return spot;
  };

  /** The point at end `end` (0 or 1) of segment `segment`. */
  const weld = (segment: number, end: number): number => {
    const at = segment * 6 + end * 3;
    const px = positions[at];
    const py = positions[at + 1];
    const pz = positions[at + 2];
    const x = px * u.x + py * u.y + pz * u.z;
    const y = px * v.x + py * v.y + pz * v.z;
    const cx = Math.round(x / tolerance);
    const cy = Math.round(y / tolerance);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const cell = table[spotOf(cx + dx, cy + dy)];

        for (let candidate = cell >= 0 ? cellFirst[cell] : -1; candidate >= 0;) {
          if (Math.hypot(points.x[candidate] - x, points.y[candidate] - y) <= tolerance) {
            return candidate;
          }
          candidate = nextInCell[candidate];
        }
      }
    }

    const point = points.count++;
    points.x[point] = x;
    points.y[point] = y;
    points.front[point] = vertices[segment * 4 + end * 2];
    points.back[point] = vertices[segment * 4 + end * 2 + 1];

    const spot = spotOf(cx, cy);
    if (table[spot] < 0) {
      table[spot] = cells;
      cellX[cells] = cx;
      cellY[cells] = cy;
      cellFirst[cells] = point;
      cellLast[cells] = point;
      cells += 1;
    } else {
      nextInCell[cellLast[table[spot]]] = point;
      cellLast[table[spot]] = point;
    }

    return point;
  };

  // Each point's segments out of it, as a stack (the last one in is taken first), how many go
  // out of it and come into it still to walk, and the points in the order they first had one.
  const firstOut = new Int32Array(most).fill(-1);
  const target = new Int32Array(count);
  const nextOut = new Int32Array(count);
  const outLeft = new Int32Array(most);
  const inLeft = new Int32Array(most);
  const starts = new Int32Array(most);
  let edges = 0;
  let startCount = 0;

  /** Take the segment `from` → `to` away, if there is one. */
  const cancel = (from: number, to: number): boolean => {
    for (let edge = firstOut[from], before = -1; edge >= 0; before = edge, edge = nextOut[edge]) {
      if (target[edge] === to) {
        if (before < 0) {
          firstOut[from] = nextOut[edge];
        } else {
          nextOut[before] = nextOut[edge];
        }
        outLeft[from] -= 1;
        inLeft[to] -= 1;

        return true;
      }
    }

    return false;
  };

  for (let segment = 0; segment < count; segment++) {
    const from = weld(segment, 0);
    const to = weld(segment, 1);
    let known = from === to || cancel(to, from);

    for (let edge = firstOut[from]; edge >= 0 && !known; edge = nextOut[edge]) {
      known = target[edge] === to;
    }

    if (!known) {
      if (outLeft[from] === 0) {
        starts[startCount++] = from;
      }
      target[edges] = to;
      nextOut[edges] = firstOut[from];
      firstOut[from] = edges;
      outLeft[from] += 1;
      inLeft[to] += 1;
      edges += 1;
    }
  }

  const outlines: Outline[] = [];
  const chains: Int32Array[] = [];
  /** The points of the walk so far, and each point's place in it (-1 off it). */
  const path = new Int32Array(points.count + 1);
  const onPath = new Int32Array(points.count).fill(-1);

  /** Walk from `start` until it runs out: each loop it closes is an outline, the rest a chain. */
  const walkFrom = (start: number) => {
    let depth = 1;
    path[0] = start;
    onPath[start] = 0;

    for (let edge = firstOut[start]; edge >= 0; edge = firstOut[path[depth - 1]]) {
      const at = path[depth - 1];
      const next = target[edge];
      firstOut[at] = nextOut[edge];
      outLeft[at] -= 1;
      inLeft[next] -= 1;

      if (onPath[next] < 0) {
        onPath[next] = depth;
        path[depth++] = next;
        continue;
      }

      // Back at a point it passed: from there to here is a loop.
      const from = onPath[next];
      const loop = path.slice(from, depth);
      const area = signedArea(loop, points);
      if (loop.length >= 3 && Math.abs(area) > tolerance * tolerance) {
        outlines.push({ points: loop, area, mended: false });
      }
      for (let k = from + 1; k < depth; k++) {
        onPath[path[k]] = -1;
      }
      depth = from + 1;
    }

    if (depth > 1) {
      chains.push(path.slice(0, depth));
    }
    for (let k = 0; k < depth; k++) {
      onPath[path[k]] = -1;
    }
  };

  // Pieces of outline first, from where each starts (more segments out of it than in), so that
  // each is walked from its start; then the loops, with every point as many in as out.
  for (let s = 0; s < startCount; s++) {
    while (outLeft[starts[s]] > inLeft[starts[s]]) {
      walkFrom(starts[s]);
    }
  }
  for (let s = 0; s < startCount; s++) {
    while (firstOut[starts[s]] >= 0) {
      walkFrom(starts[s]);
    }
  }

  const open = mendChains(chains, { points, outlines, tolerance });

  return { points, outlines, open };
}

/**
 * At most this share of the way round an outline closed across gaps may be gap: a mesh with a
 * hole is closed across it when the hole is small beside the cut, not a bowl across its rim.
 */
const MEND = 1 / 8;
/** More pieces of outline than this, in one cut, are left open rather than joined. */
const MOST_CHAINS = 128;

interface MendChainsParams {
  points: OutlinePoints;
  /** Where an outline closed across gaps goes. */
  outlines: Outline[];
  tolerance: number;
}

/**
 * Join pieces of outline across the gaps between them: each one's end to the nearest start of
 * one (its own included), the nearest pairs first. A ring of them closed so, its gaps short
 * beside its way round (`MEND`), is an outline; the rest are left open. How many were left open.
 */
function mendChains(chains: Int32Array[], { points, outlines, tolerance }: MendChainsParams) {
  const count = chains.length;
  if (count === 0 || count > MOST_CHAINS) {
    return count;
  }

  const { x, y } = points;
  /** From the end of each piece to the start of each: `from * count + to`. */
  const gaps = new Float64Array(count * count);
  for (let from = 0; from < count; from++) {
    const end = chains[from][chains[from].length - 1];
    for (let to = 0; to < count; to++) {
      const start = chains[to][0];
      gaps[from * count + to] = Math.hypot(x[start] - x[end], y[start] - y[end]);
    }
  }
  const pairs = Array.from({ length: count * count }, (_, pair) => pair).sort(
    (a, b) => gaps[a] - gaps[b] || a - b,
  );
  const nextOf = new Int32Array(count).fill(-1);
  const taken = new Uint8Array(count);

  for (const pair of pairs) {
    const from = Math.floor(pair / count);
    const to = pair % count;
    if (nextOf[from] < 0 && !taken[to]) {
      nextOf[from] = to;
      taken[to] = 1;
    }
  }

  const done = new Uint8Array(count);
  let open = 0;

  for (let first = 0; first < count; first++) {
    if (done[first]) {
      continue;
    }

    const ring: number[] = [];
    let across = 0;
    let round = 0;
    for (let at = first; !done[at]; at = nextOf[at]) {
      done[at] = 1;
      const chain = chains[at];
      for (let k = 0; k < chain.length; k++) {
        ring.push(chain[k]);
        if (k > 0) {
          round += Math.hypot(x[chain[k]] - x[chain[k - 1]], y[chain[k]] - y[chain[k - 1]]);
        }
      }
      const gap = gaps[at * count + nextOf[at]];
      across += gap;
      round += gap;
    }

    const outline = Int32Array.from(ring);
    const area = signedArea(outline, points);
    if (across <= round * MEND && outline.length >= 3 && Math.abs(area) > tolerance * tolerance) {
      outlines.push({ points: outline, area, mended: true });
    } else {
      open += 1;
    }
  }

  return open;
}

/** The points handed to `ShapeUtils.triangulateShape`, kept from one cut to the next. */
const PLACES = { vectors: [] as THREE.Vector2[], used: 0 };

/** An outline's points as three's triangulation takes them, in vectors kept between cuts. */
function placesOf(outline: Int32Array, { x, y }: OutlinePoints): THREE.Vector2[] {
  const places: THREE.Vector2[] = [];

  for (let k = 0; k < outline.length; k++) {
    PLACES.vectors[PLACES.used] ??= new THREE.Vector2();
    places.push(PLACES.vectors[PLACES.used].set(x[outline[k]], y[outline[k]]));
    PLACES.used += 1;
  }

  return places;
}

interface CloseCutParams {
  segments: Segments;
  plane: THREE.Plane;
  tolerance: number;
  front: Builder;
  back: Builder;
  slot: number;
}

/**
 * How far the area of three's triangles may be from the outline's, as a share of it, before they
 * are taken to have missed some of it (earcut's `deviation`), besides what slivers along the
 * outline may cover: rounding is a millionth of that.
 */
const ROUGH = 1e-6;

/** Turns of slivers (`unsliver`) a triangle of the face, at most. */
const MOST_TURNS = 8;

/** Twice the signed area of the triangle between three places of a face's `ring`. */
type Turn = (a: number, b: number, c: number) => number;

/** A cut face being filled: one outline and its holes, end to end. */
interface Filling {
  /** The outlines' points, places in `OutlinePoints`. */
  ring: Int32Array;
  points: OutlinePoints;
  tolerance: number;
  turn: Turn;
}

/** How a triangle of a face turns: its signed area, twice, from where its corners are. */
function turnOf(ring: Int32Array, { x, y }: OutlinePoints): Turn {
  return (a, b, c) => {
    const pa = ring[a];
    const pb = ring[b];
    const pc = ring[c];

    return (x[pb] - x[pa]) * (y[pc] - y[pa]) - (x[pc] - x[pa]) * (y[pb] - y[pa]);
  };
}

/** Twice the signed area of each triangle of `triangles` (three places in `ring` a triangle). */
function turnsOf(triangles: Int32Array, { ring, points: { x, y } }: Filling): Float64Array {
  const turns = new Float64Array(triangles.length / 3);

  for (let t = 0; t < turns.length; t++) {
    const pa = ring[triangles[t * 3]];
    const pb = ring[triangles[t * 3 + 1]];
    const pc = ring[triangles[t * 3 + 2]];
    turns[t] = (x[pb] - x[pa]) * (y[pc] - y[pa]) - (x[pc] - x[pa]) * (y[pb] - y[pa]);
  }

  return turns;
}

/**
 * Which edge of triangle `t` of `triangles` (0: its first corner to its second) is the long side
 * of a sliver, thinner than `tolerance` across it; or -1 when it is not one.
 */
function sliverEdge(triangles: Int32Array, t: number, face: Filling): number {
  const { ring, points, tolerance } = face;
  const { x, y } = points;
  let longest = -1;
  /** The longest side, squared. */
  let length = 0;

  for (let k = 0; k < 3; k++) {
    const from = ring[triangles[t * 3 + k]];
    const to = ring[triangles[t * 3 + ((k + 1) % 3)]];
    const own = (x[to] - x[from]) ** 2 + (y[to] - y[from]) ** 2;
    if (own > length) {
      length = own;
      longest = k;
    }
  }

  // Twice the area over the longest side is how thick it is across it: squared, both sides.
  const pa = ring[triangles[t * 3]];
  const pb = ring[triangles[t * 3 + 1]];
  const pc = ring[triangles[t * 3 + 2]];
  const turn = (x[pb] - x[pa]) * (y[pc] - y[pa]) - (x[pc] - x[pa]) * (y[pb] - y[pa]);

  return turn * turn < tolerance * tolerance * length ? longest : -1;
}

/**
 * The edges of a face's triangles, from `a` to `b`: open addressing on typed arrays kept from one
 * cut to the next (`EDGE_ROOM`), for `unsliver`. Each says where it is: its triangle's place
 * times 3, and which of its edges.
 */
interface EdgeTable {
  /** Where edge `a` → `b` is, or -1. */
  get(a: number, b: number): number;
  set(a: number, b: number, at: number): void;
  delete(a: number, b: number): void;
}

/** A spot of `EDGE_ROOM` left empty; one emptied, to look past and to fill again. */
const EMPTY = -1;
const EMPTIED = -2;

const EDGE_ROOM = {
  from: new Int32Array(0),
  to: new Int32Array(0),
  at: new Int32Array(0),
};

/** A table for the edges of `count` triangles, emptied. */
function createEdgeTable(count: number): EdgeTable {
  // Three edges a triangle, at most a quarter full.
  const room = 2 ** Math.ceil(Math.log2(count * 12 + 2));
  const mask = room - 1;
  EDGE_ROOM.from = withRoom(EDGE_ROOM.from, room);
  EDGE_ROOM.to = withRoom(EDGE_ROOM.to, room);
  EDGE_ROOM.at = withRoom(EDGE_ROOM.at, room);
  const { from, to, at } = EDGE_ROOM;
  from.fill(EMPTY, 0, room);

  /** The spot of edge `a` → `b`, or -1. */
  const find = (a: number, b: number): number => {
    for (let spot = hashOf(a, b, mask); from[spot] !== EMPTY; spot = (spot + 1) & mask) {
      if (from[spot] === a && to[spot] === b) {
        return spot;
      }
    }

    return -1;
  };

  return {
    get(a, b) {
      const spot = find(a, b);

      return spot < 0 ? -1 : at[spot];
    },
    set(a, b, place) {
      let spot = find(a, b);
      // A new edge takes the first spot on its way that holds none: empty, or emptied.
      if (spot < 0) {
        spot = hashOf(a, b, mask);
        while (from[spot] >= 0) {
          spot = (spot + 1) & mask;
        }
      }
      from[spot] = a;
      to[spot] = b;
      at[spot] = place;
    },
    delete(a, b) {
      const spot = find(a, b);
      if (spot >= 0) {
        from[spot] = EMPTIED;
      }
    },
  };
}

/**
 * Turn three's triangles so that none is a sliver (thinner than `tolerance`), keeping every point
 * of the outline in them, so the face meets the surface edge for edge (F5). Earcut lays slivers
 * along straight runs of an outline: three points of it nearly in a line. A sliver shares its long
 * side with the triangle beyond it, and the two become two across their other diagonal, when both
 * come out turning the way the rest do. One that cannot be turned stays a sliver.
 *
 * `triangles` are the corners, places in `ring`, three a triangle, all wound the same way: they are
 * changed in place.
 */
function unsliver(triangles: Int32Array, face: Filling) {
  const count = triangles.length / 3;
  const turns = turnsOf(triangles, face);
  let total = 0;
  for (let t = 0; t < count; t++) {
    total += turns[t];
  }
  /** The way the triangles turn: the outline's, as three's triangulation winds it. */
  const way = Math.sign(total);
  /** Slivers waiting to be turned, and which are. */
  const queue: number[] = [];
  const waiting = new Uint8Array(count);
  const wait = (t: number) => {
    if (!waiting[t] && sliverEdge(triangles, t, face) >= 0) {
      waiting[t] = 1;
      queue.push(t);
    }
  };
  for (let t = 0; t < count; t++) {
    wait(t);
  }
  if (queue.length === 0 || way === 0) {
    return;
  }

  /** How far a triangle is from a sliver: its area over its longest side squared. */
  const shapeOf = (a: number, b: number, c: number): number => {
    const { x, y } = face.points;
    const pa = face.ring[a];
    const pb = face.ring[b];
    const pc = face.ring[c];
    const longest = Math.max(
      (x[pb] - x[pa]) ** 2 + (y[pb] - y[pa]) ** 2,
      (x[pc] - x[pb]) ** 2 + (y[pc] - y[pb]) ** 2,
      (x[pa] - x[pc]) ** 2 + (y[pa] - y[pc]) ** 2,
    );

    return longest > 0 ? (way * face.turn(a, b, c)) / longest : 0;
  };

  const edges = createEdgeTable(count);
  const file = (t: number) => {
    for (let k = 0; k < 3; k++) {
      edges.set(triangles[t * 3 + k], triangles[t * 3 + ((k + 1) % 3)], t * 3 + k);
    }
  };
  for (let t = 0; t < count; t++) {
    file(t);
  }

  /**
   * Turn sliver `t` with the triangle beyond its long side, if both come out right: that
   * triangle's place, or -1.
   */
  const turn = (t: number): number => {
    const k = sliverEdge(triangles, t, face);
    if (k < 0) {
      return -1;
    }

    const i = triangles[t * 3 + k];
    const j = triangles[t * 3 + ((k + 1) % 3)];
    const m = triangles[t * 3 + ((k + 2) % 3)];
    const across = edges.get(j, i);
    if (across < 0) {
      return -1;
    }
    const beyond = Math.floor(across / 3);
    const d = triangles[beyond * 3 + ((across + 2) % 3)];
    // Only when both come out turning the right way, the thinner less thin than before: a turn
    // that made a sliver would turn back.
    const before = Math.min(shapeOf(i, j, m), shapeOf(j, i, d));
    if (
      way * face.turn(i, d, m) <= 0 ||
      way * face.turn(d, j, m) <= 0 ||
      Math.min(shapeOf(i, d, m), shapeOf(d, j, m)) <= before
    ) {
      return -1;
    }

    // (i, j, m) and (j, i, d) become (i, d, m) and (d, j, m).
    edges.delete(i, j);
    edges.delete(j, i);
    triangles[t * 3] = i;
    triangles[t * 3 + 1] = d;
    triangles[t * 3 + 2] = m;
    triangles[beyond * 3] = d;
    triangles[beyond * 3 + 1] = j;
    triangles[beyond * 3 + 2] = m;
    file(t);
    file(beyond);

    return beyond;
  };

  // A sliver beside another along a straight run turns once that one has: one that cannot turn
  // waits until a triangle beside it changes. Every turn leaves the pair less thin, so it ends;
  // a few turns a triangle at most, all the same.
  for (let left = count * MOST_TURNS; queue.length > 0 && left > 0; left--) {
    const t = queue.pop() as number;
    waiting[t] = 0;
    const beyond = turn(t);
    if (beyond < 0) {
      continue;
    }

    for (let side = 0; side < 2; side++) {
      const changed = side === 0 ? t : beyond;
      wait(changed);
      for (let k = 0; k < 3; k++) {
        const across = edges.get(
          triangles[changed * 3 + ((k + 1) % 3)],
          triangles[changed * 3 + k],
        );
        if (across >= 0) {
          wait(Math.floor(across / 3));
        }
      }
    }
  }
}

/** Points of an outline tried as the apex of its fan (`apexOf`), at most. */
const APEXES_TRIED = 16;

interface ApexOfParams {
  /** The outline's first place in the face's `ring`, and how many points it has. */
  first: number;
  length: number;
  face: Filling;
  /** Twice the area of a triangle with none. */
  noArea: number;
}

/**
 * Where to fan an outline from: a point every triangle of whose fan has some area, or the one of
 * those tried with fewest that do not. A point on a straight run of the outline, with the next two
 * in line with it, would leave one out, and with it a point of the outline.
 */
function apexOf({ first, length, face, noArea }: ApexOfParams): number {
  let best = first;
  let fewest = Infinity;

  for (let apex = first; apex < first + Math.min(length, APEXES_TRIED) && fewest > 0; apex++) {
    let flat = 0;
    for (let k = 1; k + 1 < length; k++) {
      const b = first + ((apex - first + k) % length);
      const c = first + ((apex - first + k + 1) % length);
      flat += Math.abs(face.turn(apex, b, c)) <= noArea ? 1 : 0;
    }
    if (flat < fewest) {
      fewest = flat;
      best = apex;
    }
  }

  return best;
}

/**
 * Close the cut in both pieces: fill every outline, leaving the holes through the solid open.
 *
 * Each outer edge is filled with its holes by three's triangulation (earcut), its slivers turned
 * away (`unsliver`). Their triangles must cover just the area the outlines hold: when they do not
 * (an outline that crosses itself), each outline is filled by a fan instead, from a corner
 * (`apexOf`), each triangle as it turns, so that together they hold exactly what the outline does
 * and the piece is closed. A hole with no outer edge round it (a part of the mesh turned inside
 * out) is filled the same way, facing as it runs. A triangle with no area is left out.
 */
/** How a cut was closed, and its faces, their triangles counted from the start of their slot. */
interface CutClosed {
  closing: Closing;
  faces: SlicedFace[];
}

function closeCut({ segments, plane, tolerance, front, back, slot }: CloseCutParams): CutClosed {
  // Two axes across the plane, with u × v = the plane's normal.
  const { normal } = plane;
  const u = new THREE.Vector3(Math.abs(normal.x) < 0.9 ? 1 : 0, Math.abs(normal.x) < 0.9 ? 0 : 1, 0)
    .cross(normal)
    .normalize();
  const v = new THREE.Vector3().crossVectors(normal, u);

  const { points, outlines, open } = outlinesOf(segments, { u, v, tolerance });
  const { x, y } = points;
  const outers = outlines.filter((outline) => outline.area > 0);
  const holes = outlines.filter((outline) => outline.area < 0);
  const backFace = back.slot(slot);
  const frontFace = front.slot(slot);
  const closing: Closing = { outlines: 0, mended: 0, fanned: 0, open };
  const faces: SlicedFace[] = [];
  /** A point of an outline back in the geometry's frame: on the plane, `x` along `u`, `y` along `v`. */
  const ringOf = (run: Int32Array): Float64Array => {
    const ring = new Float64Array(run.length * 3);
    const off = -plane.constant;
    for (let k = 0; k < run.length; k++) {
      const px = x[run[k]];
      const py = y[run[k]];
      ring[k * 3] = u.x * px + v.x * py + normal.x * off;
      ring[k * 3 + 1] = u.y * px + v.y * py + normal.y * off;
      ring[k * 3 + 2] = u.z * px + v.z * py + normal.z * off;
    }

    return ring;
  };

  // A hole belongs to the smallest outline round it.
  const ownerOf = holes.map((hole) => {
    const around = outers
      .filter((candidate) => inside(hole.points[0], candidate.points, points))
      .sort((a, b) => a.area - b.area);

    return around[0] ?? null;
  });
  const groups = [
    ...outers.map((outer) => [outer, ...holes.filter((_, k) => ownerOf[k] === outer)]),
    ...holes.filter((_, k) => ownerOf[k] === null).map((hole) => [hole]),
  ];

  for (const contours of groups) {
    const frontStart = front.filled(slot);
    const backStart = back.filled(slot);
    const ring = new Int32Array(contours.reduce((sum, { points: run }) => sum + run.length, 0));
    let filled = 0;
    let round = 0;
    for (const { points: run } of contours) {
      ring.set(run, filled);
      filled += run.length;
      for (let k = 0; k < run.length; k++) {
        const from = run[k];
        const to = run[(k + 1) % run.length];
        round += Math.hypot(x[to] - x[from], y[to] - y[from]);
      }
    }
    const face: Filling = { ring, points, tolerance, turn: turnOf(ring, points) };
    /** Twice the area of a triangle with none. */
    const noArea = 2 * tolerance * tolerance;

    PLACES.used = 0;
    const earcut = THREE.ShapeUtils.triangulateShape(
      placesOf(contours[0].points, points),
      contours.slice(1).map((hole) => placesOf(hole.points, points)),
    );
    const triangles = new Int32Array(earcut.length * 3);
    earcut.forEach((corners, t) => triangles.set(corners, t * 3));
    unsliver(triangles, face);

    /** The corners of each piece's new face: each point of the outline copied once. */
    const backCopies = new Int32Array(ring.length).fill(-1);
    const frontCopies = new Int32Array(ring.length).fill(-1);
    const backCorner = (at: number): number => {
      if (backCopies[at] < 0) {
        const point = ring[at];
        backCopies[at] = back.cap(points.back[point], x[point], y[point]);
      }

      return backCopies[at];
    };
    const frontCorner = (at: number): number => {
      if (frontCopies[at] < 0) {
        const point = ring[at];
        frontCopies[at] = front.cap(points.front[point], x[point], y[point]);
      }

      return frontCopies[at];
    };
    /**
     * Lay triangle `t` of `laid` in both faces, as it is wound (`forward`) or the other way: the
     * back piece's new face faces along the plane's normal (counter-clockwise across it), the
     * front piece's the other way.
     */
    const lay = (laid: Int32Array, t: number, forward: boolean) => {
      const a = laid[t * 3];
      const b = forward ? laid[t * 3 + 1] : laid[t * 3 + 2];
      const c = forward ? laid[t * 3 + 2] : laid[t * 3 + 1];
      backFace(backCorner(a), backCorner(b), backCorner(c));
      frontFace(frontCorner(a), frontCorner(c), frontCorner(b));
    };

    // An outer edge and its holes are filled counter-clockwise; a hole alone, clockwise. A
    // triangle with no area is left out.
    const way = contours[0].area > 0 ? 1 : -1;
    const held = way * contours.reduce((sum, { area }) => sum + area, 0);
    const turns = turnsOf(triangles, face);
    let covered = 0;
    for (let t = 0; t < turns.length; t++) {
      covered += Math.abs(turns[t]) / 2;
    }

    if (Math.abs(covered - held) <= ROUGH * held + tolerance * round) {
      for (let t = 0; t < turns.length; t++) {
        if (Math.abs(turns[t]) > noArea) {
          lay(triangles, t, way * turns[t] > 0);
        }
      }
    } else {
      // Each triangle of a fan as it turns: those turning the other way take back what the
      // others cover too much.
      const fan = new Int32Array(Math.max(0, ring.length - 2 * contours.length) * 3);
      let fanned = 0;
      let first = 0;
      for (const { points: run } of contours) {
        const apex = apexOf({ first, length: run.length, face, noArea });
        for (let k = 1; k + 1 < run.length; k++) {
          const b = first + ((apex - first + k) % run.length);
          const c = first + ((apex - first + k + 1) % run.length);
          fan[fanned * 3] = apex;
          fan[fanned * 3 + 1] = b;
          fan[fanned * 3 + 2] = c;
          fanned += 1;
        }
        first += run.length;
      }
      const fanTurns = turnsOf(fan, face);
      for (let t = 0; t < fanned; t++) {
        if (Math.abs(fanTurns[t]) > noArea) {
          lay(fan, t, true);
        }
      }
      closing.fanned += contours.length;
    }

    closing.outlines += contours.length;
    closing.mended += contours.filter(({ mended }) => mended).length;
    faces.push({
      rings: contours.map(({ points: run }) => ringOf(run)),
      front: { start: frontStart, count: front.filled(slot) - frontStart },
      back: { start: backStart, count: back.filled(slot) - backStart },
    });
  }

  return { closing, faces };
}

/** Each vertex's distance in front of the plane, kept from one cut to the next. */
const DISTANCES = { values: new Float64Array(0) };

/**
 * Cut `geometry` along `plane`. Returns the piece in front of the plane (the side its normal
 * points to) and the piece behind, each a new closed geometry with the same attributes and
 * material slots plus the face that closes the cut.
 *
 * When the plane misses, one side is `null` and the other is `geometry` itself, untouched: check
 * for that before disposing of anything.
 */
export function sliceGeometry(
  geometry: THREE.BufferGeometry,
  plane: THREE.Plane,
  options: SliceOptions = {},
): Sliced {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const corners = index ? index.count : position.count;
  const indices = index?.array;
  const groups =
    geometry.groups.length > 0 ? geometry.groups : [{ start: 0, count: corners, materialIndex: 0 }];
  const capSlot =
    options.capMaterialIndex ?? Math.max(...groups.map((group) => group.materialIndex ?? 0)) + 1;

  if (!geometry.boundingSphere) {
    geometry.computeBoundingSphere();
  }
  const size = Math.max(geometry.boundingSphere?.radius ?? 1, 1e-6);
  // Closer to the plane than this, a vertex is on it.
  const onPlane = size * 1e-6;

  const names = Object.keys(geometry.attributes);
  const values = names.map((name) => attributeValues(geometry.getAttribute(name)));
  const points = values[names.indexOf('position')];
  const { normal } = plane;
  const nx = normal.x;
  const ny = normal.y;
  const nz = normal.z;
  DISTANCES.values = withRoom(DISTANCES.values, position.count);
  const distance = DISTANCES.values;
  for (let i = 0; i < position.count; i++) {
    const d = nx * points[i * 3] + ny * points[i * 3 + 1] + nz * points[i * 3 + 2] + plane.constant;
    distance[i] = Math.abs(d) < onPlane ? 0 : d;
  }

  let anyFront = false;
  let anyBehind = false;
  for (let corner = 0; corner < corners; corner++) {
    const d = distance[indices ? indices[corner] : corner];
    anyFront ||= d > 0;
    anyBehind ||= d < 0;
  }

  if (!anyFront || !anyBehind) {
    return anyFront
      ? { front: geometry, back: null, closing: NOTHING_CLOSED, faces: [] }
      : { front: null, back: geometry, closing: NOTHING_CLOSED, faces: [] };
  }

  const source: Source = {
    names,
    sizes: names.map((name) => geometry.getAttribute(name).itemSize),
    values,
    vertexCount: position.count,
    distance,
  };
  // The face closing the cut faces away from its piece: the back piece's along the normal.
  const front = createBuilder(source, normal.clone().negate(), FRONT_ROOM);
  const back = createBuilder(source, normal, BACK_ROOM);
  const crossings = createCrossings(position.count);
  const ends: TriangleEnds = { positions: new Float64Array(6), vertices: new Int32Array(4) };
  const segments = createSegmentList(ends);
  /** Each piece's part of a triangle the plane goes through: four corners at most. */
  const frontPart = new Int32Array(4);
  const backPart = new Int32Array(4);
  let endCount = 0;

  /**
   * The place where the edge `from` → `to` meets the plane (`from` itself when they are the same)
   * as this triangle's next end of the outline, `inFront` and `inBack` its vertex in each piece.
   */
  const placeEnd = (from: number, to: number, [inFront, inBack]: readonly [number, number]) => {
    const t = from === to ? 0 : distance[from] / (distance[from] - distance[to]);
    const at = endCount * 3;
    for (let c = 0; c < 3; c++) {
      const a = points[from * 3 + c];
      ends.positions[at + c] = a + (points[to * 3 + c] - a) * t;
    }
    ends.vertices[endCount * 2] = inFront;
    ends.vertices[endCount * 2 + 1] = inBack;
    endCount += 1;
  };
  const pair: [number, number] = [0, 0];
  /**
   * The edge `from` → `to` of a triangle of the front piece, lying on the plane, as a segment of
   * the outline. The back piece keeps neither vertex for it: its face copies them from the source.
   */
  const edgeOnPlane = (from: number, to: number) => {
    endCount = 0;
    pair[0] = front.keep(from);
    pair[1] = unkept(from);
    placeEnd(from, from, pair);
    pair[0] = front.keep(to);
    pair[1] = unkept(to);
    placeEnd(to, to, pair);
    segments.add(0);
  };

  for (const group of groups) {
    const slot = group.materialIndex ?? 0;
    const end = Math.min(group.start + group.count, corners);
    const frontFace = front.slot(slot);
    const backFace = back.slot(slot);

    for (let corner = group.start; corner + 2 < end; corner += 3) {
      const v0 = indices ? indices[corner] : corner;
      const v1 = indices ? indices[corner + 1] : corner + 1;
      const v2 = indices ? indices[corner + 2] : corner + 2;
      const d0 = distance[v0];
      const d1 = distance[v1];
      const d2 = distance[v2];
      const inFront = Number(d0 > 0) + Number(d1 > 0) + Number(d2 > 0);
      const behind = Number(d0 < 0) + Number(d1 < 0) + Number(d2 < 0);

      if (behind === 0 || inFront === 0) {
        // All on one side. Lying in the plane, it is the surface of whichever piece it faces
        // away from.
        let toFront = inFront > 0;

        if (inFront === 0 && behind === 0) {
          const ax = points[v0 * 3];
          const ay = points[v0 * 3 + 1];
          const az = points[v0 * 3 + 2];
          const ex = points[v1 * 3] - ax;
          const ey = points[v1 * 3 + 1] - ay;
          const ez = points[v1 * 3 + 2] - az;
          const fx = points[v2 * 3] - ax;
          const fy = points[v2 * 3 + 1] - ay;
          const fz = points[v2 * 3 + 2] - az;
          toFront =
            (ey * fz - ez * fy) * nx + (ez * fx - ex * fz) * ny + (ex * fy - ey * fx) * nz < 0;
        }

        if (!toFront) {
          backFace(back.keep(v0), back.keep(v1), back.keep(v2));
          continue;
        }

        frontFace(front.keep(v0), front.keep(v1), front.keep(v2));

        // An edge of the front piece lying on the plane is part of the outline, the way this
        // triangle runs it. One that two of its triangles share is given both ways, and cancels
        // (`outlinesOf`): what is left is where the piece is open, whichever faces lie in the
        // plane. The back piece's edges would only give the same, the other way round.
        if (d0 === 0 && d1 === 0) {
          edgeOnPlane(v0, v1);
        }
        if (d1 === 0 && d2 === 0) {
          edgeOnPlane(v1, v2);
        }
        if (d2 === 0 && d0 === 0) {
          edgeOnPlane(v2, v0);
        }
        continue;
      }

      // The plane goes through it: each piece gets its part, in the same winding, and the line
      // between the two places it crosses is part of the outline. It runs as the front part
      // does, from where the triangle's edges leave the front of the plane to where they come
      // back: the winding says which, with no arithmetic.
      let frontCount = 0;
      let backCount = 0;
      let first = 0;
      endCount = 0;

      for (let k = 0; k < 3; k++) {
        const from = k === 0 ? v0 : k === 1 ? v1 : v2;
        const to = k === 0 ? v1 : k === 1 ? v2 : v0;
        const dFrom = distance[from];
        const dTo = distance[to];

        if (dFrom >= 0) {
          frontPart[frontCount++] = front.keep(from);
        }
        if (dFrom <= 0) {
          backPart[backCount++] = back.keep(from);
        }
        if (dFrom === 0) {
          // On the plane between a corner in front and one behind: it leaves the front here if
          // the next is behind.
          first = dTo < 0 ? endCount : first;
          pair[0] = frontPart[frontCount - 1];
          pair[1] = backPart[backCount - 1];
          placeEnd(from, from, pair);
        }
        if (dFrom * dTo < 0) {
          const ahead = dFrom > 0 ? from : to;
          const rear = dFrom > 0 ? to : from;
          const crossing = crossings.idOf(ahead, rear);
          pair[0] = front.cross(ahead, rear, crossing);
          pair[1] = back.cross(ahead, rear, crossing);
          frontPart[frontCount++] = pair[0];
          backPart[backCount++] = pair[1];
          first = dFrom > 0 ? endCount : first;
          placeEnd(ahead, rear, pair);
        }
      }

      for (let k = 1; k + 1 < frontCount; k++) {
        frontFace(frontPart[0], frontPart[k], frontPart[k + 1]);
      }
      for (let k = 1; k + 1 < backCount; k++) {
        backFace(backPart[0], backPart[k], backPart[k + 1]);
      }

      if (endCount === 2) {
        segments.add(first);
      }
    }
  }

  const { closing, faces } = closeCut({
    segments,
    plane,
    tolerance: size * 1e-5,
    front,
    back,
    slot: capSlot,
  });
  const frontPiece = front.build();
  const backPiece = back.build();
  // Each face's triangles were counted from the start of the slot: from the start of the index.
  const frontFrom = frontPiece.groups.find((group) => group.materialIndex === capSlot)?.start ?? 0;
  const backFrom = backPiece.groups.find((group) => group.materialIndex === capSlot)?.start ?? 0;
  for (const face of faces) {
    face.front.start += frontFrom;
    face.back.start += backFrom;
  }

  return { front: frontPiece, back: backPiece, closing, faces };
}

/** How much of a solid there is, and where its centre of mass is. */
export interface GeometryMeasure {
  volume: number;
  center: THREE.Vector3;
}

/**
 * The volume and centre of mass of a closed geometry (taking it for solid, the same all through).
 * Summed over the tetrahedra its triangles make with the origin.
 */
export function measureGeometry(geometry: THREE.BufferGeometry): GeometryMeasure {
  const position = geometry.getAttribute('position');
  const points = attributeValues(position);
  const indices = geometry.getIndex()?.array;
  const corners = indices ? indices.length : position.count;
  let volume = 0;
  let sumX = 0;
  let sumY = 0;
  let sumZ = 0;

  for (let corner = 0; corner + 2 < corners; corner += 3) {
    const a = (indices ? indices[corner] : corner) * 3;
    const b = (indices ? indices[corner + 1] : corner + 1) * 3;
    const c = (indices ? indices[corner + 2] : corner + 2) * 3;
    const ax = points[a];
    const ay = points[a + 1];
    const az = points[a + 2];
    const bx = points[b];
    const by = points[b + 1];
    const bz = points[b + 2];
    const cx = points[c];
    const cy = points[c + 1];
    const cz = points[c + 2];
    // The tetrahedron's volume, a · (b × c) / 6, and its centre, a quarter of its corners.
    const part =
      (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    volume += part;
    const weight = part / 4;
    sumX += (ax + bx + cx) * weight;
    sumY += (ay + by + cy) * weight;
    sumZ += (az + bz + cz) * weight;
  }

  const center = new THREE.Vector3(sumX, sumY, sumZ);
  if (Math.abs(volume) > 1e-12) {
    center.divideScalar(volume);
  }

  return { volume, center };
}
