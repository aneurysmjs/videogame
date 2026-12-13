import * as THREE from 'three';
import {
  type GeometryMeasure,
  measureGeometry,
  sliceGeometry,
} from '@/modules/game/engine/geometrySlicer';
import {
  type CutPiece,
  fadeOf,
  type Fragment,
  type Fragments,
  FRAGMENTS,
  type SolidShape,
} from '@/modules/game/lib/fragments';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Quat } from '@/modules/game/lib/vec3';

/**
 * The three.js side of cutting things up: `sliceSolid` cuts what is on screen into pieces, and
 * `createFragmentView` draws each piece where its rigid body (`lib/fragments.ts`) says it is.
 * Enemies and the pieces of earlier cuts are cut the same way: both are a `Sliceable`.
 */

/** One closed solid of something that can be cut, and what the outside of its pieces is drawn with. */
export interface SolidPart {
  mesh: THREE.Mesh;
  surface: THREE.Material;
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

/** One solid of a piece: its geometry, about the piece's centre of mass. */
export interface PiecePart {
  geometry: THREE.BufferGeometry;
  surface: THREE.Material;
}

/** One side of a cut solid: what the physics needs of it (`CutPiece`), and what to draw. */
export interface SolidPiece extends CutPiece {
  parts: PiecePart[];
}

export interface SlicedSolid {
  /** The frame the pieces are given in: where the solid's root was, and how it was turned. */
  position: Vec3;
  orientation: Quat;
  /** The piece in front of the plane, then the piece behind it. */
  pieces: SolidPiece[];
}

/** Material slots of a piece's geometry: the surface it had, and the faces cuts gave it. */
const SURFACE_SLOT = 0;
const CUT_SLOT = 1;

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

/**
 * A piece's shape for the physics: points on its surface and the box round them. Every corner
 * of the meshes counts once; with more than `MAX_POINTS` of them, the ones that stick out
 * furthest, all the way round.
 */
function shapeOf(parts: readonly PiecePart[], volume: number): SolidShape {
  const corners: THREE.Vector3[] = [];
  const seen = new Set<string>();

  for (const { geometry } of parts) {
    const position = geometry.getAttribute('position');

    for (let i = 0; i < position.count; i++) {
      const corner = new THREE.Vector3().fromBufferAttribute(position, i);
      const key = `${Math.round(corner.x * 1e4)}:${Math.round(corner.y * 1e4)}:${Math.round(corner.z * 1e4)}`;

      if (!seen.has(key)) {
        seen.add(key);
        corners.push(corner);
      }
    }
  }

  const kept =
    corners.length <= MAX_POINTS
      ? corners
      : [
          ...new Set(
            SPREAD.map((direction) =>
              corners.reduce((furthest, corner) =>
                corner.dot(direction) > furthest.dot(direction) ? corner : furthest,
              ),
            ),
          ),
        ];
  const box = new THREE.Box3().setFromPoints(corners);

  return {
    points: kept.flatMap((corner) => [corner.x, corner.y, corner.z]),
    min: { x: box.min.x, y: box.min.y, z: box.min.z },
    max: { x: box.max.x, y: box.max.y, z: box.max.z },
    volume,
  };
}

/** The volume of a side's solids together, and their centre of mass. */
function measureParts(parts: readonly PiecePart[]): GeometryMeasure {
  const center = new THREE.Vector3();
  let volume = 0;

  for (const { geometry } of parts) {
    const measured = measureGeometry(geometry);
    volume += measured.volume;
    center.addScaledVector(measured.center, measured.volume);
  }

  return { volume, center: center.divideScalar(volume) };
}

/** The plane of a cut, through `point` with normal `normal`, in the solid's own frame. */
export interface CutPlane {
  point: Vec3;
  normal: Vec3;
}

/**
 * The stages of a cut, in the order `sliceSolid` runs them: each solid copied into the cut's
 * frame (`copy`) and split (`split`), then each side measured (`measure`), moved about its
 * centre of mass (`recentre`) and given its points for the physics (`points`).
 */
export type CutStage = 'copy' | 'split' | 'measure' | 'recentre' | 'points';

/** Runs one stage of a cut and gives back what it gave: with a clock round it, to time it. */
export type StageTimer = <T>(stage: CutStage, work: () => T) => T;

const UNTIMED: StageTimer = (_stage, work) => work();

export interface SliceSolidOptions {
  /** Less than this on either side is a graze, not a cut. */
  minVolume?: number;
  /** Runs each stage: the cut bench's clock (`engine/cutBench.ts`); the game's runs them as they are. */
  time?: StageTimer;
}

/**
 * Cut what is on screen: every solid of `solid` along the plane through `cut.point` with normal
 * `cut.normal`, both in the solid's own frame. Returns the two pieces, each with its meshes and
 * its shape about its own centre of mass, or `null` when the plane leaves less than `minVolume`
 * on one side: that is a graze, not a cut.
 *
 * The solid itself is left as it was: its geometries are copied, never changed. The pieces'
 * geometries are new, and whoever takes them (`FragmentView.add`) disposes of them.
 */
export function sliceSolid(
  solid: Sliceable,
  cut: CutPlane,
  { minVolume = FRAGMENTS.minVolume, time = UNTIMED }: SliceSolidOptions = {},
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
  const sides: { side: 1 | -1; parts: PiecePart[] }[] = [
    { side: 1, parts: [] },
    { side: -1, parts: [] },
  ];
  const discard = () => {
    for (const { geometry } of sides.flatMap((side) => side.parts)) {
      geometry.dispose();
    }
  };

  for (const { mesh, surface } of solid.parts) {
    // A copy, in the frame.
    const source = time('copy', () => {
      const copy = mesh.geometry
        .clone()
        .applyMatrix4(new THREE.Matrix4().multiplyMatrices(toFrame, mesh.matrixWorld));

      // Drawn with one material, it is all surface, whatever slots its geometry came with (a
      // cylinder's ends, a box's sides). Drawn with a list, it is a piece of an earlier cut, and
      // its slots are already the two used here.
      if (!Array.isArray(mesh.material)) {
        copy.clearGroups();
      }

      return copy;
    });

    const { front, back } = time('split', () =>
      sliceGeometry(source, plane, { capMaterialIndex: CUT_SLOT }),
    );

    for (const [side, piece] of [
      [sides[0], front],
      [sides[1], back],
    ] as const) {
      if (!piece) {
        continue;
      }

      // Two materials are drawn through the slots, so a geometry without any gets one.
      if (piece.groups.length === 0) {
        const count = piece.getIndex()?.count ?? piece.getAttribute('position').count;
        piece.addGroup(0, count, SURFACE_SLOT);
      }

      side.parts.push({ geometry: piece, surface });
    }

    // Where the plane missed this solid, the copy is itself the piece.
    if (front !== source && back !== source) {
      source.dispose();
    }
  }

  const pieces: SolidPiece[] = [];

  for (const { side, parts } of sides) {
    const { volume, center } = time('measure', () => measureParts(parts));

    if (volume < minVolume) {
      discard();
      return null;
    }

    time('recentre', () => {
      for (const { geometry } of parts) {
        geometry.translate(-center.x, -center.y, -center.z);
      }
    });

    pieces.push({
      side,
      center: { x: center.x, y: center.y, z: center.z },
      shape: time('points', () => shapeOf(parts, volume)),
      parts,
    });
  }

  return {
    position: { x: position.x, y: position.y, z: position.z },
    orientation: { x: orientation.x, y: orientation.y, z: orientation.z, w: orientation.w },
    pieces,
  };
}

/** Where a piece is and how it is turned. */
export interface FragmentPlace {
  position: Vec3;
  orientation: Quat;
}

export interface FragmentView {
  /**
   * A piece as something to cut again, put exactly where its body is now (between steps it is
   * drawn a little behind), or `null` if there is no such piece.
   */
  solid(body: Fragment): Sliceable | null;
  /**
   * Start drawing piece `id` with these meshes, at `at` until the next `sync`. The view owns the
   * geometries from here on, and disposes of them when the piece is gone.
   */
  add(id: number, parts: readonly PiecePart[], at: FragmentPlace): void;
  /**
   * Draw the pieces between the last two physics steps (`alpha` 0 = `previous`, 1 = `current`).
   * Pieces no longer in `current` are taken away.
   */
  sync(previous: Fragments, current: Fragments, alpha: number): void;
  /** Triangles held in the pieces drawn: what every cut adds to the scene, for the stats. */
  triangles(): number;
  dispose(): void;
}

/** A face left by the laser: dark, burnt metal that glows when fresh and cools. */
const CUT_FACE = {
  color: '#3a2420',
  glow: '#ff5a1f',
  /** How bright a fresh cut glows, and the seconds it takes to go dark. */
  hot: 2.4,
  coolTime: 2.5,
} as const;

interface Entry {
  root: THREE.Group;
  parts: SolidPart[];
  /** Its own, because each piece cools on its own. */
  cutFace: THREE.MeshStandardMaterial;
}

interface PlaceParams {
  from: Fragment;
  body: Fragment;
  alpha: number;
}

/**
 * Draws the pieces of cut-up solids. One group per piece, keyed by id, holding a mesh for each of
 * its solids; the bodies (`lib/fragments.ts`) are the only truth for where they are.
 */
export function createFragmentView(scene: THREE.Scene): FragmentView {
  const entries = new Map<number, Entry>();
  const turn = new THREE.Quaternion();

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
      for (const { mesh } of entry.parts) {
        mesh.geometry.dispose();
      }
      entry.cutFace.dispose();
      entries.delete(id);
    }
  }

  return {
    solid(body) {
      const entry = entries.get(body.id);

      if (!entry) {
        return null;
      }

      place(entry.root, { from: body, body, alpha: 1 });
      entry.root.updateMatrixWorld(true);

      return { root: entry.root, parts: entry.parts };
    },

    add(id, parts, at) {
      remove(id);

      const cutFace = new THREE.MeshStandardMaterial({
        color: CUT_FACE.color,
        roughness: 0.6,
        metalness: 0.2,
        emissive: CUT_FACE.glow,
        emissiveIntensity: CUT_FACE.hot,
      });
      const root = new THREE.Group();
      root.position.set(at.position.x, at.position.y, at.position.z);
      root.quaternion.set(at.orientation.x, at.orientation.y, at.orientation.z, at.orientation.w);

      const meshes = parts.map(({ geometry, surface }) => {
        // In slot order: the surface it had, then the faces cuts gave it.
        const mesh = new THREE.Mesh(geometry, [surface, cutFace]);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        root.add(mesh);

        return { mesh, surface };
      });

      scene.add(root);
      // The beam may look for it before it is next drawn.
      root.updateMatrixWorld(true);
      entries.set(id, { root, parts: meshes, cutFace });
    },

    sync(previous, current, alpha) {
      const before = new Map(previous.bodies.map((body) => [body.id, body]));
      const live = new Set<number>();

      for (const body of current.bodies) {
        const entry = entries.get(body.id);

        if (!entry) {
          continue;
        }

        live.add(body.id);
        place(entry.root, { from: before.get(body.id) ?? body, body, alpha });

        const heat = Math.max(0, 1 - body.age / CUT_FACE.coolTime);
        entry.cutFace.emissiveIntensity = CUT_FACE.hot * heat * heat;
      }

      for (const id of entries.keys()) {
        if (!live.has(id)) {
          remove(id);
        }
      }
    },

    triangles() {
      let corners = 0;

      for (const { parts } of entries.values()) {
        for (const { mesh } of parts) {
          corners +=
            mesh.geometry.getIndex()?.count ?? mesh.geometry.getAttribute('position').count;
        }
      }

      return corners / 3;
    },

    dispose() {
      for (const id of entries.keys()) {
        remove(id);
      }
    },
  };
}
