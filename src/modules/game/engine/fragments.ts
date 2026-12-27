import * as THREE from 'three';
import { createCutLook, type CutMarks } from '@/modules/game/engine/cutLook';
import {
  attributeValues,
  sliceGeometry,
  type SlicedFace,
  withRoom,
} from '@/modules/game/engine/geometrySlicer';
import {
  gather,
  type Lump,
  type LumpPieces,
  lumpsOf,
  piecesOf,
  type SplitPart,
} from '@/modules/game/engine/lumps';
import { drawsLight } from '@/modules/game/engine/rendererKind';
import { addScar, markSplit } from '@/modules/game/engine/scars';
import type { CutFace } from '@/modules/game/lib/content';
import type { Pose } from '@/modules/game/lib/cuttables';
import {
  type CutPiece,
  fadeOf,
  type Fragment,
  type Fragments,
  FRAGMENTS,
  type Inertia,
  type SolidShape,
} from '@/modules/game/lib/fragments';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Quat } from '@/modules/game/lib/vec3';

/**
 * The three.js side of cutting things up: `sliceSolid` cuts what is on screen into pieces, and
 * `createFragmentView` draws each piece where its rigid body (`lib/fragments.ts`) says it is.
 * Enemies and the pieces of earlier cuts are cut the same way: both are a `Sliceable`.
 */

/**
 * One closed solid of something that can be cut, what the outside of its pieces is drawn with,
 * and what a cut through it shows (none: `PLAIN_CUT`, `engine/cutLook.ts`).
 */
export interface SolidPart {
  mesh: THREE.Mesh;
  /**
   * What the outside of its pieces is drawn with, a slot each: of a mesh drawn with one material,
   * one; of a piece of an earlier cut (drawn with a list), each but the last, the faces cuts gave
   * it.
   */
  surfaces: readonly THREE.Material[];
  face?: CutFace;
}

/**
 * Something a laser can cut: closed solids hanging from one object. The object's place and turn
 * in the world are the frame cuts are made in.
 */
export interface Sliceable {
  root: THREE.Object3D;
  parts: readonly SolidPart[];
  /**
   * A box round it in the world, for one costly to check: a ray that misses the box meets none
   * of its parts, and need not `prepare` them.
   */
  bounds?: THREE.Box3;
  /**
   * Bring `parts` to how it stands now, before they are met or cut: an animated model is posed
   * (`engine/pose.ts`). Cheap to call again once done.
   */
  prepare?(): void;
}

/**
 * A view of things the laser cuts (`lib/cuttables.ts`): one of them as a solid, its root put `at`
 * the pose the step has it in; `null` while it is not drawn.
 */
export interface SolidSource {
  solid(id: number, at: Pose): Sliceable | null;
}

/**
 * What a piece is drawn with: one geometry, about its centre of mass, whatever it was cut from
 * (one draw call a material, not two a part). Its slots are each of `surfaces`, then the faces
 * cuts gave it, in the slot after them.
 */
export interface PieceMesh {
  geometry: THREE.BufferGeometry;
  surfaces: THREE.Material[];
}

/** A piece of a cut solid: what the physics needs of it (`CutPiece`), and what to draw. */
export interface SolidPiece extends CutPiece, PieceMesh {}

export interface SlicedSolid {
  /** The frame the pieces are given in: where the solid's root was, and how it was turned. */
  position: Vec3;
  orientation: Quat;
  /**
   * Every lump the cut left that touches no other (`engine/lumps.ts`): those in front of the
   * plane, on both sides of it, then behind it, the largest first on each. Two at least hold
   * `minVolume`; the others are crumbs (`CutPiece.crumb`).
   */
  pieces: SolidPiece[];
  /**
   * Where the cut went through the solid, in its frame: the edges of the faces it went through, a
   * ring each (three numbers a point, closing on the first), as the burst along it is drawn
   * (`LaserBeamView.burst`, R5). A face of the plane it did not go through is not in it.
   */
  outline: Float64Array[];
}

/** The material slot of a solid drawn with one material: all its one surface. */
const SURFACE_SLOT = 0;

/** The most points a piece touches the world with. */
const MAX_POINTS = 72;
/** That many directions, spread evenly: the points furthest out along each are the ones kept. */
const SPREAD: readonly THREE.Vector3[] = Array.from({ length: MAX_POINTS }, (_, index) => {
  const y = 1 - (2 * (index + 0.5)) / MAX_POINTS;
  const ring = Math.sqrt(1 - y * y);
  const turn = index * Math.PI * (3 - Math.sqrt(5));

  return new THREE.Vector3(ring * Math.cos(turn), y, ring * Math.sin(turn));
});

const UNSCALED = new THREE.Vector3(1, 1, 1);

/** Corners closer than this (rounded to the same tenth of a millimetre) are one. */
const CORNER_GRAIN = 1e4;

/** Every corner of a piece once, in the order its mesh has them. */
interface Corners {
  /** Three numbers a corner. */
  places: Float64Array;
  count: number;
}

/**
 * The arrays a piece's points are worked out in, kept from one piece to the next: `shapeOf` is
 * done with them before it is asked for the next piece's.
 */
const SCRATCH = {
  places: new Float64Array(0),
  rounded: new Float64Array(0),
  table: new Int32Array(0),
  cellOf: new Int32Array(0),
  sorted: new Int32Array(0),
  picked: new Uint8Array(0),
};

