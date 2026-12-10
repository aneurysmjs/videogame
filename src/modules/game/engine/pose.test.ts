import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPosedMesh } from '@/modules/game/engine/pose';

/** A tall box skinned to two bones, the upper half to the second: an arm to bend. */
function arm() {
  const geometry = new THREE.BoxGeometry(0.2, 2, 0.2, 1, 4, 1);
  const position = geometry.getAttribute('position');
  const indices: number[] = [];
  const weights: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const upper = Math.min(1, Math.max(0, position.getY(i) + 0.5));
    indices.push(0, 1, 0, 0);
    weights.push(1 - upper, upper, 0, 0);
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));

  const lower = new THREE.Bone();
  lower.position.y = -1;
  const upper = new THREE.Bone();
  upper.position.y = 1;
  lower.add(upper);

  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  // Placed, turned and scaled, like a model inside a character.
  const holder = new THREE.Group();
  holder.position.set(3, 0, -2);
  holder.rotation.y = 0.7;
  holder.scale.setScalar(1.5);
  holder.add(mesh);
  mesh.add(lower);
  holder.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([lower, upper]));

  return { holder, mesh, upper };
}

describe('createPosedMesh', () => {
  it('puts every vertex where the skinning puts it', () => {
    const { holder, mesh, upper } = arm();
    upper.rotation.z = 1.1;
    holder.position.x = 5;
    holder.updateMatrixWorld(true);
    const posed = createPosedMesh(mesh, new THREE.MeshBasicMaterial());
    posed.update();

    const rest = mesh.geometry.getAttribute('position');
    const got = posed.mesh.geometry.getAttribute('position');
    const expected = new THREE.Vector3();
    const actual = new THREE.Vector3();
    for (let i = 0; i < rest.count; i++) {
      mesh.applyBoneTransform(i, expected.fromBufferAttribute(rest, i));
      expected.applyMatrix4(mesh.matrixWorld);
      actual.fromBufferAttribute(got, i).applyMatrix4(posed.mesh.matrixWorld);
      expect(actual.distanceTo(expected)).toBeLessThan(1e-4);
    }
  });

  it('follows the pose as it changes, and turns the normals with it', () => {
    const { holder, mesh, upper } = arm();
    const posed = createPosedMesh(mesh, new THREE.MeshBasicMaterial());
    posed.update();
    const top = () =>
      new THREE.Box3().setFromBufferAttribute(
        posed.mesh.geometry.getAttribute('position') as THREE.BufferAttribute,
      ).max.y;
    const straight = top();

    upper.rotation.z = Math.PI / 2;
    holder.updateMatrixWorld(true);
    posed.update();

    expect(top()).toBeLessThan(straight - 0.5);
    const normals = posed.mesh.geometry.getAttribute('normal');
    for (let i = 0; i < normals.count; i++) {
      expect(new THREE.Vector3().fromBufferAttribute(normals, i).length()).toBeCloseTo(1, 4);
    }
  });

  it('is a plain mesh the laser can meet', () => {
    const { holder, mesh } = arm();
    const posed = createPosedMesh(mesh, new THREE.MeshBasicMaterial());
    posed.update();

    expect(posed.mesh).not.toBeInstanceOf(THREE.SkinnedMesh);
    expect(posed.mesh.geometry.getAttribute('skinIndex')).toBeUndefined();
    expect(posed.mesh.geometry.getAttribute('uv')).toBe(mesh.geometry.getAttribute('uv'));

    const raycaster = new THREE.Raycaster(
      holder.position.clone().add(new THREE.Vector3(0, 0.5, 10)),
      new THREE.Vector3(0, 0, -1),
    );
    expect(raycaster.intersectObject(posed.mesh)).not.toHaveLength(0);
  });
});
