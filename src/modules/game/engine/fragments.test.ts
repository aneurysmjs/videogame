import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { CutMarks } from '@/modules/game/engine/cutLook';
import {
  applyMatrix,
  createFragmentView,
  type Sliceable,
  sliceSolid,
  type SlicedSolid,
} from '@/modules/game/engine/fragments';
import { measureGeometry } from '@/modules/game/engine/geometrySlicer';
import { lumpsOf, openEdgesOf } from '@/modules/game/engine/meshChecks';
import { SCAR } from '@/modules/game/engine/scars';
import { legs, TEE, tee } from '@/modules/game/engine/testShapes';
import { PIECE_BUDGET } from '@/modules/game/lib/budgets';
import {
  addFragments,
  bodiesAfterCut,
  type Fragments,
  NO_FRAGMENTS,
  removeFragment,
} from '@/modules/game/lib/fragments';
import { type Cut, facesCut } from '@/modules/game/lib/laser';
import type { Vec3 } from '@/modules/game/lib/level';
import { ZERO } from '@/modules/game/lib/vec3';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const BODY = { radius: 0.4, height: 1 };
const HEAD = 0.3;
const WHOLE = Math.PI * BODY.radius ** 2 * BODY.height + (4 / 3) * Math.PI * HEAD ** 3;

/** A robot of sorts: a body standing on its root with a head above it, somewhere, turned. */
function robot(): Sliceable {
  const root = new THREE.Group();
  const surface = new THREE.MeshStandardMaterial();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(BODY.radius, BODY.radius, BODY.height, 48),
    new THREE.MeshStandardMaterial(),
  );
  body.position.y = BODY.height / 2;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(HEAD, 48, 32),
    new THREE.MeshStandardMaterial(),
  );
  head.position.y = BODY.height + HEAD;
  root.add(body, head);
  root.position.set(3, 0, -2);
  root.rotation.y = 0.7;
  root.updateMatrixWorld(true);

  return {
    root,
    parts: [
      { mesh: body, surfaces: [surface] },
      { mesh: head, surfaces: [surface] },
    ],
  };
}

function volumeOf(piece: SlicedSolid['pieces'][number]): number {
  return measureGeometry(piece.geometry).volume;
}

/** The box round everything drawn under `root`, in the world. */
function worldBox(root: THREE.Object3D): THREE.Box3 {
  root.updateMatrixWorld(true);

  return new THREE.Box3().setFromObject(root, true);
}