/**
 * The corners of `geometry`, each place once: a hash of their rounded places on typed arrays, so
 * nothing is made a vertex. Their places are in `SCRATCH` until the next piece's are worked out.
 */
function cornersOf(geometry: THREE.BufferGeometry): Corners {
  const position = geometry.getAttribute('position');
  const total = position.count;

  // Open addressing, at most half full.
  const room = 2 ** Math.ceil(Math.log2(total * 2 + 2));
  const mask = room - 1;
  SCRATCH.places = withRoom(SCRATCH.places, total * 3);
  SCRATCH.rounded = withRoom(SCRATCH.rounded, total * 3);
  SCRATCH.table = withRoom(SCRATCH.table, room);
  const { places, rounded, table } = SCRATCH;
  table.fill(-1, 0, room);
  let count = 0;

  const values = attributeValues(position);

  for (let i = 0; i < total; i++) {
    const x = values[i * 3];
    const y = values[i * 3 + 1];
    const z = values[i * 3 + 2];
    const rx = Math.round(x * CORNER_GRAIN);
    const ry = Math.round(y * CORNER_GRAIN);
    const rz = Math.round(z * CORNER_GRAIN);
    let slot =
      (Math.imul(rx | 0, 73_856_093) ^
        Math.imul(ry | 0, 19_349_663) ^
        Math.imul(rz | 0, 83_492_791)) &
      mask;
    let known = false;

    while (table[slot] >= 0) {
      const other = table[slot] * 3;
      if (rounded[other] === rx && rounded[other + 1] === ry && rounded[other + 2] === rz) {
        known = true;
        break;
      }
      slot = (slot + 1) & mask;
    }

    if (!known) {
      table[slot] = count;
      places[count * 3] = x;
      places[count * 3 + 1] = y;
      places[count * 3 + 2] = z;
      rounded[count * 3] = rx;
      rounded[count * 3 + 1] = ry;
      rounded[count * 3 + 2] = rz;
      count += 1;
    }
  }

  return { places, count };
}

/** Cells a side of the grid the corners are sorted into for `furthestAlong`. */
const GRID = 4;

/**
 * For each of `SPREAD`'s directions, the corner furthest along it (the first of them, on a tie),
 * each corner once, in the directions' order. The corners are sorted into a grid first, and a
 * cell whose box cannot reach past the best so far is never looked into.
 */
function furthestAlong({ places, count }: Corners, box: THREE.Box3): number[] {
  const { min, max } = box;
  const cells = GRID * GRID * GRID;
  SCRATCH.cellOf = withRoom(SCRATCH.cellOf, count);
  SCRATCH.sorted = withRoom(SCRATCH.sorted, count);
  SCRATCH.picked = withRoom(SCRATCH.picked, count);
  const { cellOf, sorted, picked } = SCRATCH;
  picked.fill(0, 0, count);
  const starts = new Int32Array(cells + 1);
  const cellOfAxis = (value: number, low: number, high: number) =>
    high > low ? Math.min(GRID - 1, Math.floor(((value - low) / (high - low)) * GRID)) : 0;

  for (let corner = 0; corner < count; corner++) {
    const cell =
      cellOfAxis(places[corner * 3], min.x, max.x) +
      GRID *
        (cellOfAxis(places[corner * 3 + 1], min.y, max.y) +
          GRID * cellOfAxis(places[corner * 3 + 2], min.z, max.z));
    cellOf[corner] = cell;
    starts[cell + 1] += 1;
  }
  for (let cell = 0; cell < cells; cell++) {
    starts[cell + 1] += starts[cell];
  }

  // Each cell's corners in their own order, and the box round them.
  const filled = starts.slice(0, cells);
  const low = new Float64Array(cells * 3).fill(Infinity);
  const high = new Float64Array(cells * 3).fill(-Infinity);
  for (let corner = 0; corner < count; corner++) {
    const cell = cellOf[corner];
    sorted[filled[cell]++] = corner;
    for (let axis = 0; axis < 3; axis++) {
      low[cell * 3 + axis] = Math.min(low[cell * 3 + axis], places[corner * 3 + axis]);
      high[cell * 3 + axis] = Math.max(high[cell * 3 + axis], places[corner * 3 + axis]);
    }
  }

  // A corner's reach is worked out in floating point, and so is a box's: this much slack keeps
  // a box from being passed over by a rounding.
  const largest = Math.max(
    Math.abs(min.x),
    Math.abs(min.y),
    Math.abs(min.z),
    Math.abs(max.x),
    Math.abs(max.y),
    Math.abs(max.z),
  );
  const slack = 1e-12 * (1 + largest);
  const reach = new Float64Array(cells);
  const kept: number[] = [];

  for (const direction of SPREAD) {
    const { x: dx, y: dy, z: dz } = direction;
    let first = 0;

    for (let cell = 0; cell < cells; cell++) {
      reach[cell] =
        starts[cell + 1] === starts[cell]
          ? -Infinity
          : (dx > 0 ? high[cell * 3] : low[cell * 3]) * dx +
            (dy > 0 ? high[cell * 3 + 1] : low[cell * 3 + 1]) * dy +
            (dz > 0 ? high[cell * 3 + 2] : low[cell * 3 + 2]) * dz;
      if (reach[cell] > reach[first]) {
        first = cell;
      }
    }

    let best = -Infinity;
    let furthest = -1;

    // The cell reaching furthest first (`step` -1), then every other that can still beat it.
    for (let step = -1; step < cells; step++) {
      const cell = step < 0 ? first : step;

      if (step >= 0 && (cell === first || reach[cell] + slack < best)) {
        continue;
      }
      for (let at = starts[cell]; at < starts[cell + 1]; at++) {
        const corner = sorted[at];
        const along =
          places[corner * 3] * dx + places[corner * 3 + 1] * dy + places[corner * 3 + 2] * dz;

        if (along > best || (along === best && corner < furthest)) {
          best = along;
          furthest = corner;
        }
      }
    }

    if (furthest >= 0 && picked[furthest] === 0) {
      picked[furthest] = 1;
      kept.push(furthest);
    }
  }

  return kept;
}

