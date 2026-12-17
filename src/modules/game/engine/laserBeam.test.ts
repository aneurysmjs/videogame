import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sliceSolid } from '@/modules/game/engine/fragments';
import {
  type BeamSolid,
  beamStyleOf,
  contactOf,
  createLaserBeam,
} from '@/modules/game/engine/laserBeam';
import { TEST_LASER } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A ball of radius 0.5 as something to cut, wherever and however turned. */
function ball(id: number, at: Vec3, turn = 0): BeamSolid {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 24), new THREE.MeshBasicMaterial());
  root.add(mesh);
  root.position.set(at.x, at.y, at.z);
  root.rotation.y = turn;
  root.updateMatrixWorld(true);

  return {
    target: { kind: 'enemy', id },
    solid: { root, parts: [{ mesh, surfaces: [mesh.material as THREE.Material] }] },
  };
}

describe('meet', () => {
  const beam = createLaserBeam(new THREE.Scene());
  const near = ball(1, vec(0, 1, -4));
  const far = ball(2, vec(0, 1, -8));
  const aside = ball(3, vec(3, 1, -4));
  const forward = vec(0, 0, -1);

  it('finds the surface of the first solid on the ray', () => {
    const hit = beam.meet({
      origin: vec(0, 1, 0),
      direction: forward,
      near: 0,
      far: 20,
      solids: [far, aside, near],
    });

    expect(hit?.target).toEqual({ kind: 'enemy', id: 1 });
    expect(hit?.distance).toBeCloseTo(3.5, 2);
    expect(hit?.point.z).toBeCloseTo(-3.5, 2);
  });

  it('meets the actual surface, not the box round it', () => {
    // Past the ball's side, though still inside its box.
    expect(
      beam.meet({
        origin: vec(0.45, 1.45, 0),
        direction: forward,
        near: 0,
        far: 20,
        solids: [near],
      }),
    ).toBeNull();
    expect(
      beam.meet({ origin: vec(0.3, 1.3, 0), direction: forward, near: 0, far: 20, solids: [near] })
        ?.target.id,
    ).toBe(1);
  });

  it('looks no nearer and no further than it is told to', () => {
    expect(
      beam.meet({ origin: vec(0, 1, 0), direction: forward, near: 0, far: 3, solids: [near, far] }),
    ).toBeNull();
    expect(
      beam.meet({ origin: vec(0, 1, 0), direction: forward, near: 5, far: 20, solids: [near, far] })
        ?.target.id,
    ).toBe(2);
    expect(
      beam.meet({ origin: vec(0, 1, 0), direction: forward, near: 0, far: 20, solids: [] }),
    ).toBeNull();
  });
});

describe('contactOf', () => {
  it('gives the hit in the frame of the solid, wherever it stands and however it is turned', () => {
    const beam = createLaserBeam(new THREE.Scene());
    // A quarter turn: its own +x points along the world's -z.
    const turned = ball(7, vec(2, 1, -4), Math.PI / 2);
    const hit = beam.meet({
      origin: vec(2, 1, 0),
      direction: vec(0, 0, -1),
      near: 0,
      far: 20,
      solids: [turned],
    })!;
    const contact = contactOf(hit, vec(0, 0, -1));

    expect(contact.target).toEqual({ kind: 'enemy', id: 7 });
    // Hit on the side facing the beam: in its own frame, at -x, with the beam going along +x.
    expect(contact.point.x).toBeCloseTo(-0.5, 2);
    expect(contact.point.y).toBeCloseTo(0, 2);
    expect(contact.point.z).toBeCloseTo(0, 2);
    expect(contact.direction.x).toBeCloseTo(1);
    expect(contact.direction.z).toBeCloseTo(0);
    expect(contact.up).toMatchObject({ y: 1 });
  });
});

describe('beamStyleOf', () => {
  it("is drawn as its laser's shot says: its colour, its sparks, its width", () => {
    const { color, impactColor, width } = TEST_LASER.shot;

    expect(beamStyleOf(TEST_LASER.shot)).toEqual({ color, sparkColor: impactColor, width });
  });
});