describe('sliceSolid', () => {
  it('cuts every solid the plane crosses, and loses nothing', () => {
    // Level, through the body: the head stays whole, on top.
    const sliced = sliceSolid(robot(), { point: vec(0, 0.4, 0), normal: vec(0, 1, 0) });

    expect(sliced?.pieces.map((piece) => piece.side)).toEqual([1, -1]);
    const [top, bottom] = sliced!.pieces;

    // The top of the body and the head, in one mesh.
    expect(top.center.y + top.shape.max.y).toBeCloseTo(BODY.height + 2 * HEAD);
    expect(bottom.center.y + bottom.shape.max.y).toBeCloseTo(0.4);
    // A cylinder of 48 sides is a little less than a round one.
    expect(volumeOf(top) + volumeOf(bottom)).toBeCloseTo(WHOLE, 1);
    expect(volumeOf(bottom)).toBeCloseTo(Math.PI * BODY.radius ** 2 * 0.4, 2);
    expect(top.shape.volume).toBeCloseTo(volumeOf(top));
  });

  it('gives the pieces in the frame of the solid: where it is, and how it is turned', () => {
    const solid = robot();
    const sliced = sliceSolid(solid, { point: vec(0, 0.4, 0), normal: vec(0, 1, 0) })!;

    expect(sliced.position).toEqual(vec(3, 0, -2));
    expect(2 * Math.atan2(sliced.orientation.y, sliced.orientation.w)).toBeCloseTo(0.7);

    const [top, bottom] = sliced.pieces;
    // Each about its own centre of mass, which is where the frame says it is.
    expect(bottom.center.x).toBeCloseTo(0);
    expect(bottom.center.y).toBeCloseTo(0.2);
    expect(bottom.center.z).toBeCloseTo(0);
    expect(top.center.y).toBeGreaterThan(0.4);
    expect(bottom.shape.min.y).toBeCloseTo(-0.2);
    expect(bottom.shape.max.y).toBeCloseTo(0.2);
    expect(measureGeometry(bottom.geometry).center.length()).toBeLessThan(1e-6);
  });

  it('cuts at any angle, through several solids at once', () => {
    // Down the middle on a slant: half a body and most of the head on one side; on the other,
    // half a body, and the back of the head, which touches the body nowhere: a piece of its own.
    const sliced = sliceSolid(robot(), { point: vec(0.05, 0, 0), normal: vec(1, 0.2, 0.3) })!;
    const [front, back, backOfHead] = sliced.pieces;

    expect(sliced.pieces.map((piece) => piece.side)).toEqual([1, -1, -1]);
    expect(front.center.y + front.shape.max.y).toBeCloseTo(BODY.height + 2 * HEAD, 1);
    expect(back.center.y + back.shape.max.y).toBeCloseTo(BODY.height);
    expect(sliced.pieces.reduce((sum, piece) => sum + volumeOf(piece), 0)).toBeCloseTo(WHOLE, 1);
    expect(front.center.x).toBeGreaterThan(back.center.x);
    expect(backOfHead.center.y).toBeGreaterThan(BODY.height);
  });

  it('draws each piece in one mesh: the surface it had, then the faces cuts gave it', () => {
    const sliced = sliceSolid(robot(), { point: vec(0, 0.4, 0), normal: vec(0, 1, 0) })!;
    const [top, bottom] = sliced.pieces;
    const slots = (geometry: THREE.BufferGeometry) =>
      geometry.groups.map((group) => group.materialIndex);

    // A cylinder comes with a slot each for its side and its ends: all surface here. The head,
    // not cut, is in the top's surface with the body's, which it shares.
    expect(slots(bottom.geometry)).toEqual([0, 1]);
    expect(slots(top.geometry)).toEqual([0, 1]);
    expect(top.surfaces).toHaveLength(1);
    expect(top.surfaces).toEqual(bottom.surfaces);
  });

  it('keeps a small number of points for the physics, all the way round the piece', () => {
    const sliced = sliceSolid(robot(), { point: vec(0, 0.4, 0), normal: vec(0, 1, 0) })!;
    const { points, min, max } = sliced.pieces[0].shape;

    expect(points.length / 3).toBeGreaterThan(8);
    expect(points.length / 3).toBeLessThanOrEqual(72);

    const reach = {
      min: vec(Infinity, Infinity, Infinity),
      max: vec(-Infinity, -Infinity, -Infinity),
    };
    for (let i = 0; i < points.length; i += 3) {
      reach.min = vec(
        Math.min(reach.min.x, points[i]),
        Math.min(reach.min.y, points[i + 1]),
        Math.min(reach.min.z, points[i + 2]),
      );
      reach.max = vec(
        Math.max(reach.max.x, points[i]),
        Math.max(reach.max.y, points[i + 1]),
        Math.max(reach.max.z, points[i + 2]),
      );
    }
    // The points kept reach nearly as far as the piece does, every way.
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(reach.min[axis]).toBeLessThan(min[axis] + 0.05);
      expect(reach.max[axis]).toBeGreaterThan(max[axis] - 0.05);
    }
  });

  it('is no cut when the plane only grazes the solid, or misses it', () => {
    expect(sliceSolid(robot(), { point: vec(0, 1.59, 0), normal: vec(0, 1, 0) })).toBeNull();
    expect(sliceSolid(robot(), { point: vec(0, 5, 0), normal: vec(0, 1, 0) })).toBeNull();
  });

  it('leaves the solid as it was', () => {
    const solid = robot();
    const [body] = solid.parts;
    const before = body.mesh.geometry.getAttribute('position').array.slice();

    sliceSolid(solid, { point: vec(0, 0.4, 0), normal: vec(0.3, 1, 0) });

    expect(body.mesh.geometry.getAttribute('position').array).toEqual(before);
    expect(body.mesh.geometry.groups).toHaveLength(3);
  });
});

/** Two legs under a pair of hips (`legs()`), one closed mesh, standing at the origin. */
function arch(): Sliceable {
  const root = new THREE.Group();
  const surface = new THREE.MeshStandardMaterial();
  const mesh = new THREE.Mesh(legs(), surface);
  root.add(mesh);
  root.updateMatrixWorld(true);

  return { root, parts: [{ mesh, surfaces: [surface] }] };
}

/** Level through the legs, half way up them. */
const AT_THE_KNEES = { point: vec(0, 0.5, 0), normal: vec(0, 1, 0) };

/** The T standing at the origin (`tee()`): one closed mesh. */
function standingTee(): Sliceable {
  const root = new THREE.Group();
  const surface = new THREE.MeshStandardMaterial();
  const mesh = new THREE.Mesh(tee(), surface);
  root.add(mesh);
  root.updateMatrixWorld(true);

  return { root, parts: [{ mesh, surfaces: [surface] }] };
}

/**
 * A line across the T, seen from the front: up through its right arm and down through its trunk,
 * with air between. A stroke of the beam along it, from height `from` to height `to`, straight
 * into the T, is the cut it makes (in the T's frame, which is the world's).
 */
function strokeAcrossTee(from: number, to: number): Cut {
  // Through (1.1, 2.3) on the arm and (0, 1) on the trunk.
  const along = new THREE.Vector3(1.1, 1.3, 0).normalize();
  const at = (height: number) => vec(1.1 + ((height - 2.3) * 1.1) / 1.3, height, 0.25);
  const direction = vec(0, 0, -1);
  const normal = new THREE.Vector3(direction.x, direction.y, direction.z).cross(along);

  return {
    target: { kind: 'enemy', id: 1 },
    point: at(to),
    normal: vec(normal.x, normal.y, normal.z),
    direction,
    sweep: vec(along.x, along.y, along.z),
    from: at(from),
  };
}