/**
 * A piece's shape for the physics: points on its surface and the box round them. Every corner
 * of its mesh counts once; with more than `MAX_POINTS` of them, the ones that stick out
 * furthest, all the way round.
 */
function shapeOf(geometry: THREE.BufferGeometry, volume: number): SolidShape {
  const corners = cornersOf(geometry);
  const { places, count } = corners;
  const box = new THREE.Box3();

  for (let corner = 0; corner < count; corner++) {
    box.min.x = Math.min(box.min.x, places[corner * 3]);
    box.min.y = Math.min(box.min.y, places[corner * 3 + 1]);
    box.min.z = Math.min(box.min.z, places[corner * 3 + 2]);
    box.max.x = Math.max(box.max.x, places[corner * 3]);
    box.max.y = Math.max(box.max.y, places[corner * 3 + 1]);
    box.max.z = Math.max(box.max.z, places[corner * 3 + 2]);
  }

  const kept =
    count <= MAX_POINTS
      ? Array.from({ length: count }, (_, corner) => corner)
      : furthestAlong(corners, box);
  const points: number[] = [];
  for (const corner of kept) {
    points.push(places[corner * 3], places[corner * 3 + 1], places[corner * 3 + 2]);
  }

  return {
    points,
    min: { x: box.min.x, y: box.min.y, z: box.min.z },
    max: { x: box.max.x, y: box.max.y, z: box.max.z },
    volume,
  };
}

/** An attribute this file can work on in its own array: 32-bit floats, as they are. */
function plainFloats(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined,
): attribute is THREE.BufferAttribute {
  return (
    !attribute ||
    (!('isInterleavedBufferAttribute' in attribute) &&
      !attribute.normalized &&
      attribute.array instanceof Float32Array)
  );
}

/** A vector turned, before it is normalised: kept in doubles, as three keeps it. */
const turned = new Float64Array(3);

/**
 * Put `turned` at `at` in `array`, normalised as three's `normalize` does: multiplied by one
 * over its length.
 */
function putNormalised(array: Float32Array, at: number) {
  const x = turned[0];
  const y = turned[1];
  const z = turned[2];
  const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
  array[at] = x * scale;
  array[at + 1] = y * scale;
  array[at + 2] = z * scale;
}

/**
 * What `geometry.applyMatrix4(matrix)` does, to the last bit, in a loop over each attribute's
 * own array instead of a vector a vertex: the places moved, the normals and tangents turned and
 * normalised again, the bounds worked out again where it had them. An attribute that is not
 * plain 32-bit floats is left to three.
 */
export function applyMatrix(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4) {
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const tangent = geometry.attributes.tangent;

  if (!plainFloats(position) || !plainFloats(normal) || !plainFloats(tangent)) {
    geometry.applyMatrix4(matrix);
    return;
  }

  const e = matrix.elements;

  if (position) {
    const array = position.array as Float32Array;
    const size = position.itemSize;
    for (let at = 0; at < position.count * size; at += size) {
      const x = array[at];
      const y = array[at + 1];
      const z = array[at + 2];
      const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
      array[at] = (e[0] * x + e[4] * y + e[8] * z + e[12]) * w;
      array[at + 1] = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
      array[at + 2] = (e[2] * x + e[6] * y + e[10] * z + e[14]) * w;
    }
    position.needsUpdate = true;
  }

  if (normal) {
    const n = new THREE.Matrix3().getNormalMatrix(matrix).elements;
    const array = normal.array as Float32Array;
    const size = normal.itemSize;
    for (let at = 0; at < normal.count * size; at += size) {
      const x = array[at];
      const y = array[at + 1];
      const z = array[at + 2];
      turned[0] = n[0] * x + n[3] * y + n[6] * z;
      turned[1] = n[1] * x + n[4] * y + n[7] * z;
      turned[2] = n[2] * x + n[5] * y + n[8] * z;
      putNormalised(array, at);
    }
    normal.needsUpdate = true;
  }

  if (tangent) {
    const array = tangent.array as Float32Array;
    const size = tangent.itemSize;
    for (let at = 0; at < tangent.count * size; at += size) {
      const x = array[at];
      const y = array[at + 1];
      const z = array[at + 2];
      turned[0] = e[0] * x + e[4] * y + e[8] * z;
      turned[1] = e[1] * x + e[5] * y + e[9] * z;
      turned[2] = e[2] * x + e[6] * y + e[10] * z;
      putNormalised(array, at);
    }
    tangent.needsUpdate = true;
  }

  if (geometry.boundingBox !== null) {
    geometry.computeBoundingBox();
  }
  if (geometry.boundingSphere !== null) {
    geometry.computeBoundingSphere();
  }
}