describe('createLaserBeam', () => {
  it('shows the beam only while there is one, with a light where it lands', () => {
    const scene = new THREE.Scene();
    const beam = createLaserBeam(scene);
    const drawn = scene.children.find((child) => child instanceof THREE.Group) as THREE.Group;
    const light = scene.children.find(
      (child) => child instanceof THREE.PointLight,
    ) as THREE.PointLight;

    beam.sync(null, 1 / 60);
    expect(drawn.visible).toBe(false);
    expect(light.intensity).toBe(0);

    beam.sync({ origin: vec(0, 1, 0), end: vec(0, 1, -6), striking: true }, 1 / 60);
    expect(drawn.visible).toBe(true);
    expect(light.intensity).toBeGreaterThan(0);
    expect(light.position.z).toBeGreaterThan(-6);

    // Into thin air: a beam, but nothing lit.
    beam.sync({ origin: vec(0, 1, 0), end: vec(0, 1, -18), striking: false }, 1 / 60);
    expect(drawn.visible).toBe(true);
    expect(light.intensity).toBe(0);

    beam.sync(null, 1 / 60);
    expect(drawn.visible).toBe(false);
  });

  it('lays the beam from its origin to its end', () => {
    const scene = new THREE.Scene();
    const beam = createLaserBeam(scene);
    const drawn = scene.children.find((child) => child instanceof THREE.Group) as THREE.Group;

    beam.sync({ origin: vec(1, 1, 0), end: vec(1, 1, -6), striking: false }, 1 / 60);

    const [core] = drawn.children;
    expect(core.position.z).toBeCloseTo(-3);
    expect(core.scale.y).toBeCloseTo(6);
    // The bar's own +y lies along the beam.
    const along = new THREE.Vector3(0, 1, 0).applyQuaternion(core.quaternion);
    expect(along.z).toBeCloseTo(-1);
  });

  it('leaves nothing in the scene after dispose', () => {
    const scene = new THREE.Scene();
    const beam = createLaserBeam(scene);

    expect(scene.children.length).toBeGreaterThan(0);
    beam.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

describe('createLaserBeam, bursting along a cut (R5)', () => {
  /** `geometry` at (2, 1, -3) and turned, cut a little above its middle. */
  function cutAcross(geometry: THREE.BufferGeometry) {
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    root.add(mesh);
    root.position.set(2, 1, -3);
    root.rotation.y = 0.6;
    root.updateMatrixWorld(true);
    const sliced = sliceSolid(
      { root, parts: [{ mesh, surfaces: [mesh.material as THREE.Material] }] },
      { point: vec(0, 0.1, 0), normal: vec(0, 1, 0) },
    )!;

    return { root, sliced };
  }

  /** Where each instance of `mesh` is drawn. */
  function placesOf(mesh: THREE.InstancedMesh): THREE.Vector3[] {
    const matrix = new THREE.Matrix4();
    return Array.from({ length: mesh.count }, (_, at) => {
      mesh.getMatrixAt(at, matrix);
      return new THREE.Vector3().setFromMatrixPosition(matrix);
    });
  }

  it('throws sparks off the whole edge, and lays a line along it that soon goes out', () => {
    const scene = new THREE.Scene();
    const beam = createLaserBeam(scene);
    const [sparks, lines] = scene.children.filter(
      (child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh,
    );
    const { root, sliced } = cutAcross(new THREE.BoxGeometry(1, 1, 1));
    const toBox = root.matrixWorld.clone().invert();
    const points = sliced.outline.reduce((sum, ring) => sum + ring.length / 3, 0);

    beam.burst(sliced);
    beam.sync(null, 1e-4);

    // A spark off each point of the cut's outline, and a piece of the line on to the next.
    expect(points).toBeGreaterThanOrEqual(4);
    expect(sparks.count).toBe(points);
    expect(lines.count).toBe(points);
    const sides = new Set<string>();
    for (const place of placesOf(lines)) {
      // Each piece of the line on the cut's edge, where it is in the world.
      const inBox = place.clone().applyMatrix4(toBox);
      expect(inBox.y).toBeCloseTo(0.1, 6);
      expect(Math.max(Math.abs(inBox.x), Math.abs(inBox.z))).toBeCloseTo(0.5, 2);
      sides.add(
        Math.abs(inBox.x) > Math.abs(inBox.z) ? `x${Math.sign(inBox.x)}` : `z${Math.sign(inBox.z)}`,
      );
    }
    // All round it.
    expect(sides.size).toBe(4);

    beam.sync(null, 0.2);
    expect(lines.count).toBe(0);
    expect(sparks.count).toBeGreaterThan(0);
    beam.sync(null, 0.4);
    expect(sparks.count).toBe(0);
    beam.dispose();
  });

  it('throws no more than its most off a long edge, from every few of its points', () => {
    const scene = new THREE.Scene();
    const beam = createLaserBeam(scene);
    const [sparks, lines] = scene.children.filter(
      (child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh,
    );
    const { sliced } = cutAcross(new THREE.SphereGeometry(0.5, 160, 80));
    const points = sliced.outline.reduce((sum, ring) => sum + ring.length / 3, 0);

    beam.burst(sliced);
    beam.sync(null, 1e-4);

    expect(points).toBeGreaterThan(96);
    expect(sparks.count).toBeLessThanOrEqual(96);
    expect(sparks.count).toBeGreaterThan(48);
    expect(lines.count).toBe(sparks.count);
    beam.dispose();
  });
});