/** `cut` made as the game makes it: through the faces the beam went across. */
function asTheGameCuts(cut: Cut) {
  return { ...cut, through: (faces: Parameters<typeof facesCut>[1]) => facesCut(cut, faces) };
}

describe('sliceSolid, lump by lump', () => {
  it('gives each separate lump a piece of its own (F1: a shin a piece)', () => {
    const sliced = sliceSolid(arch(), AT_THE_KNEES)!;
    const [above, ...below] = sliced.pieces;

    // Two shins, with air between them, under the rest.
    expect(sliced.pieces.map((piece) => piece.side)).toEqual([1, -1, -1]);
    expect(above.center.y).toBeGreaterThan(AT_THE_KNEES.point.y);
    for (const shin of below) {
      expect(shin.center.y).toBeLessThan(AT_THE_KNEES.point.y);
      expect(shin.shape.volume).toBeCloseTo(0.6 * 0.5 * 0.5);
    }
    expect(below[0].center.x * below[1].center.x).toBeLessThan(0);
    for (const { geometry } of sliced.pieces) {
      expect(lumpsOf(geometry)).toBe(1);
    }
  });

  it('cuts only as far as the beam went: a stroke across one arm leaves the trunk whole (R2)', () => {
    const whole = measureGeometry(tee()).volume;
    const sliced = sliceSolid(standingTee(), asTheGameCuts(strokeAcrossTee(2.02, 2.58)))!;
    const [end, rest] = sliced.pieces;

    // The end of the arm off, in front of the plane, and the rest one piece on both sides of it:
    // the foot of the trunk held to it across the face the beam never reached.
    expect(sliced.pieces.map((piece) => piece.side)).toEqual([1, 0]);
    expect(end.center.x).toBeGreaterThan(1);
    expect(end.center.y).toBeGreaterThan(TEE.height);
    expect(rest.shape.min.y + rest.center.y).toBeCloseTo(0);
    expect(rest.shape.volume + end.shape.volume).toBeCloseTo(whole, 6);
    for (const { geometry } of sliced.pieces) {
      expect(lumpsOf(geometry)).toBe(1);
      expect(openEdgesOf(geometry)).toBe(0);
    }
  });

  it('still cuts the trunk in two when the beam swept right across it', () => {
    const sliced = sliceSolid(standingTee(), asTheGameCuts(strokeAcrossTee(0.66, 2.58)))!;

    // The end of the arm and the foot of the trunk in front of the plane, and the rest.
    expect(sliced.pieces.map((piece) => piece.side)).toEqual([1, 1, -1]);
    const foot = sliced.pieces.find((piece) => piece.center.x < 0.3 && piece.center.y < 1);
    expect(foot?.side).toBe(1);
  });

  it('gathers a piece on both sides of the plane into one mesh, its slots kept', () => {
    // The slant across the T: the rest of it is on both sides of the plane.
    const slant = sliceSolid(standingTee(), asTheGameCuts(strokeAcrossTee(2.02, 2.58)))!;

    expect(slant.pieces.map(({ geometry }) => lumpsOf(geometry))).toEqual([1, 1]);
    const slots = slant.pieces[1].geometry.groups.map((group) => group.materialIndex);
    expect(slots).toEqual([0, 1]);
  });

  it('calls a lump too small to keep a crumb, and is no cut when it leaves only one piece', () => {
    // On a slant through the legs: the left shin off, and a sliver of the right one, a litre.
    const slant = sliceSolid(arch(), { point: vec(-0.7, 0.5, 0), normal: vec(0.5, 1.2, 0) })!;

    expect(slant.pieces.map((piece) => piece.side)).toEqual([1, -1, -1]);
    expect(slant.pieces.map((piece) => piece.crumb)).toEqual([false, false, true]);
    expect(slant.pieces[2].shape.volume).toBeLessThan(0.003);

    // Just over the floor: two slivers of 1.5 litres under the rest.
    const low = { point: vec(0, 0.005, 0), normal: vec(0, 1, 0) };
    expect(sliceSolid(arch(), low)).toBeNull();
    expect(sliceSolid(arch(), low, { minVolume: 0.001 })?.pieces).toHaveLength(3);
  });
});

/** A cut face for the tests, and the marks a cut makes with it: at 7 s, the face as index 5. */
const RED_CUT = { color: '#331111', glow: '#ff2200' };
const MARKS: CutMarks = { now: 7, faceOf: (face) => (face === RED_CUT ? 5 : 0) };

/** A box a metre a side at the origin, showing `RED_CUT` where it is cut. */
function redBox(): Sliceable {
  const root = new THREE.Group();
  const surface = new THREE.MeshStandardMaterial();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), surface));
  root.updateMatrixWorld(true);

  return {
    root,
    parts: [{ mesh: root.children[0] as THREE.Mesh, surfaces: [surface], face: RED_CUT }],
  };
}

