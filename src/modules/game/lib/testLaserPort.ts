import {
  type LaserPort,
  PIECE_KIND,
  type SolidHit,
  type SolidOf,
  type SolidRay,
  type Sliced,
} from '@/modules/game/lib/cuttables';
import { ENEMY } from '@/modules/game/lib/enemies';
import { type CutPiece, type FragmentSpec, FRAGMENTS } from '@/modules/game/lib/fragments';
import type { Cut } from '@/modules/game/lib/laser';
import type { Vec3 } from '@/modules/game/lib/level';
import { rayEntersBox } from '@/modules/game/lib/ray';
import { add, dot, scale, sub, UNTURNED, UP } from '@/modules/game/lib/vec3';

/**
 * A laser port for tests, with no meshes: every solid is a box, never turned. Enough for the step
 * to aim at, trace across, cut and cut again, the same every run.
 */

/** A box about a frame's origin. */
export interface Box {
  min: Vec3;
  max: Vec3;
}

/** A solid as a box: its frame's origin (an enemy's feet, a piece's centre) and the box about it. */
export interface BoxSolid extends Box {
  position: Vec3;
}

/** A piece drawn: the id the step gave it, and where its body started. */
export interface PieceAdded {
  id: number;
  piece: CutPiece;
  at: FragmentSpec;
}

/** What the step asked of the port, in order: the solids each ray could meet, and each cut. */
export interface PortCall {
  kind: 'meet' | 'slice';
  targets: string[];
}

/** The port, and what it has been asked and given. */
export interface BoxLaserPort extends LaserPort<BoxSolid, CutPiece> {
  added: PieceAdded[];
  calls: PortCall[];
}

const AXES = ['x', 'y', 'z'] as const;

type Axis = (typeof AXES)[number];

/** The eight corners of a box, flat: x, y, z, x, y, z… */
function corners(min: Vec3, max: Vec3): number[] {
  return [min.x, max.x].flatMap((x) =>
    [min.y, max.y].flatMap((y) => [min.z, max.z].flatMap((z) => [x, y, z])),
  );
}

/** The piece that is the box from `low` to `high` (in the solid's frame), on `side` of the cut. */
function pieceOf(low: Vec3, high: Vec3, side: 1 | -1): CutPiece {
  const center = scale(add(low, high), 0.5);
  const min = sub(low, center);
  const max = sub(high, center);

  return {
    side,
    center,
    shape: {
      points: corners(min, max),
      min,
      max,
      volume: (max.x - min.x) * (max.y - min.y) * (max.z - min.z),
    },
  };
}

/** `v` with its `axis` set to `value`. */
function withAxis(v: Vec3, axis: Axis, value: number): Vec3 {
  return { ...v, [axis]: value };
}

/**
 * Cut a box along the cut's plane, as straight as a box allows: across the axis the plane faces
 * most, where the plane crosses the box's middle along it. `null` for a graze.
 */
function sliceBox(solid: BoxSolid, cut: Cut): Sliced<CutPiece> | null {
  const axis = AXES.reduce((best, each) =>
    Math.abs(cut.normal[each]) > Math.abs(cut.normal[best]) ? each : best,
  );
  const middle = scale(add(solid.min, solid.max), 0.5);
  // Where the plane crosses the line through the middle along `axis`.
  const off = dot(cut.normal, sub(withAxis(middle, axis, cut.point[axis]), cut.point));
  const at = cut.point[axis] - off / cut.normal[axis];
  const below = pieceOf(solid.min, withAxis(solid.max, axis, at), cut.normal[axis] > 0 ? -1 : 1);
  const above = pieceOf(withAxis(solid.min, axis, at), solid.max, cut.normal[axis] > 0 ? 1 : -1);

  if (Math.min(below.shape.volume, above.shape.volume) < FRAGMENTS.minVolume) {
    return null;
  }

  return {
    position: solid.position,
    orientation: UNTURNED,
    pieces: below.side === 1 ? [below, above] : [above, below],
  };
}

/** Where `ray` first meets one of its boxes, between `near` and `far`. */
function meetBoxes({
  origin,
  direction,
  near,
  far,
  solids,
}: SolidRay<BoxSolid>): SolidHit<BoxSolid> | null {
  let nearest: SolidHit<BoxSolid> | null = null;

  for (const { target, solid } of solids) {
    const box = { min: add(solid.position, solid.min), max: add(solid.position, solid.max) };
    const distance = rayEntersBox(origin, direction, box);

    if (distance !== null && distance >= near && distance <= far) {
      if (!nearest || distance < nearest.distance) {
        nearest = { target, solid, distance, point: add(origin, direction, distance) };
      }
    }
  }

  return nearest;
}

/** An enemy's hit box, about its feet. */
const ENEMY_BOX: Box = {
  min: { x: -ENEMY.width / 2, y: 0, z: -ENEMY.width / 2 },
  max: { x: ENEMY.width / 2, y: ENEMY.height, z: ENEMY.width / 2 },
};

export interface BoxLaserPortParams {
  /** Each kind of thing's box, by its kind, besides an enemy's (its hit box). */
  boxes?: Record<string, Box>;
}

/**
 * A fresh port: enemies are their hit boxes, other kinds the boxes `boxes` gives them, and pieces
 * the boxes round their points, as the port was given them.
 */
export function createBoxLaserPort({ boxes = {} }: BoxLaserPortParams = {}): BoxLaserPort {
  const added: PieceAdded[] = [];
  const calls: PortCall[] = [];
  const kinds: Record<string, Box> = { enemy: ENEMY_BOX, ...boxes };
  const named = (solids: readonly SolidOf<BoxSolid>[]) =>
    solids.map(({ target }) => `${target.kind} ${target.id}`);
  const boxOf = (kind: string, id: number): Box | undefined =>
    kind === PIECE_KIND ? added.find((piece) => piece.id === id)?.piece.shape : kinds[kind];

  return {
    added,
    calls,
    solid({ kind, id }, at) {
      const box = boxOf(kind, id);

      return box ? { position: at.position, min: box.min, max: box.max } : null;
    },
    meet(ray) {
      calls.push({ kind: 'meet', targets: named(ray.solids) });

      return meetBoxes(ray);
    },
    contact: (hit, direction) => ({
      target: hit.target,
      point: sub(hit.point, hit.solid.position),
      direction,
      up: UP,
    }),
    slice(solid, cut) {
      calls.push({ kind: 'slice', targets: [`${cut.target.kind} ${cut.target.id}`] });

      return sliceBox(solid, cut);
    },
    addPiece(id, piece, at) {
      added.push({ id, piece, at });
    },
  };
}
