import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  applyMatrix,
  createFragmentView,
  type Sliceable,
  sliceSolid,
  type SlicedSolid,
} from '@/modules/game/engine/fragments';
import { measureGeometry } from '@/modules/game/engine/geometrySlicer';
import { lumpsOf } from '@/modules/game/engine/meshChecks';
import { legs } from '@/modules/game/engine/testShapes';
import {
  addFragments,
  bodiesAfterCut,
  type Fragments,
  NO_FRAGMENTS,
  removeFragment,
} from '@/modules/game/lib/fragments';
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
      { mesh: body, surface },
      { mesh: head, surface },
    ],
  };
}

function volumeOf(piece: SlicedSolid['pieces'][number]): number {
  return piece.parts.reduce((sum, part) => sum + measureGeometry(part.geometry).volume, 0);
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

    expect(top.parts).toHaveLength(2);
    expect(bottom.parts).toHaveLength(1);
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
    for (const { geometry } of bottom.parts) {
      const { center } = measureGeometry(geometry);
      expect(center.length()).toBeLessThan(1e-6);
    }
  });

  it('cuts at any angle, through several solids at once', () => {
    // Straight down the middle: half a body and half a head on each side.
    const sliced = sliceSolid(robot(), { point: vec(0.05, 0, 0), normal: vec(1, 0.2, 0.3) })!;
    const [front, back] = sliced.pieces;

    expect(front.parts).toHaveLength(2);
    expect(back.parts).toHaveLength(2);
    expect(volumeOf(front) + volumeOf(back)).toBeCloseTo(WHOLE, 1);
    expect(front.center.x).toBeGreaterThan(back.center.x);
  });

  it('draws the pieces with two materials: the surface it had, and the cut', () => {
    const sliced = sliceSolid(robot(), { point: vec(0, 0.4, 0), normal: vec(0, 1, 0) })!;
    const [top, bottom] = sliced.pieces;
    const slots = (geometry: THREE.BufferGeometry) =>
      geometry.groups.map((group) => group.materialIndex);

    // A cylinder comes with a slot each for its side and its ends: all surface here.
    expect(slots(bottom.parts[0].geometry)).toEqual([0, 1]);
    expect(slots(top.parts[0].geometry)).toEqual([0, 1]);
    // The head was not cut: all surface.
    expect(slots(top.parts[1].geometry)).toEqual([0]);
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

  return { root, parts: [{ mesh, surface }] };
}

/** Level through the legs, half way up them. */
const AT_THE_KNEES = { point: vec(0, 0.5, 0), normal: vec(0, 1, 0) };

/**
 * What a cut of a solid gets wrong today, as the slicer's review found it (F1): written as an
 * expected failure, which passes while it is so and fails the day it is put right (phase 3).
 */
describe('sliceSolid, where it goes wrong today', () => {
  it('cuts in two pieces only: below the knees, two shins with air between them', () => {
    // What makes the next test fail today. Take this one out with it, when it passes.
    const sliced = sliceSolid(arch(), AT_THE_KNEES)!;
    const [above, below] = sliced.pieces;

    expect(sliced.pieces).toHaveLength(2);
    expect(lumpsOf(above.parts[0].geometry)).toBe(1);
    expect(lumpsOf(below.parts[0].geometry)).toBe(2);
  });

  it.fails('gives each separate lump a piece of its own (F1: a shin a piece)', () => {
    const sliced = sliceSolid(arch(), AT_THE_KNEES)!;

    expect(sliced.pieces).toHaveLength(3);
    for (const piece of sliced.pieces) {
      for (const { geometry } of piece.parts) {
        expect(lumpsOf(geometry)).toBe(1);
      }
    }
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
    added.ids.forEach((id, index) => view.add(id, sliced.pieces[index].parts, specs[index]));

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
    const again = sliceSolid(view.solid(top)!, { point: ZERO, normal: vec(1, 0, 0) })!;

    expect(again.pieces).toHaveLength(2);
    expect(volumeOf(again.pieces[0]) + volumeOf(again.pieces[1])).toBeCloseTo(before, 4);
    // Faces from both cuts share the one slot.
    expect(again.pieces[0].parts[0].geometry.groups.map((group) => group.materialIndex)).toEqual([
      0, 1,
    ]);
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

  it('counts the triangles its pieces hold', () => {
    const { view, fragments } = cutUp();
    const sliced = sliceSolid(robot(), { point: vec(0, 0.4, 0), normal: vec(0, 1, 0) })!;
    const held = sliced.pieces
      .flatMap((piece) => piece.parts)
      .reduce((sum, { geometry }) => sum + (geometry.getIndex()?.count ?? 0) / 3, 0);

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
    expect(view.solid(fragments.bodies[0])).toBeNull();

    view.dispose();
    expect(scene.children).toHaveLength(0);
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