/** Every vertex of a piece's part: where it is in the solid's frame, its scar, and if it is cut. */
interface MarkedVertex {
  at: THREE.Vector3;
  distance: number;
  time: number;
  face: number;
  /** A corner of a face a cut closed. */
  cut: boolean;
}

function markedVertices(piece: SlicedSolid['pieces'][number]): MarkedVertex[] {
  return [piece].flatMap(({ geometry }) => {
    const places = geometry.getAttribute('position');
    const scar = geometry.getAttribute(SCAR.attribute);
    const index = geometry.getIndex()!;
    const cut = new Set<number>();
    for (const group of geometry.groups.filter(({ materialIndex }) => materialIndex === 1)) {
      for (let at = group.start; at < group.start + group.count; at++) {
        cut.add(index.getX(at));
      }
    }

    return Array.from({ length: places.count }, (_, vertex) => ({
      at: new THREE.Vector3()
        .fromBufferAttribute(places, vertex)
        .add(piece.center as THREE.Vector3),
      distance: scar.getX(vertex),
      time: scar.getY(vertex),
      face: scar.getZ(vertex),
      cut: cut.has(vertex),
    }));
  });
}

describe('sliceSolid, marking the cut (R3)', () => {
  it('marks the faces it cut at 0 as of now, and the surface by how far it is off them', () => {
    const plane = { point: vec(0, 0.1, 0), normal: vec(0, 1, 0) };
    const sliced = sliceSolid(redBox(), plane, { marks: MARKS })!;
    const vertices = sliced.pieces.flatMap(markedVertices);

    expect(vertices.filter(({ cut }) => cut).length).toBeGreaterThan(0);
    for (const { at, distance, time, face, cut } of vertices) {
      const off = Math.abs(at.y - 0.1);

      // Its own face everywhere, carried into the faces the cut closed.
      expect(face).toBe(5);
      if (cut) {
        expect([distance, time]).toEqual([0, 7]);
      } else if (off < SCAR.reach) {
        expect(distance).toBeCloseTo(off, 6);
        expect(time).toBe(7);
      } else {
        // Out of the rim's reach: its true distance, for the triangles reaching into the rim, or
        // no cut near at all.
        expect([off, SCAR.none]).toContainEqual(expect.closeTo(distance, 6));
      }
    }
    expect(vertices.some(({ distance }) => distance === SCAR.none)).toBe(true);
  });

  it('marks no rim where the plane crossed the trunk but the beam did not go (R2)', () => {
    const sliced = sliceSolid(standingTee(), asTheGameCuts(strokeAcrossTee(2.02, 2.58)), {
      marks: MARKS,
    })!;
    const [end, rest] = sliced.pieces.map(markedVertices);
    const trunk = rest.filter(({ at }) => Math.abs(at.x) <= TEE.trunk + 1e-6);
    const stump = rest.filter(({ at, cut }) => at.x > TEE.trunk + 0.1 && !cut);

    // The trunk the plane runs through shows no rim: nothing on it is within the rim's reach of
    // a cut (the corners where it meets the arm are as far from the stump as they are).
    expect(trunk.length).toBeGreaterThan(0);
    expect(Math.min(...trunk.map(({ distance }) => distance))).toBeGreaterThan(0.4);
    // Where the arm came off, on both pieces, the surface is scarred up to the cut.
    for (const side of [end, stump]) {
      expect(side.some(({ distance, cut }) => distance === 0 && !cut)).toBe(true);
    }
  });
});

describe('sliceSolid, how a piece turns (R8)', () => {
  it('gives each piece the moment of inertia its mesh has, about its own centre', () => {
    const sliced = sliceSolid(redBox(), { point: vec(0, 0.1, 0), normal: vec(0, 1, 0) })!;
    const [top, bottom] = sliced.pieces;

    // Boxes a metre square, 0.4 and 0.6 tall: a box's moments, and nothing across them.
    for (const [piece, height] of [
      [top, 0.4],
      [bottom, 0.6],
    ] as const) {
      const volume = height;
      const { inertia } = piece.shape;
      expect(inertia!.xx).toBeCloseTo((volume * (height ** 2 + 1)) / 12, 6);
      expect(inertia!.yy).toBeCloseTo((volume * 2) / 12, 6);
      expect(inertia!.zz).toBeCloseTo((volume * (1 + height ** 2)) / 12, 6);
      expect([inertia!.xy, inertia!.yz, inertia!.zx].map(Math.abs)).toEqual([
        expect.closeTo(0, 6),
        expect.closeTo(0, 6),
        expect.closeTo(0, 6),
      ]);
    }
  });

  it('knows a long piece lying across its frame turns most easily about its length', () => {
    // A rod 2 m long and 0.2 m thick, along (1, 1, 0) in its root's frame, its end cut off.
    const root = new THREE.Group();
    const surface = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 0.2, 0.2), surface);
    mesh.rotation.z = Math.PI / 4;
    root.add(mesh);
    root.updateMatrixWorld(true);
    const sliced = sliceSolid(
      { root, parts: [{ mesh, surfaces: [surface] }] },
      { point: vec(0.6, 0.6, 0), normal: vec(1, 1, 0.2) },
    )!;
    const { inertia } = sliced.pieces.find((piece) => piece.side === -1)!.shape;
    const { xx, yy, zz, xy, yz, zx } = inertia!;
    const along = new THREE.Vector3(1, 1, 0).normalize();
    const turned = new THREE.Vector3(
      xx * along.x + xy * along.y + zx * along.z,
      xy * along.x + yy * along.y + yz * along.z,
      zx * along.x + yz * along.y + zz * along.z,
    );

    // Its length is an axis it turns about of its own accord (the tensor keeps it in line), and
    // the easiest by far.
    expect(turned.clone().normalize().dot(along)).toBeGreaterThan(0.999);
    expect(turned.length()).toBeLessThan(zz / 20);
  });
});

