import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sliceGeometry } from '@/modules/game/engine/geometrySlicer';
import { firstHit, type MeshHit, type RayReach } from '@/modules/game/engine/meshRay';
import { legs, stemWithCap, TEST_SOLIDS } from '@/modules/game/engine/testShapes';
import { chance } from '@/modules/game/lib/hash';

/** What three's `Raycaster` says the ray meets first. */
function threeSays(mesh: THREE.Mesh, { ray, near, far }: RayReach): MeshHit | null {
  const raycaster = new THREE.Raycaster(ray.origin, ray.direction, near, far);
  const [hit] = raycaster.intersectObject(mesh, false);

  return hit ? { distance: hit.distance, point: hit.point } : null;
}

interface RaysParams {
  /** How many rays. */
  count: number;
  /** Where they come from: this far out from the middle, or from inside it with 0. */
  from: number;
  seed: number;
}

/** Rays at random points round the middle of a mesh, from all round it (or from inside it). */
function raysAt(mesh: THREE.Mesh, { count, from, seed }: RaysParams): RayReach[] {
  const box = new THREE.Box3().setFromObject(mesh);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const roll = (draw: number, axis: number) => chance([seed, draw, axis]) * 2 - 1;

  return Array.from({ length: count }, (_, draw) => {
    const out = new THREE.Vector3(roll(draw, 0), roll(draw, 1), roll(draw, 2)).normalize();
    const origin = center.clone().addScaledVector(out, from * size.length());
    const target = center
      .clone()
      .add(
        new THREE.Vector3(roll(draw, 3), roll(draw, 4), roll(draw, 5))
          .multiply(size)
          .multiplyScalar(0.5),
      );
    const direction = target.sub(origin).normalize();

    return { ray: new THREE.Ray(origin, direction), near: 0, far: 100 };
  });
}

/** Every ray's first hit on `mesh`, as this file gives it and as three does. */
function bothOf(mesh: THREE.Mesh, rays: readonly RayReach[]) {
  mesh.updateMatrixWorld(true);

  return rays.map((reach) => ({ ours: firstHit(mesh, reach), three: threeSays(mesh, reach) }));
}

/** A mesh of `geometry`, turned, scaled and moved off the origin. */
function placed(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[]) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0.4, -1.2, 2.5);
  mesh.rotation.set(0.3, -1.1, 0.7);
  mesh.scale.set(1.3, 0.8, 1.1);

  return mesh;
}

const SIDES: readonly THREE.Side[] = [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide];

const SHAPES = [
  ...TEST_SOLIDS.map(({ name, make }) => ({ name, make })),
  { name: 'legs', make: legs },
  { name: 'stem with cap', make: stemWithCap },
];

describe('firstHit', () => {
  for (const { name, make } of SHAPES) {
    for (const side of SIDES) {
      it(`meets a ${name} where three does, to the last bit, side ${side}`, () => {
        const mesh = placed(make(), new THREE.MeshBasicMaterial({ side }));
        const outside = raysAt(mesh, { count: 150, from: 1.5, seed: 1 });
        const inside = raysAt(mesh, { count: 50, from: 0, seed: 2 });
        const both = bothOf(mesh, [...outside, ...inside]);

        for (const { ours, three } of both) {
          expect(ours).toEqual(three);
        }
        // The rays do meet it, from outside and from in.
        expect(both.filter(({ three }) => three).length).toBeGreaterThan(40);
      });
    }
  }

  it('takes each group with its own material, as a piece of a cut is drawn', () => {
    const { front } = sliceGeometry(
      new THREE.SphereGeometry(0.7, 16, 12),
      new THREE.Plane(new THREE.Vector3(0.3, 1, 0.2).normalize(), -0.1),
    );
    if (!front) {
      throw new Error('The plane goes through the sphere.');
    }
    const mesh = placed(front, [
      new THREE.MeshBasicMaterial({ side: THREE.FrontSide }),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    ]);
    const both = bothOf(mesh, raysAt(mesh, { count: 200, from: 1.5, seed: 3 }));

    for (const { ours, three } of both) {
      expect(ours).toEqual(three);
    }
    expect(both.filter(({ three }) => three).length).toBeGreaterThan(40);
  });

  it('meets only what is drawn, between near and far', () => {
    const geometry = new THREE.SphereGeometry(0.7, 16, 12);
    geometry.setDrawRange(30, 300);
    const mesh = placed(geometry, new THREE.MeshBasicMaterial());
    const rays = raysAt(mesh, { count: 200, from: 1.5, seed: 4 }).map((reach, draw) => ({
      ...reach,
      near: draw % 3 === 0 ? 2 : 0,
      far: draw % 4 === 0 ? 2.2 : 100,
    }));
    const both = bothOf(mesh, rays);

    for (const { ours, three } of both) {
      expect(ours).toEqual(three);
    }
  });

  it('leaves to three what it does not read itself, and agrees with it', () => {
    const geometry = new THREE.BoxGeometry(1, 1.5, 2);
    const places = geometry.getAttribute('position');
    // Stored packed, as a quantized model's are: three reads it through its own scaling.
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(
        Int16Array.from(places.array, (value) => Math.round(value * 32_767)),
        3,
        true,
      ),
    );
    const mesh = placed(geometry, new THREE.MeshBasicMaterial());
    const both = bothOf(mesh, raysAt(mesh, { count: 100, from: 1.5, seed: 5 }));

    for (const { ours, three } of both) {
      expect(ours).toEqual(three);
    }
    expect(both.filter(({ three }) => three).length).toBeGreaterThan(40);
  });

  it('meets nothing on a layer the beam does not see', () => {
    const mesh = placed(new THREE.SphereGeometry(0.7), new THREE.MeshBasicMaterial());
    mesh.layers.set(3);
    const [reach] = raysAt(mesh, { count: 1, from: 1.5, seed: 6 });
    mesh.updateMatrixWorld(true);

    expect(firstHit(mesh, reach)).toBeNull();
  });
});