/** The plane of a cut, through `point` with normal `normal`, in the solid's own frame. */
export interface CutPlane {
  point: Vec3;
  normal: Vec3;
  /**
   * Which of the faces the plane makes through the solid the cut goes through (`facesCut`, in
   * `lib/laser.ts`): what is either side of the others stays together. Every face, when not
   * given.
   */
  through?(faces: readonly SlicedFace[]): readonly boolean[];
}

/**
 * The stages of a cut, in the order `sliceSolid` runs them: each solid copied into the cut's
 * frame (`copy`) and split (`split`); the cut marked on what the split left (`marks`, the
 * scars: `engine/scars.ts`); what it left found lump by lump, measured, and joined into pieces
 * (`lumps`); each piece's meshes made (`pieces`), moved about its centre of mass (`recentre`)
 * and given its points for the physics (`points`).
 */
export type CutStage = 'copy' | 'split' | 'marks' | 'lumps' | 'pieces' | 'recentre' | 'points';

/** Runs one stage of a cut and gives back what it gave: with a clock round it, to time it. */
export type StageTimer = <T>(stage: CutStage, work: () => T) => T;

const UNTIMED: StageTimer = (_stage, work) => work();

export interface SliceSolidOptions {
  /** A lump smaller than this is a crumb; a cut that leaves fewer than two bigger is a graze. */
  minVolume?: number;
  /**
   * How the cut marks the pieces (`CutLook.marks`): when it is made, and each part's cut face.
   * None, and the pieces carry no scar: they are not drawn (a test, the bench without a look).
   */
  marks?: CutMarks;
  /** Runs each stage: the cut bench's clock (`engine/cutBench.ts`); the game's runs them as they are. */
  time?: StageTimer;
}

/** How near two lumps' boxes must come to touch: this much of the solid's size. */
const TOUCH = 1e-3;

/** A piece being made: its lumps together. */
interface PieceMeasure {
  /** Its number from `piecesOf`. */
  piece: number;
  side: 1 | 0 | -1;
  volume: number;
  center: THREE.Vector3;
  /** Its second moments about the frame's origin, summed (as `Lump.second`). */
  second: Float64Array;
}

/**
 * A piece's moment of inertia about its centre, for a density of 1 (R8), from its second
 * moments about the origin: each moved to the centre, then the tensor (xx is y² + z², xy is −xy).
 */
function inertiaOf({ volume, center, second }: PieceMeasure): Inertia {
  const { x, y, z } = center;
  const xx = second[0] - volume * x * x;
  const yy = second[1] - volume * y * y;
  const zz = second[2] - volume * z * z;

  return {
    xx: yy + zz,
    yy: xx + zz,
    zz: xx + yy,
    xy: -(second[3] - volume * x * y),
    yz: -(second[4] - volume * y * z),
    zx: -(second[5] - volume * z * x),
  };
}

/** The pieces of `lumps` (`pieceOf`, `count` of them), measured: their sides, volumes, centres. */
function measurePieces(lumps: readonly Lump[], { pieceOf, count }: LumpPieces): PieceMeasure[] {
  const measures: PieceMeasure[] = Array.from({ length: count }, (_, piece) => ({
    piece,
    side: 1,
    volume: 0,
    center: new THREE.Vector3(),
    second: new Float64Array(6),
  }));
  const boxes = Array.from({ length: count }, () => new THREE.Box3());
  const seen = new Uint8Array(count);

  lumps.forEach((lump, index) => {
    const measure = measures[pieceOf[index]];
    measure.volume += lump.volume;
    measure.center.add(lump.moment);
    for (let at = 0; at < 6; at++) {
      measure.second[at] += lump.second[at];
    }
    boxes[pieceOf[index]].union(lump.box);
    if (seen[measure.piece] === 0) {
      measure.side = lump.side;
      seen[measure.piece] = 1;
    } else if (measure.side !== lump.side) {
      measure.side = 0;
    }
  });

  for (const measure of measures) {
    if (Math.abs(measure.volume) > 1e-12) {
      measure.center.divideScalar(measure.volume);
    } else {
      boxes[measure.piece].getCenter(measure.center);
    }
  }

  // In front of the plane, on both sides, then behind it; the largest first on each, and of two
  // the same, the first found.
  return measures.sort((a, b) => b.side - a.side || b.volume - a.volume || a.piece - b.piece);
}

/** Every geometry of the splits that is not kept, let go of: the copies and both sides. */
function discardSplits(splits: readonly SplitPart[], sources: readonly THREE.BufferGeometry[]) {
  splits.forEach(({ front, back }, index) => {
    for (const geometry of new Set([front, back, sources[index]])) {
      geometry?.dispose();
    }
  });
}

/** A solid's share of a piece: its geometry, and the surfaces of its slots before the cut's. */
interface PiecePart {
  geometry: THREE.BufferGeometry;
  surfaces: readonly THREE.Material[];
}

/** How many corners a geometry's triangles have: its index's, or one a vertex. */
function cornerCount(geometry: THREE.BufferGeometry): number {
  return geometry.getIndex()?.count ?? geometry.getAttribute('position').count;
}