describe('sliceSolid, the outline of a cut (R5)', () => {
  it('gives the edge of the faces it went through, and of no other', () => {
    const arm = sliceSolid(standingTee(), asTheGameCuts(strokeAcrossTee(2.02, 2.58)))!;
    const across = sliceSolid(standingTee(), strokeAcrossTee(2.02, 2.58))!;
    const xs = (sliced: SlicedSolid) =>
      sliced.outline.flatMap((ring) => Array.from(ring).filter((_, at) => at % 3 === 0));

    // Across the arm: its edge there alone, not the trunk's the plane crossed.
    expect(arm.outline).toHaveLength(1);
    expect(Math.min(...xs(arm))).toBeGreaterThan(TEE.trunk + 0.5);
    // Through every face of the plane: the trunk's edge too.
    expect(across.outline).toHaveLength(2);
    expect(Math.min(...xs(across))).toBeLessThan(TEE.trunk);
  });
});

describe('sliceSolid, as it cuts today', () => {
  /**
   * The record phase 1 of the slicer's plan is held to: what the physics is given of each piece
   * (its centre, volume, box and points), to the millionth. Change it (`vitest -u`) only for a
   * change meant to change them.
   */
  it.each([
    ['the robot, on a slant', robot, { point: vec(0.05, 0.3, 0), normal: vec(0.3, 1, 0.2) }],
    ['the legs, at the knees', arch, AT_THE_KNEES],
  ] as const)('gives the physics the pieces of %s as recorded', (_name, make, cut) => {
    const round = (value: number) => Number(value.toFixed(6));
    const sliced = sliceSolid(make(), cut)!;

    expect(
      sliced.pieces.map(({ side, center, shape }) => ({
        side,
        center: [center.x, center.y, center.z].map(round),
        volume: round(shape.volume),
        min: [shape.min.x, shape.min.y, shape.min.z].map(round),
        max: [shape.max.x, shape.max.y, shape.max.z].map(round),
        points: shape.points.map(round).join(' '),
      })),
    ).toMatchSnapshot();
  });
});

