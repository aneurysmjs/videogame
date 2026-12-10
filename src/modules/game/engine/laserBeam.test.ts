import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { type BeamSolid, contactOf, createLaserBeam } from '@/modules/game/engine/laserBeam';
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
    solid: { root, parts: [{ mesh, surface: mesh.material }] },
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