/** A geometry's slots, or the whole of it as the first surface's. */
function slotsIn(geometry: THREE.BufferGeometry): readonly THREE.GeometryGroup[] {
  return geometry.groups.length > 0
    ? geometry.groups
    : [{ start: 0, count: cornerCount(geometry), materialIndex: SURFACE_SLOT }];
}

/**
 * A piece's parts as one geometry: their vertices one after the other, with every attribute any
 * of them has (zeros where one has none), and their triangles slot by slot, so each material is
 * one group, one draw call, whichever parts it came from. One part is the piece as it is.
 */
function joinParts(parts: readonly PiecePart[]): PieceMesh {
  if (parts.length === 1) {
    return { geometry: parts[0].geometry, surfaces: [...parts[0].surfaces] };
  }

  const surfaces = [...new Set(parts.flatMap((part) => part.surfaces))];

  const counts = parts.map(({ geometry }) => geometry.getAttribute('position').count);
  const vertices = counts.reduce((sum, count) => sum + count, 0);
  const joined = new THREE.BufferGeometry();

  for (const name of new Set(parts.flatMap(({ geometry }) => Object.keys(geometry.attributes)))) {
    const size = Math.max(
      ...parts.map(({ geometry }) => geometry.getAttribute(name)?.itemSize ?? 0),
    );
    const array = new Float32Array(vertices * size);
    let at = 0;
    parts.forEach(({ geometry }, index) => {
      const attribute = geometry.getAttribute(name);
      if (attribute?.itemSize === size) {
        const values = attributeValues(attribute);
        for (let i = 0; i < counts[index] * size; i++) {
          array[at + i] = values[i];
        }
      }
      at += counts[index] * size;
    });
    joined.setAttribute(name, new THREE.BufferAttribute(array, size));
  }

  // Each part's slots as the piece's: a surface's where it is in `surfaces`, the cut's after them
  // all. A slot past those its mesh was drawn with is left out, as it was.
  const slotsOf = parts.map((part) => [
    ...part.surfaces.map((surface) => surfaces.indexOf(surface)),
    surfaces.length,
  ]);
  const lengths = new Int32Array(surfaces.length + 1);
  parts.forEach(({ geometry }, index) => {
    for (const { start, count, materialIndex = 0 } of slotsIn(geometry)) {
      const slot = slotsOf[index][materialIndex];
      if (slot !== undefined) {
        lengths[slot] += Math.min(start + count, cornerCount(geometry)) - start;
      }
    }
  });
  const starts = new Int32Array(lengths.length);
  for (let slot = 1; slot < lengths.length; slot++) {
    starts[slot] = starts[slot - 1] + lengths[slot - 1];
  }
  const next = starts.slice();
  const total = starts[lengths.length - 1] + lengths[lengths.length - 1];
  // As three's `setIndex` picks: 16 bits unless a corner needs more.
  const indices = vertices > 65535 ? new Uint32Array(total) : new Uint16Array(total);
  let base = 0;

  parts.forEach(({ geometry }, index) => {
    const corners = geometry.getIndex()?.array;
    for (const { start, count, materialIndex = 0 } of slotsIn(geometry)) {
      const slot = slotsOf[index][materialIndex];
      const end = Math.min(start + count, cornerCount(geometry));
      for (let corner = start; slot !== undefined && corner < end; corner++) {
        indices[next[slot]++] = base + (corners ? corners[corner] : corner);
      }
    }
    base += counts[index];
    geometry.dispose();
  });

  joined.setIndex(new THREE.BufferAttribute(indices, 1));
  lengths.forEach((length, slot) => {
    if (length > 0) {
      joined.addGroup(starts[slot], length, slot);
    }
  });

  return { geometry: joined, surfaces };
}

/**
 * Cut what is on screen: every solid of `solid` along the plane through `cut.point` with normal
 * `cut.normal`, both in the solid's own frame, through the faces `cut.through` says. Returns the
 * pieces it leaves, a lump that touches no other a piece (`engine/lumps.ts`), each with its mesh
 * and its shape about its own centre of mass; or `null` when fewer than two of them hold
 * `minVolume`: that is a graze, not a cut. Lumps smaller than that are crumbs (`crumb`).
 *
 * The solid itself is left as it was: its geometries are copied, never changed. The pieces'
 * geometries are new, and whoever takes them (`FragmentView.add`) disposes of them.
 */