describe('createFragmentView', () => {
  /** Cut a robot and hand its pieces to a view, as the game does. */
  function cutUp() {
    const scene = new THREE.Scene();
    const view = createFragmentView(scene);
    const solid = robot();
    const cut = {
      point: vec(0, 0.4, 0),
      normal: vec(0, 1, 0),
      direction: vec(0, 0, -1),
      sweep: ZERO,
    };
    const sliced = sliceSolid(solid, cut)!;
    const specs = bodiesAfterCut(
      {
        position: sliced.position,
        orientation: sliced.orientation,
        velocity: ZERO,
        spin: ZERO,
        cuts: [],
      },
      cut,
      sliced.pieces,
    );
    const added = addFragments(NO_FRAGMENTS, specs);
    added.ids.forEach((id, index) => view.add(id, sliced.pieces[index], specs[index]));

    return { scene, view, solid, fragments: added.state };
  }

  it('puts the pieces exactly where the solid was', () => {
    const { scene, solid } = cutUp();

    const pieces = worldBox(scene);
    const whole = worldBox(solid.root);

    expect(pieces.min.distanceTo(whole.min)).toBeLessThan(1e-4);
    expect(pieces.max.distanceTo(whole.max)).toBeLessThan(1e-4);
  });

  it('gives a piece back as something to cut again', () => {
    const { view, fragments } = cutUp();
    const [top] = fragments.bodies;
    const before = top.shape.volume;
    const again = sliceSolid(view.solid(top.id, top)!, { point: ZERO, normal: vec(1, 0, 0) })!;

    expect(again.pieces).toHaveLength(2);
    expect(volumeOf(again.pieces[0]) + volumeOf(again.pieces[1])).toBeCloseTo(before, 4);
    // Faces from both cuts share the one slot.
    expect(again.pieces[0].geometry.groups.map((group) => group.materialIndex)).toEqual([0, 1]);
  });

  it('follows the bodies, between the last two steps', () => {
    const { scene, view, fragments } = cutUp();
    const moved: Fragments = {
      ...fragments,
      bodies: fragments.bodies.map((body) => ({
        ...body,
        position: { ...body.position, y: body.position.y + 2 },
      })),
    };

    view.sync(fragments, moved, 0.5);

    const [first] = scene.children;
    expect(first.position.y).toBeCloseTo(fragments.bodies[0].position.y + 1);
  });

  it('draws every cut face with one material, however many pieces and kinds (R3)', () => {
    const scene = new THREE.Scene();
    const view = createFragmentView(scene);
    const cuts = [
      sliceSolid(robot(), { point: vec(0, 0.4, 0), normal: vec(0, 1, 0) }, { marks: MARKS })!,
      sliceSolid(redBox(), { point: vec(0, 0.1, 0), normal: vec(1, 1, 0) }, { marks: MARKS })!,
    ];
    let id = 0;
    for (const sliced of cuts) {
      for (const piece of sliced.pieces) {
        view.add((id += 1), piece, sliced);
      }
    }
    const drawn: THREE.Mesh[] = [];
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        drawn.push(object);
      }
    });
    const slot = (at: number) => new Set(drawn.map((mesh) => [mesh.material].flat()[at]));

    expect(id).toBeGreaterThan(3);
    expect(slot(1).size).toBe(1);
    // Each surface once, with its rim: the robot's parts share one, the box has its own.
    expect(slot(0).size).toBe(2);
  });

  it('counts the triangles its pieces hold', () => {
    const { view, fragments } = cutUp();
    const sliced = sliceSolid(robot(), { point: vec(0, 0.4, 0), normal: vec(0, 1, 0) })!;
    const held = sliced.pieces.reduce(
      (sum, { geometry }) => sum + (geometry.getIndex()?.count ?? 0) / 3,
      0,
    );

    expect(view.triangles()).toBe(held);
    view.sync(fragments, NO_FRAGMENTS, 1);
    expect(view.triangles()).toBe(0);
  });

  it('takes away the pieces that are gone, and everything on dispose', () => {
    const { scene, view, fragments } = cutUp();
    const less = removeFragment(fragments, fragments.bodies[0].id);

    expect(scene.children).toHaveLength(2);
    view.sync(fragments, less, 1);
    expect(scene.children).toHaveLength(1);
    expect(view.solid(fragments.bodies[0].id, fragments.bodies[0])).toBeNull();

    view.dispose();
    expect(scene.children).toHaveLength(0);
  });

  /** The meshes straight under the scene: the specks a view made ready with. */
  function specksIn(scene: THREE.Scene): THREE.Mesh[] {
    return scene.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
  }

  it('is made ready for a solid by a speck drawn as its pieces will be', () => {
    const scene = new THREE.Scene();
    const view = createFragmentView(scene);
    const solid = robot();
    const [body] = solid.parts;
    const materials = (mesh: THREE.Mesh) => [mesh.material].flat();
    // As a model with a normal map has them: three.js draws its pieces with another program.
    body.mesh.geometry.computeTangents();

    view.expect(solid.parts);

    // One speck for both parts: they share their surface.
    const [speck, ...others] = specksIn(scene);
    expect(others).toHaveLength(0);
    // Everything the solid's geometry holds, and the scar a piece carries.
    expect(new Set(Object.keys(speck.geometry.attributes))).toEqual(
      new Set([...Object.keys(body.mesh.geometry.attributes), SCAR.attribute]),
    );
    expect(speck.geometry.getAttribute('tangent').itemSize).toBe(4);
    // Of no size: nothing of it is seen, and it is drawn wherever the camera looks.
    expect(new THREE.Box3().setFromObject(speck).getSize(new THREE.Vector3()).length()).toBe(0);
    expect(speck.frustumCulled).toBe(false);
    expect([speck.castShadow, speck.receiveShadow]).toEqual([true, true]);

    // The materials a piece of it is drawn with, slot for slot: its surface's rim, then the cut's.
    const sliced = sliceSolid(solid, { point: vec(0, 0.4, 0), normal: vec(0, 1, 0) })!;
    view.add(1, sliced.pieces[0], sliced);
    const piece = scene.children.at(-1)!.children[0] as THREE.Mesh;
    expect(materials(speck)).toHaveLength(2);
    materials(speck).forEach((material, slot) => expect(material).toBe(materials(piece)[slot]));
    expect(materials(speck)[0]).not.toBe(body.surfaces[0]);
    expect(speck.geometry.groups.map(({ materialIndex }) => materialIndex)).toEqual([0, 1]);
    view.dispose();
  });

  it('keeps a speck until it has been drawn once, and makes one a surface', () => {
    const scene = new THREE.Scene();
    const view = createFragmentView(scene);
    const { parts } = robot();
    const draw = (speck: THREE.Mesh) =>
      speck.onAfterRender(null!, scene, null!, speck.geometry, null!, null!);

    view.expect(parts);
    const [speck] = specksIn(scene);

    // Not drawn yet (the picture may not have been since): it stays.
    view.sync(NO_FRAGMENTS, NO_FRAGMENTS, 1);
    expect(specksIn(scene)).toEqual([speck]);

    // Drawn: its programs are made, and the next frame has no use for it.
    draw(speck);
    view.sync(NO_FRAGMENTS, NO_FRAGMENTS, 1);
    expect(specksIn(scene)).toHaveLength(0);

    // Its surface is ready: the next enemy of its type asks for nothing.
    view.expect(robot().parts.map((part) => ({ ...part, surfaces: parts[0].surfaces })));
    expect(specksIn(scene)).toHaveLength(0);

    // Another surface is another speck, with only what is new.
    const glow = new THREE.MeshBasicMaterial();
    view.expect([{ mesh: parts[0].mesh, surfaces: [parts[0].surfaces[0], glow] }]);
    const [second] = specksIn(scene);
    expect([second.material].flat()).toHaveLength(2);
    view.dispose();
  });

  it('leaves the bones’ weights out of a speck: a piece is cut from the body as posed', () => {
    const scene = new THREE.Scene();
    const view = createFragmentView(scene);
    const { parts } = robot();
    const corners = parts[0].mesh.geometry.getAttribute('position').count;
    for (const name of ['skinIndex', 'skinWeight']) {
      parts[0].mesh.geometry.setAttribute(
        name,
        new THREE.BufferAttribute(new Float32Array(corners * 4), 4),
      );
    }

    view.expect(parts);

    expect(Object.keys(specksIn(scene)[0].geometry.attributes).sort()).toEqual(
      ['normal', 'position', SCAR.attribute, 'uv'].sort(),
    );
    view.dispose();
  });

  /** What each speck in `scene` holds, but the scar: the names in order, a speck a line. */
  function heldBy(scene: THREE.Scene): string[] {
    return specksIn(scene).map((speck) =>
      Object.keys(speck.geometry.attributes)
        .filter((name) => name !== SCAR.attribute)
        .sort()
        .join(' '),
    );
  }

  it('on three.js’s new renderer, makes a surface ready on what each part holds and on what a piece of them all holds', () => {
    const scene = new THREE.Scene();
    const view = createFragmentView(scene, { fogInLight: true });
    const solid = robot();
    const [body] = solid.parts;
    // The body has tangents and the head none: a piece of both holds them (`joinParts`).
    body.mesh.geometry.computeTangents();

    view.expect(solid.parts);

    // Their one surface twice: as the head alone is drawn, and as the body or both are.
    expect(heldBy(scene).sort()).toEqual(['normal position tangent uv', 'normal position uv']);
    const [first, second] = specksIn(scene).map((speck) => [speck.material].flat());
    expect(first).toEqual(second);
    // The same solid again asks for nothing.
    view.expect(robot().parts.map((part, index) => ({ ...solid.parts[index], mesh: part.mesh })));
    expect(specksIn(scene)).toHaveLength(2);
    view.dispose();
  });

  it('on three.js’s new renderer, makes a surface ready again when it comes with parts that hold more', () => {
    const scene = new THREE.Scene();
    const view = createFragmentView(scene, { fogInLight: true });
    // A weapon's surface, first carried by a body drawn from boxes, then by a model with tangents.
    const [weapon, plain] = robot().parts;
    const [model] = robot().parts;
    model.mesh.geometry.computeTangents();
    const skin = new THREE.MeshStandardMaterial();

    view.expect([weapon, plain]);
    expect(heldBy(scene)).toEqual(['normal position uv']);

    view.expect([weapon, { mesh: model.mesh, surfaces: [skin] }]);

    // The weapon's surface on what a piece of it and the model holds, and the model's own.
    expect(heldBy(scene).slice(1)).toEqual([
      'normal position tangent uv',
      'normal position tangent uv',
    ]);
    const [, again, own] = specksIn(scene).map((speck) => [speck.material].flat());
    expect(again).toHaveLength(2);
    expect(own).toHaveLength(2);
    expect(again[0]).not.toBe(own[0]);
    view.dispose();
  });

  it('on today’s renderer, makes a surface ready once, whatever its parts hold', () => {
    const scene = new THREE.Scene();
    const view = createFragmentView(scene);
    const [weapon, plain] = robot().parts;
    const [model] = robot().parts;
    model.mesh.geometry.computeTangents();

    view.expect([weapon, plain]);
    view.expect([weapon, { mesh: model.mesh, surfaces: weapon.surfaces }]);

    expect(heldBy(scene)).toEqual(['normal position uv']);
    view.dispose();
  });

  it('takes its specks away on dispose, drawn or not', () => {
    const scene = new THREE.Scene();
    const view = createFragmentView(scene);
    view.expect(robot().parts);
    const [speck] = specksIn(scene);
    let disposed = false;
    speck.geometry.addEventListener('dispose', () => {
      disposed = true;
    });

    view.dispose();

    expect(scene.children).toHaveLength(0);
    expect(disposed).toBe(true);
  });
});

