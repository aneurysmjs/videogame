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

/** Where the plane crosses a triangle: one edge of a cut's outline. */
interface Segment {
  from: SegmentEnd;
  to: SegmentEnd;
}

interface SegmentEnd {
  position: THREE.Vector3;
  /** The vertex at this place in each piece's geometry. */
  front: number;
  back: number;
}

/** One place's vertex in each piece's geometry. */
interface PieceVertices {
  front: number;
  back: number;
}

/** A point on a cut's outline, in the plane's own two axes. */
interface OutlinePoint {
  x: number;
  y: number;
  front: number;
  back: number;
}

interface Outline {
  points: OutlinePoint[];
  /** Positive: an outer edge of the solid (counter-clockwise). Negative: the edge of a hole. */
  area: number;
}

interface BuilderCapParams {
  normal: THREE.Vector3;
  u: number;
  v: number;
}

interface Builder {
  /** The vertex of the source geometry, in this piece. */
  keep(vertex: number): number;
  /** The vertex where the edge from `front` (in front of the plane) to `behind` crosses it. */
  cross(front: number, behind: number): number;
  /** A copy of one of this piece's vertices for the face closing the cut, at `(u, v)` on it. */
  cap(vertex: number, face: BuilderCapParams): number;
  triangle(slot: number, corners: readonly [number, number, number]): void;
  build(): THREE.BufferGeometry;
}

/** Collects one piece: its vertices (every attribute of the source) and its triangles by slot. */
function createBuilder(source: THREE.BufferGeometry, distance: Float64Array): Builder {
  const names = Object.keys(source.attributes);
  const attributes = names.map((name) => source.getAttribute(name));
  const data: number[][] = names.map(() => []);
  const normalAt = names.indexOf('normal');
  const uvAt = names.indexOf('uv');
  const vertexCount = attributes[0].count;
  const kept = new Map<number, number>();
  const crossed = new Map<number, number>();
  const triangles = new Map<number, number[]>();
  let count = 0;

  function renormalise(vertex: number) {
    if (normalAt < 0) {
      return;
    }

    const values = data[normalAt];
    const at = vertex * 3;
    const size = Math.hypot(values[at], values[at + 1], values[at + 2]);

    if (size > 0) {
      values[at] /= size;
      values[at + 1] /= size;
      values[at + 2] /= size;
    }
  }

  return {
    keep(vertex) {
      let found = kept.get(vertex);

      if (found === undefined) {
        found = count++;
        kept.set(vertex, found);
        for (const [k, attribute] of attributes.entries()) {
          for (let c = 0; c < attribute.itemSize; c++) {
            data[k].push(attribute.getComponent(vertex, c));
          }
        }
      }

      return found;
    },

    cross(front, behind) {
      // Always worked out from the front vertex to the back one, whichever triangle asks: two
      // triangles sharing the edge then get the very same point, to the last bit.
      const key = front * vertexCount + behind;
      let found = crossed.get(key);

      if (found === undefined) {
        found = count++;
        crossed.set(key, found);
        const t = distance[front] / (distance[front] - distance[behind]);
        for (const [k, attribute] of attributes.entries()) {
          for (let c = 0; c < attribute.itemSize; c++) {
            const a = attribute.getComponent(front, c);
            data[k].push(a + (attribute.getComponent(behind, c) - a) * t);
          }
        }
        renormalise(found);
      }

      return found;
    },

    cap(vertex, { normal, u, v }) {
      const copy = count++;

      for (const [k, attribute] of attributes.entries()) {
        for (let c = 0; c < attribute.itemSize; c++) {
          data[k].push(data[k][vertex * attribute.itemSize + c]);
        }
      }
      if (normalAt >= 0) {
        data[normalAt].splice(copy * 3, 3, normal.x, normal.y, normal.z);
      }
      if (uvAt >= 0) {
        data[uvAt].splice(copy * 2, 2, u, v);
      }

      return copy;
    },

    triangle(slot, corners) {
      let list = triangles.get(slot);

      if (!list) {
        list = [];
        triangles.set(slot, list);
      }

      list.push(...corners);
    },

    build() {
      const geometry = new THREE.BufferGeometry();

      for (const [k, name] of names.entries()) {
        geometry.setAttribute(
          name,
          new THREE.BufferAttribute(new Float32Array(data[k]), attributes[k].itemSize),
        );
      }

      const indices: number[] = [];
      for (const slot of [...triangles.keys()].sort((a, b) => a - b)) {
        const list = triangles.get(slot) ?? [];
        geometry.addGroup(indices.length, list.length, slot);
        for (const vertex of list) {
          indices.push(vertex);
        }
      }
      geometry.setIndex(indices);

      return geometry;
    },
  };
}

