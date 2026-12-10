import * as THREE from 'three';

/**
 * A skinned mesh as a plain one, in the pose it is drawn in: for what needs its actual shape
 * rather than its rest pose, such as the laser meeting and cutting an animated model. Skinning
 * happens on the GPU, so the geometry of a `SkinnedMesh` still holds the rest pose; this does on
 * the CPU what its shader does.
 */
export interface PosedMesh {
  /** A plain mesh, not in any scene, drawn with `material`. Its frame is the skinned mesh's. */
  mesh: THREE.Mesh;
  /**
   * Put it in the skinned mesh's pose as it is now: bones as they stand (their `matrixWorld`
   * brought up to date first) and where the skinned mesh is.
   */
  update(): void;
  /** Release its geometry (the material is the caller's). */
  dispose(): void;
}

/**
 * Follow `skinned`'s pose with a plain mesh. The positions and normals are its own and rewritten
 * by every `update`; the index and UVs are shared with the skinned mesh's geometry. Skin
 * attributes are left out: the result is not skinned.
 */
export function createPosedMesh(skinned: THREE.SkinnedMesh, material: THREE.Material): PosedMesh {
  const source = skinned.geometry;
  const restPosition = source.getAttribute('position');
  const restNormal = source.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const skinIndex = source.getAttribute('skinIndex');
  const skinWeight = source.getAttribute('skinWeight');
  const count = restPosition.count;

  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
  const normal = restNormal ? new THREE.BufferAttribute(new Float32Array(count * 3), 3) : null;
  geometry.setAttribute('position', position);
  if (normal) {
    geometry.setAttribute('normal', normal);
  }
  for (const name of Object.keys(source.attributes)) {
    if (!['position', 'normal', 'skinIndex', 'skinWeight'].includes(name)) {
      geometry.setAttribute(name, source.getAttribute(name));
    }
  }
  geometry.setIndex(source.getIndex());

  const mesh = new THREE.Mesh(geometry, material);
  mesh.matrixAutoUpdate = false;

  const { bones, boneInverses } = skinned.skeleton;
  /** Each bone's move from rest to now, in the mesh's own frame: 12 numbers (a 3×4 matrix). */
  const moves = new Float32Array(bones.length * 12);
  const move = new THREE.Matrix4();

  return {
    mesh,

    update() {
      skinned.updateWorldMatrix(true, false);
      for (const bone of bones) {
        bone.updateWorldMatrix(true, false);
      }

      bones.forEach((bone, index) => {
        // As the skinning shader does: into the bind frame, by the bone, back to the mesh.
        move
          .multiplyMatrices(skinned.bindMatrixInverse, bone.matrixWorld)
          .multiply(boneInverses[index])
          .multiply(skinned.bindMatrix);
        const e = move.elements;
        moves.set(
          [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12], e[13], e[14]],
          index * 12,
        );
      });

      const out = position.array as Float32Array;
      const outNormal = normal?.array as Float32Array | undefined;

      for (let vertex = 0; vertex < count; vertex++) {
        // The vertex's blend of its bones' moves.
        let m0 = 0,
          m1 = 0,
          m2 = 0,
          m3 = 0,
          m4 = 0,
          m5 = 0,
          m6 = 0,
          m7 = 0,
          m8 = 0,
          m9 = 0,
          m10 = 0,
          m11 = 0;

        for (let k = 0; k < 4; k++) {
          const weight = skinWeight.getComponent(vertex, k);

          if (weight === 0) {
            continue;
          }

          const at = skinIndex.getComponent(vertex, k) * 12;
          m0 += moves[at] * weight;
          m1 += moves[at + 1] * weight;
          m2 += moves[at + 2] * weight;
          m3 += moves[at + 3] * weight;
          m4 += moves[at + 4] * weight;
          m5 += moves[at + 5] * weight;
          m6 += moves[at + 6] * weight;
          m7 += moves[at + 7] * weight;
          m8 += moves[at + 8] * weight;
          m9 += moves[at + 9] * weight;
          m10 += moves[at + 10] * weight;
          m11 += moves[at + 11] * weight;
        }

        const x = restPosition.getX(vertex);
        const y = restPosition.getY(vertex);
        const z = restPosition.getZ(vertex);
        out[vertex * 3] = m0 * x + m3 * y + m6 * z + m9;
        out[vertex * 3 + 1] = m1 * x + m4 * y + m7 * z + m10;
        out[vertex * 3 + 2] = m2 * x + m5 * y + m8 * z + m11;

        if (outNormal && restNormal) {
          const nx = restNormal.getX(vertex);
          const ny = restNormal.getY(vertex);
          const nz = restNormal.getZ(vertex);
          const px = m0 * nx + m3 * ny + m6 * nz;
          const py = m1 * nx + m4 * ny + m7 * nz;
          const pz = m2 * nx + m5 * ny + m8 * nz;
          const length = Math.hypot(px, py, pz) || 1;
          outNormal[vertex * 3] = px / length;
          outNormal[vertex * 3 + 1] = py / length;
          outNormal[vertex * 3 + 2] = pz / length;
        }
      }

      position.needsUpdate = true;
      if (normal) {
        normal.needsUpdate = true;
      }
      geometry.computeBoundingSphere();
      geometry.boundingBox = null;
      mesh.matrixWorld.copy(skinned.matrixWorld);
    },

    dispose() {
      geometry.dispose();
    },
  };
}