export function sliceSolid(
  solid: Sliceable,
  cut: CutPlane,
  { minVolume = FRAGMENTS.minVolume, marks, time = UNTIMED }: SliceSolidOptions = {},
): SlicedSolid | null {
  solid.prepare?.();
  solid.root.updateWorldMatrix(true, true);
  const position = new THREE.Vector3();
  const orientation = new THREE.Quaternion();
  solid.root.matrixWorld.decompose(position, orientation, new THREE.Vector3());
  // The frame is where the root is and how it is turned; its scale stays in the geometry.
  const toFrame = new THREE.Matrix4().compose(position, orientation, UNSCALED).invert();
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
    new THREE.Vector3(cut.normal.x, cut.normal.y, cut.normal.z).normalize(),
    new THREE.Vector3(cut.point.x, cut.point.y, cut.point.z),
  );
  const splits: SplitPart[] = [];
  const sources: THREE.BufferGeometry[] = [];

  for (const { mesh, surfaces, face } of solid.parts) {
    // A copy, in the frame.
    const source = time('copy', () => {
      const copy = mesh.geometry.clone();
      applyMatrix(copy, new THREE.Matrix4().multiplyMatrices(toFrame, mesh.matrixWorld));

      // Drawn with one material, it is all surface, whatever slots its geometry came with (a
      // cylinder's ends, a box's sides). Drawn with a list, it is a piece of an earlier cut, and
      // its slots are already its surfaces' and its cuts'.
      if (!Array.isArray(mesh.material)) {
        copy.clearGroups();
      }
      // Its scar, the first time it is cut: no cut near, its own face. A piece has one already.
      if (marks) {
        addScar(copy, marks.faceOf(face));
      }

      return copy;
    });

    // Its new faces in the slot after its surfaces', where an earlier cut's are.
    const { front, back, faces } = time('split', () =>
      sliceGeometry(source, plane, { capMaterialIndex: surfaces.length }),
    );

    // The materials are drawn through the slots, so a geometry without any gets one.
    for (const piece of [front, back]) {
      if (piece && piece.groups.length === 0) {
        piece.addGroup(0, cornerCount(piece), SURFACE_SLOT);
      }
    }

    splits.push({ front, back, faces, cut: [] });
    sources.push(source);
  }

  const faces = splits.flatMap((split) => split.faces);
  const through = cut.through?.(faces) ?? faces.map(() => true);
  let first = 0;
  const parts = splits.map((split) => {
    first += split.faces.length;
    return { ...split, cut: through.slice(first - split.faces.length, first) };
  });

  // The cut, on the faces it went through and the surface round them.
  if (marks) {
    time('marks', () => {
      for (const part of parts) {
        markSplit({
          sides: [part.front, part.back],
          faces: part.faces,
          cut: part.cut,
          plane,
          now: marks.now,
        });
      }
    });
  }

  const { found, joined, measures } = time('lumps', () => {
    const lumps = lumpsOf(parts);
    const box = new THREE.Box3();
    for (const lump of lumps.lumps) {
      box.union(lump.box);
    }
    const pieces = piecesOf(lumps.lumps, TOUCH * box.getSize(new THREE.Vector3()).length());

    return { found: lumps, joined: pieces, measures: measurePieces(lumps.lumps, pieces) };
  });

  if (measures.filter(({ volume }) => volume >= minVolume).length < 2) {
    discardSplits(parts, sources);
    return null;
  }

  // Each piece's mesh: of each solid, a side of its split as it is, where the piece has all of it
  // and nothing else of that solid, or its triangles gathered; then those of every solid joined.
  const made = time('pieces', () => {
    const kept = new Set<THREE.BufferGeometry>();
    const meshes = measures.map((): PiecePart[] => []);

    parts.forEach((part, index) => {
      const labels = found.parts[index];
      const sides = [part.front, part.back];
      const own = [labels.front, labels.back];
      const counts = own.map((triangles) => {
        const of = new Int32Array(joined.count);
        for (const lump of triangles ?? []) {
          if (lump >= 0) {
            of[joined.pieceOf[lump]] += 1;
          }
        }
        return of;
      });

      // A side as it is where the piece has all of it and nothing else of this solid.
      const whole = measures.map(({ piece }) =>
        [0, 1].find(
          (side) =>
            sides[side] !== null &&
            counts[side][piece] > 0 &&
            counts[side][piece] === (own[side]?.length ?? 0) &&
            counts[1 - side][piece] === 0,
        ),
      );
      const wanted = measures
        .filter(
          ({ piece }, at) => whole[at] === undefined && counts[0][piece] + counts[1][piece] > 0,
        )
        .map(({ piece }) => piece);
      const gathered =
        wanted.length > 0 ? gather({ sides, labels: own, pieceOf: joined.pieceOf, wanted }) : [];

      measures.forEach(({ piece }, at) => {
        const side = whole[at];
        const geometry =
          side === undefined
            ? (gathered[wanted.indexOf(piece)] ?? null)
            : (sides[side] as THREE.BufferGeometry);

        if (geometry) {
          kept.add(geometry);
          meshes[at].push({ geometry, surfaces: solid.parts[index].surfaces });
        }
      });
    });

    parts.forEach(({ front, back }, index) => {
      for (const geometry of new Set([front, back, sources[index]])) {
        if (geometry && !kept.has(geometry)) {
          geometry.dispose();
        }
      }
    });

    return meshes.map(joinParts);
  });

  const pieces = measures.map((measure, at): SolidPiece => {
    const { side, volume, center } = measure;
    const { geometry, surfaces } = made[at];

    time('recentre', () => {
      applyMatrix(geometry, new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
    });

    return {
      side,
      center: { x: center.x, y: center.y, z: center.z },
      shape: { ...time('points', () => shapeOf(geometry, volume)), inertia: inertiaOf(measure) },
      crumb: volume < minVolume,
      triangles: cornerCount(geometry) / 3,
      geometry,
      surfaces,
    };
  });

  return {
    position: { x: position.x, y: position.y, z: position.z },
    orientation: { x: orientation.x, y: orientation.y, z: orientation.z, w: orientation.w },
    pieces,
    outline: faces.filter((_, at) => through[at]).flatMap(({ rings }) => rings),
  };
}