/** Twice the signed area of a polygon: positive when it runs counter-clockwise. */
function signedArea(points: readonly OutlinePoint[]): number {
  let twice = 0;

  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    twice += a.x * b.y - b.x * a.y;
  }

  return twice / 2;
}

function inside(point: OutlinePoint, polygon: readonly OutlinePoint[]): boolean {
  let within = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i];
    const b = polygon[j];

    if (a.y > point.y !== b.y > point.y) {
      const x = a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x);
      within = x > point.x ? !within : within;
    }
  }

  return within;
}

interface OutlinesOfParams {
  u: THREE.Vector3;
  v: THREE.Vector3;
  tolerance: number;
}

/**
 * Join the segments of a cut into its outlines. Every segment runs the same way round the solid
 * it came from, so following each to the one that starts where it ends walks an outline:
 * counter-clockwise round the outside of the solid, clockwise round a hole through it.
 */
function outlinesOf(
  segments: readonly Segment[],
  { u, v, tolerance }: OutlinesOfParams,
): Outline[] {
  // Ends that are the same place, give or take rounding, become the same point.
  const points: OutlinePoint[] = [];
  const cells = new Map<string, number[]>();

  const weld = (end: SegmentEnd): number => {
    const x = end.position.dot(u);
    const y = end.position.dot(v);
    const cx = Math.round(x / tolerance);
    const cy = Math.round(y / tolerance);

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const candidate of cells.get(`${cx + dx}:${cy + dy}`) ?? []) {
          if (Math.hypot(points[candidate].x - x, points[candidate].y - y) <= tolerance) {
            return candidate;
          }
        }
      }
    }

    const key = `${cx}:${cy}`;
    cells.set(key, [...(cells.get(key) ?? []), points.length]);
    points.push({ x, y, front: end.front, back: end.back });

    return points.length - 1;
  };

  const leaving = new Map<number, number[]>();
  const seen = new Set<string>();

  for (const segment of segments) {
    const from = weld(segment.from);
    const to = weld(segment.to);

    if (from !== to && !seen.has(`${from}>${to}`)) {
      seen.add(`${from}>${to}`);
      leaving.set(from, [...(leaving.get(from) ?? []), to]);
    }
  }

  const outlines: Outline[] = [];

  for (const start of leaving.keys()) {
    while ((leaving.get(start) ?? []).length > 0) {
      const walk: number[] = [];
      let at = start;

      // Follow the segments round until they come back to the start, or run out.
      do {
        walk.push(at);
        const next = leaving.get(at)?.pop();

        if (next === undefined) {
          walk.length = 0;
          break;
        }

        at = next;
      } while (at !== start && walk.length <= points.length);

      if (at === start && walk.length >= 3) {
        const outline = walk.map((point) => points[point]);
        const area = signedArea(outline);

        if (Math.abs(area) > tolerance * tolerance) {
          outlines.push({ points: outline, area });
        }
      }
    }
  }

  return outlines;
}

interface CloseCutParams {
  segments: readonly Segment[];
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
  const facingFront = normal.clone().negate();

  const outlines = outlinesOf(segments, { u, v, tolerance });
  const outers = outlines.filter((outline) => outline.area > 0);
  const holes = outlines.filter((outline) => outline.area < 0);

