import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sliceSolid } from '@/modules/game/engine/fragments';
import { openEdgesOf } from '@/modules/game/engine/meshChecks';
import { createRocketView } from '@/modules/game/engine/rockets';
import { TEST_LAUNCHER } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import { ROCKET, type Rocket, type Rockets } from '@/modules/game/lib/rockets';
import { facingAlong } from '@/modules/game/lib/vec3';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A rocket of the test launcher, flying along +x at 18 m/s. */
const ROCKET_1: Rocket = {
  id: 1,
  position: vec(2, 1.5, -3),
  velocity: vec(18, 0, 0),
  flown: 4,
  weapon: TEST_LAUNCHER.id,
  by: ROCKET.player,
  reach: TEST_LAUNCHER.shot.length / 2,
};

const flying = (...rockets: Rocket[]): Rockets => ({ flying: rockets, blasts: [], nextId: 9 });

/** Every mesh in the scene. */
const meshesIn = (scene: THREE.Scene) => {
  const meshes: THREE.Mesh[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      meshes.push(object);
    }
  });

  return meshes;
};

const view = () => {
  const scene = new THREE.Scene();

  return { scene, rockets: createRocketView(scene, { weapons: [TEST_LAUNCHER] }) };
};

describe('createRocketView', () => {
  it('draws a rocket as far along as the time since the step, nose first', () => {
    const { rockets } = view();
    rockets.sync({ rockets: flying(ROCKET_1), ahead: 0.01, elapsed: 0 });
    const solid = rockets.solid(1, {
      position: ROCKET_1.position,
      orientation: facingAlong(vec(1, 0, 0)),
    })!;
    // Asked for as a solid, it is put where the step has it…
    expect(solid.root.position.x).toBeCloseTo(2, 6);

    rockets.sync({ rockets: flying(ROCKET_1), ahead: 0.01, elapsed: 0 });
    // …and drawn again where it is drawn.
    expect(solid.root.position.x).toBeCloseTo(2.18, 6);
    const nose = new THREE.Vector3(0, 0, 1).applyQuaternion(solid.root.quaternion);
    expect(nose.x).toBeCloseTo(1, 6);
    rockets.dispose();
  });

  it('gives the laser closed solids, which a cut across its middle leaves in two', () => {
    const { rockets } = view();
    rockets.sync({ rockets: flying(ROCKET_1), ahead: 0, elapsed: 0 });
    const solid = rockets.solid(1, {
      position: ROCKET_1.position,
      orientation: facingAlong(vec(1, 0, 0)),
    })!;

    expect(solid.parts.length).toBeGreaterThan(1);
    for (const { mesh, face } of solid.parts) {
      expect(openEdgesOf(mesh.geometry)).toBe(0);
      // Cut, it shows its launcher's cut face (R4).
      expect(face).toBe(TEST_LAUNCHER.cutFace);
    }
    // In its own frame, as cuts are made: its nose along +z.
    const sliced = sliceSolid(solid, { point: vec(0, 0, -0.05), normal: vec(0, 0.2, 1) });
    expect(sliced?.pieces.filter((piece) => !piece.crumb)).toHaveLength(2);
    // Nothing of it is further from its middle than its reach, fins and flame aside.
    const box = new THREE.Box3();
    for (const { mesh } of solid.parts) {
      box.expandByObject(mesh);
    }
    expect(box.max.x - 2).toBeLessThanOrEqual(ROCKET_1.reach + 1e-6);
    expect(2 - box.min.x).toBeLessThanOrEqual(ROCKET_1.reach + 1e-6);
    rockets.dispose();
  });

  it('lets a rocket go once the step has no more of it, and has no solid of it then', () => {
    const { scene, rockets } = view();
    rockets.sync({ rockets: flying(ROCKET_1), ahead: 0, elapsed: 0 });
    const drawn = meshesIn(scene).length;
    rockets.sync({ rockets: flying(), ahead: 0, elapsed: 0 });

    expect(drawn).toBeGreaterThan(0);
    expect(meshesIn(scene)).toHaveLength(0);
    expect(
      rockets.solid(1, { position: ROCKET_1.position, orientation: facingAlong(vec(1, 0, 0)) }),
    ).toBeNull();
    rockets.dispose();
  });

  it('draws a blast swelling to its radius and fading, then lets it go', () => {
    const { scene, rockets } = view();
    const blast = { id: 3, at: vec(0, 1, 0), radius: 3.5, weapon: TEST_LAUNCHER.id, age: 0 };
    const at = (age: number) => {
      rockets.sync({
        rockets: { flying: [], blasts: [{ ...blast, age }], nextId: 4 },
        ahead: 0,
        elapsed: age,
      });
      const [fireball] = meshesIn(scene) as THREE.Mesh<
        THREE.SphereGeometry,
        THREE.MeshBasicMaterial
      >[];

      return { size: fireball.scale.x, opacity: fireball.material.opacity };
    };

    const start = at(0);
    const swollen = at(ROCKET.blastLifetime / 2);
    expect(start.size).toBeLessThan(swollen.size);
    expect(swollen.size).toBeCloseTo(3.5, 6);
    expect(swollen.opacity).toBeLessThan(start.opacity);

    rockets.sync({ rockets: flying(), ahead: 0, elapsed: 1 });
    expect(meshesIn(scene)).toHaveLength(0);
    rockets.dispose();
  });

  it('draws nothing of a weapon there is not', () => {
    const { scene, rockets } = view();
    rockets.sync({ rockets: flying({ ...ROCKET_1, weapon: 'nothing' }), ahead: 0, elapsed: 0 });

    expect(meshesIn(scene)).toHaveLength(0);
    rockets.dispose();
  });
});