/**
 * A soldier of sorts: the robot, holding a rifle drawn from boxes against its chest, as the game
 * draws one: five solid parts in one surface and a glowing sight in another.
 */
function soldier(metal: THREE.Material, glow: THREE.Material): Sliceable {
  const { root, parts } = robot();
  const rifle = [
    [0.08, 0.1, 0.3, 0.45],
    [0.06, 0.12, 0.25, 0.7],
    [0.05, 0.15, 0.08, 0.6],
    [0.04, 0.04, 0.4, 1.0],
    [0.06, 0.08, 0.2, 0.85],
    [0.02, 0.02, 0.2, 0.7],
  ].map(([width, height, depth, z], index) => {
    const sight = index === 5;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), sight ? glow : metal);
    mesh.position.set(0, sight ? 0.79 : 0.7, z);
    return { mesh, surfaces: [sight ? glow : metal] };
  });
  // In its frame, as the body and head are.
  for (const { mesh } of rifle) {
    root.add(mesh);
  }
  root.updateMatrixWorld(true);

  return { root, parts: [...parts, ...rifle] };
}

/**
 * Draw calls a scene takes, as three counts them: one a group drawn, and where the renderer draws
 * shadows, again for each that casts one.
 */
function drawCallsOf(scene: THREE.Scene, shadows: boolean): number {
  let calls = 0;

  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      const drawn = Array.isArray(object.material)
        ? object.geometry.groups.filter(({ materialIndex = 0 }) => object.material[materialIndex])
            .length
        : 1;
      calls += drawn * (shadows && object.castShadow ? 2 : 1);
    }
  });

  return calls;
}