  for (const outer of outers) {
    // A hole belongs to the smallest outline round it.
    const own = holes.filter((hole) => {
      const around = outers
        .filter((candidate) => inside(hole.points[0], candidate.points))
        .sort((a, b) => a.area - b.area);

      return around[0] === outer;
    });

    const ring = [outer, ...own].flatMap((outline) => outline.points);
    const faces = THREE.ShapeUtils.triangulateShape(
      outer.points.map((point) => new THREE.Vector2(point.x, point.y)),
      own.map((hole) => hole.points.map((point) => new THREE.Vector2(point.x, point.y))),
    );
    /** The corners of one piece's new face: each point of the outline copied once, facing out. */
    const cornersOf = (builder: Builder, facing: THREE.Vector3) => {
      const copies = new Map<number, number>();

      return (point: number) => {
        let vertex = copies.get(point);

        if (vertex === undefined) {
          const { x, y, front: inFront, back: inBack } = ring[point];
          vertex = builder.cap(builder === front ? inFront : inBack, {
            normal: facing,
            u: x,
            v: y,
          });
          copies.set(point, vertex);
        }

        return vertex;
      };
    };
    const backCorner = cornersOf(back, normal);
    const frontCorner = cornersOf(front, facingFront);

    for (const face of faces) {
      const [a, b, c] = face;
      const turn =
        (ring[b].x - ring[a].x) * (ring[c].y - ring[a].y) -
        (ring[c].x - ring[a].x) * (ring[b].y - ring[a].y);

      if (turn === 0) {
        continue;
      }

      // Counter-clockwise across the plane faces along its normal: that is the back piece's
      // new face. The front piece's faces the other way.
      const [p, q, r] = turn > 0 ? [a, b, c] : [a, c, b];
      back.triangle(slot, [backCorner(p), backCorner(q), backCorner(r)]);
      front.triangle(slot, [frontCorner(p), frontCorner(r), frontCorner(q)]);
    }
  }
}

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
  const vertexAt = (corner: number) => (index ? index.getX(corner) : corner);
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

  const { normal } = plane;
  const distance = new Float64Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const d =
      normal.x * position.getX(i) +
      normal.y * position.getY(i) +
      normal.z * position.getZ(i) +
      plane.constant;
    distance[i] = Math.abs(d) < onPlane ? 0 : d;
  }

  let anyFront = false;
  let anyBehind = false;
  for (let corner = 0; corner < corners; corner++) {
    const d = distance[vertexAt(corner)];
    anyFront ||= d > 0;
    anyBehind ||= d < 0;
  }

  if (!anyFront || !anyBehind) {
    return anyFront ? { front: geometry, back: null } : { front: null, back: geometry };
  }

  const front = createBuilder(geometry, distance);
  const back = createBuilder(geometry, distance);
  const segments: Segment[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const facing = new THREE.Vector3();
  const along = new THREE.Vector3();

  /**
   * A place on the plane, as an end of a segment: the same place in both pieces. `vertex` is
   * that place in each piece; it lies on the edge `from` → `to` of the source.
   */
  const endAt = (vertex: PieceVertices, from: number, to: number): SegmentEnd => {
    const t = from === to ? 0 : distance[from] / (distance[from] - distance[to]);

    return {
      position: new THREE.Vector3()
        .fromBufferAttribute(position, from)
        .lerp(a.fromBufferAttribute(position, to), t),
      front: vertex.front,
      back: vertex.back,
    };
  };

  /** A piece of the outline, turned to run the way the outline does (`along`). */
  const outline = (from: SegmentEnd, to: SegmentEnd) => {
    const forward = c.subVectors(to.position, from.position).dot(along) >= 0;
    segments.push(forward ? { from, to } : { from: to, to: from });
  };

  for (const group of groups) {
    const slot = group.materialIndex ?? 0;
    const end = Math.min(group.start + group.count, corners);

    for (let corner = group.start; corner + 2 < end; corner += 3) {
      const triangle = [vertexAt(corner), vertexAt(corner + 1), vertexAt(corner + 2)];
      const [d0, d1, d2] = triangle.map((vertex) => distance[vertex]);
      const inFront = Number(d0 > 0) + Number(d1 > 0) + Number(d2 > 0);
      const behind = Number(d0 < 0) + Number(d1 < 0) + Number(d2 < 0);

      // Which way the triangle faces, and so which way round the solid its part of the outline
      // runs: across the plane's normal and its own.
      a.fromBufferAttribute(position, triangle[0]);
      b.fromBufferAttribute(position, triangle[1]);
      c.fromBufferAttribute(position, triangle[2]);
      facing.crossVectors(b.sub(a), c.sub(a));
      along.crossVectors(normal, facing);

      if (behind === 0 || inFront === 0) {
        // All on one side. Lying in the plane, it is the surface of whichever piece it faces
        // away from.
        const side = inFront > 0 || (behind === 0 && facing.dot(normal) < 0) ? front : back;
        side.triangle(slot, [
          side.keep(triangle[0]),
          side.keep(triangle[1]),
          side.keep(triangle[2]),
        ]);

        // An edge lying on the plane is part of the outline. Taken from the front piece's
        // triangles only, or the piece behind would give it a second time.
        if (inFront === 1) {
          const on = triangle.filter((vertex) => distance[vertex] === 0);
          outline(
            endAt({ front: front.keep(on[0]), back: back.keep(on[0]) }, on[0], on[0]),
            endAt({ front: front.keep(on[1]), back: back.keep(on[1]) }, on[1], on[1]),
          );
        }
      } else {
        // The plane goes through it: each piece gets its part, in the same winding, and the
        // line between the two places it crosses is part of the outline.
        const frontPart: number[] = [];
        const backPart: number[] = [];
        const ends: SegmentEnd[] = [];

        for (let k = 0; k < 3; k++) {
          const from = triangle[k];
          const to = triangle[(k + 1) % 3];
          const dFrom = distance[from];
          const dTo = distance[to];

          if (dFrom >= 0) {
            frontPart.push(front.keep(from));
          }
          if (dFrom <= 0) {
            backPart.push(back.keep(from));
          }
          if (dFrom === 0) {
            ends.push(endAt({ front: front.keep(from), back: back.keep(from) }, from, from));
          }
          if (dFrom * dTo < 0) {
            const [ahead, rear] = dFrom > 0 ? [from, to] : [to, from];
            const inFrontPiece = front.cross(ahead, rear);
            const inBackPiece = back.cross(ahead, rear);
            frontPart.push(inFrontPiece);
            backPart.push(inBackPiece);
            ends.push(endAt({ front: inFrontPiece, back: inBackPiece }, ahead, rear));
          }
        }

        for (const [side, part] of [
          [front, frontPart],
          [back, backPart],
        ] as const) {
          for (let k = 1; k + 1 < part.length; k++) {
            side.triangle(slot, [part[0], part[k], part[k + 1]]);
          }
        }

        if (ends.length === 2) {
          outline(ends[0], ends[1]);
        }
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
  const index = geometry.getIndex();
  const corners = index ? index.count : position.count;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const center = new THREE.Vector3();
  let volume = 0;

  for (let corner = 0; corner + 2 < corners; corner += 3) {
    a.fromBufferAttribute(position, index ? index.getX(corner) : corner);
    b.fromBufferAttribute(position, index ? index.getX(corner + 1) : corner + 1);
    c.fromBufferAttribute(position, index ? index.getX(corner + 2) : corner + 2);
    const part = a.dot(b.clone().cross(c)) / 6;
    volume += part;
    center.addScaledVector(a.add(b).add(c), part / 4);
  }

  if (Math.abs(volume) > 1e-12) {
    center.divideScalar(volume);
  }

  return { volume, center };
}