/** Where a piece is and how it is turned. */
export interface FragmentPlace {
  position: Vec3;
  orientation: Quat;
}

export interface FragmentView extends SolidSource {
  /**
   * Piece `id` as something to cut again, put exactly `at` where its body is now (between steps
   * it is drawn a little behind), or `null` if there is no such piece.
   */
  solid(id: number, at: Pose): Sliceable | null;
  /**
   * Make ready for the pieces of `parts`, something a cut may one day go through: the programs
   * its pieces are drawn with (its surfaces with their rims, the cut's faces) are made now, by a
   * speck drawn for one frame, and not on the frame of the first cut through one. A surface is
   * made ready once, however many times it is told of.
   */
  expect(parts: readonly SolidPart[]): void;
  /**
   * Start drawing piece `id` with its mesh, at `at` until the next `sync`. The view owns the
   * geometry from here on, and disposes of it when the piece is gone.
   */
  add(id: number, piece: PieceMesh, at: FragmentPlace): void;
  /**
   * Draw the pieces between the last two physics steps (`alpha` 0 = `previous`, 1 = `current`).
   * Pieces no longer in `current` are taken away.
   */
  sync(previous: Fragments, current: Fragments, alpha: number): void;
  /** Triangles held in the pieces drawn: what every cut adds to the scene, for the stats. */
  triangles(): number;
  /** How the next cut marks its pieces (`sliceSolid`'s `marks`): now, and the faces' palette. */
  marks(): CutMarks;
  /** Game time goes by (seconds): what the cuts on the pieces cool with. */
  advance(seconds: number): void;
  dispose(): void;
}

interface Entry {
  root: THREE.Group;
  part: SolidPart;
}

interface PlaceParams {
  from: Fragment;
  body: Fragment;
  alpha: number;
}

/** What a skinned mesh's geometry holds for its bones, and a piece of it does not. */
const SKIN_ATTRIBUTES = ['skinIndex', 'skinWeight'];

/** The attributes a piece holds, each with how many numbers a vertex it has. */
type AttributeSizes = ReadonlyMap<string, number>;

/**
 * What a piece cut from `geometries` holds: every attribute any of them has, each as wide as
 * the widest (`joinParts`), but no bones' weights (a piece is cut from the body as posed,
 * `createPosedMesh`).
 */
function attributesOf(geometries: readonly THREE.BufferGeometry[]): AttributeSizes {
  const sizes = new Map<string, number>();
  for (const { attributes } of geometries) {
    for (const [name, { itemSize }] of Object.entries(attributes)) {
      if (!SKIN_ATTRIBUTES.includes(name)) {
        sizes.set(name, Math.max(sizes.get(name) ?? 0, itemSize));
      }
    }
  }

  return sizes;
}

/** A name for a set of attributes: the same for two sets that hold the same. */
function keyOf(attributes: AttributeSizes): string {
  return [...attributes]
    .map(([name, size]) => `${name}:${size}`)
    .sort()
    .join(',');
}

/**
 * A triangle of no size holding `attributes`, in `slots` slots, one a material: what a piece is
 * drawn as, with nothing of it to see. three.js picks a material's program by what its mesh's
 * geometry holds as well (tangents, more texture coordinates), so a speck that holds what a
 * solid's pieces will gets the programs they will.
 */
function speckWith(attributes: AttributeSizes, slots: number): THREE.BufferGeometry {
  const speck = new THREE.BufferGeometry();
  for (const [name, itemSize] of attributes) {
    speck.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * itemSize), itemSize));
  }
  addScar(speck, 0);
  for (let slot = 0; slot < slots; slot++) {
    speck.addGroup(0, 3, slot);
  }

  return speck;
}

export interface FragmentViewParams {
  /**
   * Whether what draws the pieces fogs every material's light (three.js's new renderer,
   * `Drawer.nodes`): the cut's look then leaves three.js's own fog on (`engine/cutLook.ts`),
   * and a solid's surfaces are made ready on every attribute a piece of it may hold (`expect`).
   * Not unless told.
   */
  fogInLight?: boolean;
}

/**
 * Draws the pieces of cut-up solids. One group per piece, keyed by id, holding its one mesh; the
 * bodies (`lib/fragments.ts`) are the only truth for where they are.
 */