describe('createFragmentView, on a phone (phase 6)', () => {
  /** Forty pieces of soldiers cut every way, drawn by a view. */
  function fortyPieces() {
    const scene = new THREE.Scene();
    const view = createFragmentView(scene);
    const metal = new THREE.MeshStandardMaterial();
    const glow = new THREE.MeshBasicMaterial();
    let id = 0;

    for (let cut = 0; id < 40; cut++) {
      const turn = cut * 0.7;
      const sliced = sliceSolid(soldier(metal, glow), {
        point: vec(0, 0.3 + (cut % 5) * 0.12, 0),
        normal: vec(Math.sin(turn), Math.cos(turn), 0.3),
      });
      for (const piece of (sliced?.pieces ?? []).slice(0, 40 - id)) {
        view.add((id += 1), piece, sliced!);
      }
    }

    return scene;
  }

  it('draws each piece in one mesh, one draw call a material, in the budget with 40 of them', () => {
    const pieces = fortyPieces();
    const meshes: THREE.Mesh[] = [];
    pieces.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        meshes.push(object);
      }
    });

    expect(meshes).toHaveLength(40);
    // The low tier draws no shadows (`Quality.shadows`, `lib/quality.ts`).
    expect(drawCallsOf(pieces, false)).toBeLessThanOrEqual(PIECE_BUDGET.drawCalls);
    // Elsewhere each is drawn again for its shadow.
    expect(drawCallsOf(pieces, true)).toBe(2 * drawCallsOf(pieces, false));
  });
});

describe('applyMatrix', () => {
  /** A sphere with every attribute a model's mesh has, and its bounds worked out. */
  const shaded = () => {
    const geometry = new THREE.SphereGeometry(0.7, 16, 12);
    geometry.computeTangents();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  };
  const MATRICES = {
    'turned, scaled and moved': new THREE.Matrix4().compose(
      new THREE.Vector3(0.4, -1.2, 2.5),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -1.1, 0.7)),
      new THREE.Vector3(1.3, 0.8, 1.1),
    ),
    'moved, as a piece is recentred': new THREE.Matrix4().makeTranslation(-0.31, 0.07, -1.9),
  };

  for (const [name, matrix] of Object.entries(MATRICES)) {
    it(`does what three's applyMatrix4 does, to the last bit: ${name}`, () => {
      const ours = shaded();
      const three = shaded().applyMatrix4(matrix);
      applyMatrix(ours, matrix);

      for (const attribute of ['position', 'normal', 'tangent', 'uv']) {
        expect(ours.getAttribute(attribute).array).toEqual(three.getAttribute(attribute).array);
      }
      expect(ours.boundingBox).toEqual(three.boundingBox);
      expect(ours.boundingSphere).toEqual(three.boundingSphere);
    });
  }

  it('leaves what is not plain 32-bit floats to three', () => {
    const packed = () => {
      const geometry = new THREE.BoxGeometry(1, 1.5, 2);
      const places = geometry.getAttribute('position');
      geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(
          Int16Array.from(places.array, (value) => Math.round(value * 32_767)),
          3,
          true,
        ),
      );
      return geometry;
    };
    const ours = packed();
    const three = packed().applyMatrix4(MATRICES['turned, scaled and moved']);
    applyMatrix(ours, MATRICES['turned, scaled and moved']);

    expect(ours.getAttribute('position').array).toEqual(three.getAttribute('position').array);
    expect(ours.getAttribute('normal').array).toEqual(three.getAttribute('normal').array);
  });
});
