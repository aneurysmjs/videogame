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
 * Where the outline of a cut doesn't close, that part is left open rather than guessed at.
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
}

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
  /** A copy of one of this piece's vertices for the face closing the cut, at `(u, v)` on it. */
  cap(vertex: number, u: number, v: number): number;
  /** What adds this piece's triangles in material slot `slot`. */
  slot(slot: number): TriangleWriter;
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
      const source = sourceOf[vertex];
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
  /** Four a segment: its start's vertex in the front piece, then in the back one, then its end's. */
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
  /** Add the segment between this triangle's two ends, turned to run along `along`. */
  add(along: Float64Array): void;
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
    add(along) {
      list.positions = withRoom(list.positions, (list.count + 1) * 6);
      list.vertices = withRoom(list.vertices, (list.count + 1) * 4);

      const forward =
        (ends[3] - ends[0]) * along[0] +
          (ends[4] - ends[1]) * along[1] +
          (ends[5] - ends[2]) * along[2] >=
        0;
      put(list, forward ? 0 : 1, 0);
      put(list, forward ? 1 : 0, 1);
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

/** The cut's outlines, and the points they run through. */
interface CutOutlines {
  points: OutlinePoints;
  outlines: Outline[];
}

/**
 * Join the segments of a cut into its outlines. Every segment runs the same way round the solid
 * it came from, so following each to the one that starts where it ends walks an outline:
 * counter-clockwise round the outside of the solid, clockwise round a hole through it.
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

  // Each point's segments out of it, as a stack (the last one in is taken first), and the points
  // in the order they first had one.
  const firstOut = new Int32Array(most).fill(-1);
  const target = new Int32Array(count);
  const nextOut = new Int32Array(count);
  const starts = new Int32Array(most);
  let edges = 0;
  let startCount = 0;

  for (let segment = 0; segment < count; segment++) {
    const from = weld(segment, 0);
    const to = weld(segment, 1);
    let known = from === to;

    for (let edge = firstOut[from]; edge >= 0 && !known; edge = nextOut[edge]) {
      known = target[edge] === to;
    }

    if (!known) {
      if (firstOut[from] < 0) {
        starts[startCount++] = from;
      }
      target[edges] = to;
      nextOut[edges] = firstOut[from];
      firstOut[from] = edges;
      edges += 1;
    }
  }

  const outlines: Outline[] = [];
  const walk = new Int32Array(points.count + 1);

  for (let s = 0; s < startCount; s++) {
    const start = starts[s];

    while (firstOut[start] >= 0) {
      let length = 0;
      let at = start;

      // Follow the segments round until they come back to the start, or run out.
      do {
        walk[length++] = at;
        const edge = firstOut[at];

        if (edge < 0) {
          length = 0;
          break;
        }

        firstOut[at] = nextOut[edge];
        at = target[edge];
      } while (at !== start && length <= points.count);

      if (at === start && length >= 3) {
        const outline = walk.slice(0, length);
        const area = signedArea(outline, points);

        if (Math.abs(area) > tolerance * tolerance) {
          outlines.push({ points: outline, area });
        }
      }
    }
  }

  return { points, outlines };
}

/** The points handed to `ShapeUtils.triangulateShape`, kept from one cut to the next. */
const PLACES = { vectors: [] as THREE.Vector2[], used: 0 };

/** An outline's points as three's triangulation takes them, in vectors kept between cuts. */
function placesOf(outline: Int32Array, { x, y }: OutlinePoints): THREE.Vector2[] {
  const places: THREE.Vector2[] = [];

  for (const point of outline) {
    PLACES.vectors[PLACES.used] ??= new THREE.Vector2();
    places.push(PLACES.vectors[PLACES.used].set(x[point], y[point]));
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

/** Close the cut in both pieces: fill every outline, leaving the holes through the solid open. */
function closeCut({ segments, plane, tolerance, front, back, slot }: CloseCutParams) {
  // Two axes across the plane, with u × v = the plane's normal.
  const { normal } = plane;
  const u = new THREE.Vector3(Math.abs(normal.x) < 0.9 ? 1 : 0, Math.abs(normal.x) < 0.9 ? 0 : 1, 0)
    .cross(normal)
    .normalize();
  const v = new THREE.Vector3().crossVectors(normal, u);

  const { points, outlines } = outlinesOf(segments, { u, v, tolerance });
  const { x, y } = points;
  const outers = outlines.filter((outline) => outline.area > 0);
  const holes = outlines.filter((outline) => outline.area < 0);
  const backFace = back.slot(slot);
  const frontFace = front.slot(slot);

  for (const outer of outers) {
    // A hole belongs to the smallest outline round it.
    const own = holes.filter((hole) => {
      const around = outers
        .filter((candidate) => inside(hole.points[0], candidate.points, points))
        .sort((a, b) => a.area - b.area);

      return around[0] === outer;
    });

    const contours = [outer, ...own];
    const ring = new Int32Array(contours.reduce((sum, { points: run }) => sum + run.length, 0));
    let filled = 0;
    for (const { points: run } of contours) {
      ring.set(run, filled);
      filled += run.length;
    }

    PLACES.used = 0;
    const faces = THREE.ShapeUtils.triangulateShape(
      placesOf(outer.points, points),
      own.map((hole) => placesOf(hole.points, points)),
    );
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

    for (const face of faces) {
      const a = face[0];
      const b = face[1];
      const c = face[2];
      const pa = ring[a];
      const pb = ring[b];
      const pc = ring[c];
      const turn = (x[pb] - x[pa]) * (y[pc] - y[pa]) - (x[pc] - x[pa]) * (y[pb] - y[pa]);

      if (turn === 0) {
        continue;
      }

      // Counter-clockwise across the plane faces along its normal: that is the back piece's
      // new face. The front piece's faces the other way.
      if (turn > 0) {
        backFace(backCorner(a), backCorner(b), backCorner(c));
        frontFace(frontCorner(a), frontCorner(c), frontCorner(b));
      } else {
        backFace(backCorner(a), backCorner(c), backCorner(b));
        frontFace(frontCorner(a), frontCorner(b), frontCorner(c));
      }
    }
  }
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
    return anyFront ? { front: geometry, back: null } : { front: null, back: geometry };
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
  /** The way this triangle's part of the outline runs: across the plane's normal and its own. */
  const along = new Float64Array(3);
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
  /** `vertex`, which lies on the plane, kept in both pieces. */
  const keptInBoth = (vertex: number): [number, number] => {
    pair[0] = front.keep(vertex);
    pair[1] = back.keep(vertex);

    return pair;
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
      const allOneSide = behind === 0 || inFront === 0;
      let facing = 0;

      // Which way it faces, from its corners: needed only where it meets the plane.
      if (!allOneSide || inFront === 1 || (behind === 0 && inFront === 0)) {
        const ax = points[v0 * 3];
        const ay = points[v0 * 3 + 1];
        const az = points[v0 * 3 + 2];
        const ex = points[v1 * 3] - ax;
        const ey = points[v1 * 3 + 1] - ay;
        const ez = points[v1 * 3 + 2] - az;
        const fx = points[v2 * 3] - ax;
        const fy = points[v2 * 3 + 1] - ay;
        const fz = points[v2 * 3 + 2] - az;
        const sx = ey * fz - ez * fy;
        const sy = ez * fx - ex * fz;
        const sz = ex * fy - ey * fx;
        facing = sx * nx + sy * ny + sz * nz;
        along[0] = ny * sz - nz * sy;
        along[1] = nz * sx - nx * sz;
        along[2] = nx * sy - ny * sx;
      }

      if (allOneSide) {
        // All on one side. Lying in the plane, it is the surface of whichever piece it faces
        // away from.
        if (inFront > 0 || (behind === 0 && facing < 0)) {
          frontFace(front.keep(v0), front.keep(v1), front.keep(v2));
        } else {
          backFace(back.keep(v0), back.keep(v1), back.keep(v2));
        }

        // An edge lying on the plane is part of the outline. Taken from the front piece's
        // triangles only, or the piece behind would give it a second time.
        if (inFront === 1) {
          endCount = 0;
          for (let k = 0; k < 3; k++) {
            const vertex = k === 0 ? v0 : k === 1 ? v1 : v2;
            if (distance[vertex] === 0) {
              placeEnd(vertex, vertex, keptInBoth(vertex));
            }
          }
          segments.add(along);
        }
        continue;
      }

      // The plane goes through it: each piece gets its part, in the same winding, and the line
      // between the two places it crosses is part of the outline.
      let frontCount = 0;
      let backCount = 0;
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
          placeEnd(from, from, keptInBoth(from));
        }
        if (dFrom * dTo < 0) {
          const ahead = dFrom > 0 ? from : to;
          const rear = dFrom > 0 ? to : from;
          const crossing = crossings.idOf(ahead, rear);
          pair[0] = front.cross(ahead, rear, crossing);
          pair[1] = back.cross(ahead, rear, crossing);
          frontPart[frontCount++] = pair[0];
          backPart[backCount++] = pair[1];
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
        segments.add(along);
      }
    }
  }

  closeCut({ segments, plane, tolerance: size * 1e-5, front, back, slot: capSlot });

  return { front: front.build(), back: back.build() };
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