export function createFragmentView(
  scene: THREE.Scene,
  { fogInLight = false }: FragmentViewParams = {},
): FragmentView {
  const entries = new Map<number, Entry>();
  const turn = new THREE.Quaternion();
  // Every piece's cuts, in one material, and its surfaces with their rims, one of each.
  const look = createCutLook({ fogInLight });
  /**
   * The surfaces whose pieces are expected (`expect`): their programs made, or being made. Each
   * with the sets of attributes it is made ready on (`keyOf`): one for today's renderer.
   */
  const expected = new Map<THREE.Material, Set<string>>();
  /** The specks that make those programs, in the scene until each has been drawn once. */
  const specks = new Set<THREE.Mesh>();
  const shown = new Set<THREE.Mesh>();
  /**
   * The specks three.js's new renderer drew, kept though out of the scene: it lets go of what
   * it made for a draw (the shader written from a material, its modules, its pipeline) with the
   * last thing drawn with it, and a speck's geometry gone would be that. Held to the end, a
   * piece's first frame finds it all made.
   */
  const held = new Set<THREE.Mesh>();

  /** Take `gone` out of the scene: specks that have been drawn, or all of them at the end. */
  function clearSpecks(gone: Iterable<THREE.Mesh>) {
    for (const speck of [...gone]) {
      scene.remove(speck);
      if (!held.has(speck)) {
        speck.geometry.dispose();
      }
      specks.delete(speck);
      shown.delete(speck);
    }
  }

  /** Put a piece's meshes where its body is: `alpha` of the way from `from` to `body`. */
  function place(root: THREE.Object3D, { from, body, alpha }: PlaceParams) {
    root.position.set(
      from.position.x + (body.position.x - from.position.x) * alpha,
      from.position.y + (body.position.y - from.position.y) * alpha,
      from.position.z + (body.position.z - from.position.z) * alpha,
    );
    root.quaternion
      .set(from.orientation.x, from.orientation.y, from.orientation.z, from.orientation.w)
      .slerp(
        turn.set(body.orientation.x, body.orientation.y, body.orientation.z, body.orientation.w),
        alpha,
      );
    // At the end of its life it shrinks away.
    root.scale.setScalar(Math.max(0.001, fadeOf(body)));
  }

  function remove(id: number) {
    const entry = entries.get(id);

    if (entry) {
      scene.remove(entry.root);
      entry.part.mesh.geometry.dispose();
      entries.delete(id);
    }
  }

  return {
    solid(id, at) {
      const entry = entries.get(id);

      if (!entry) {
        return null;
      }

      entry.root.position.set(at.position.x, at.position.y, at.position.z);
      entry.root.quaternion.set(
        at.orientation.x,
        at.orientation.y,
        at.orientation.z,
        at.orientation.w,
      );
      entry.root.updateMatrixWorld(true);

      return { root: entry.root, parts: [entry.part] };
    },

    expect(parts) {
      // three.js's new renderer writes a material's shader for each set of attributes it is
      // drawn on, though it makes one pipeline for them all, and a piece of several parts
      // holds what any of them does (`joinParts`): a part's surfaces are made ready on that
      // too, or the first cut through two parts had them written on its own frame. Today's
      // renderer picks its programs otherwise: a surface is made ready once, as it was.
      const everyPart = fogInLight ? attributesOf(parts.map(({ mesh }) => mesh.geometry)) : null;
      for (const { mesh, surfaces } of parts) {
        const own = attributesOf([mesh.geometry]);
        for (const attributes of everyPart ? [own, everyPart] : [own]) {
          const set = everyPart ? keyOf(attributes) : '';
          const fresh = surfaces.filter((surface) => !expected.get(surface)?.has(set));
          if (fresh.length === 0) {
            continue;
          }

          for (const surface of fresh) {
            expected.set(surface, (expected.get(surface) ?? new Set<string>()).add(set));
          }
          // As `add` draws a piece: its surfaces with their rims, then the faces cuts give it.
          const speck = new THREE.Mesh(speckWith(attributes, fresh.length + 1), [
            ...fresh.map((surface) => look.scarred(surface)),
            look.material,
          ]);
          speck.castShadow = true;
          speck.receiveShadow = true;
          // Of no size, so in no view's way: drawn wherever the camera looks.
          speck.frustumCulled = false;
          speck.onAfterRender = (renderer) => {
            shown.add(speck);
            if (drawsLight(renderer)) {
              held.add(speck);
            }
          };
          scene.add(speck);
          specks.add(speck);
        }
      }
    },

    add(id, { geometry, surfaces }, at) {
      remove(id);

      const root = new THREE.Group();
      root.position.set(at.position.x, at.position.y, at.position.z);
      root.quaternion.set(at.orientation.x, at.orientation.y, at.orientation.z, at.orientation.w);

      // Cut without a look (a test's pieces): scarred nowhere.
      addScar(geometry, 0);
      // In slot order: each surface it had, with its rim, then the faces cuts gave it.
      const mesh = new THREE.Mesh(geometry, [
        ...surfaces.map((surface) => look.scarred(surface)),
        look.material,
      ]);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);

      scene.add(root);
      // The beam may look for it before it is next drawn.
      root.updateMatrixWorld(true);
      entries.set(id, { root, part: { mesh, surfaces } });
    },

    sync(previous, current, alpha) {
      // A speck drawn in the last frame has made its programs.
      clearSpecks(shown);
      const before = new Map(previous.bodies.map((body) => [body.id, body]));
      const live = new Set<number>();

      for (const body of current.bodies) {
        const entry = entries.get(body.id);

        if (!entry) {
          continue;
        }

        live.add(body.id);
        place(entry.root, { from: before.get(body.id) ?? body, body, alpha });
      }

      for (const id of entries.keys()) {
        if (!live.has(id)) {
          remove(id);
        }
      }
    },

    triangles() {
      let corners = 0;

      for (const { part } of entries.values()) {
        corners += cornerCount(part.mesh.geometry);
      }

      return corners / 3;
    },

    marks: () => look.marks(),

    advance(seconds) {
      look.advance(seconds);
    },

    dispose() {
      for (const id of entries.keys()) {
        remove(id);
      }
      clearSpecks(specks);
      for (const speck of held) {
        speck.geometry.dispose();
      }
      held.clear();
      look.dispose();
    },
  };
}
