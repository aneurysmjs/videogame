import * as THREE from 'three';
import { isQuantization, QUANTIZATION } from '@/modules/game/lib/quantization';

/**
 * A loaded model's meshes back in 32-bit numbers, as they were before shrinking quantized them
 * (`lib/quantization.ts`): the hands are closed in its geometry, the pose worked out on the CPU
 * and the slicer cuts it, all in metres.
 *
 * - A skinned mesh with its `Quantization` in `userData`: each point put back
 *   (`offset + scale × stored`), and its skeleton's bone inverses with it (gltf-transform had
 *   folded the way back into them), on a skeleton of its own.
 * - Any other attribute stored as integers read as fractions (normals, UVs, weights): made
 *   32-bit floats, the same values. The joints' numbers stay as they are: they are indices.
 *
 * A mesh with nothing quantized is left alone; one is never done twice.
 */
export function dequantize(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) {
      return;
    }
    const geometry = object.geometry as THREE.BufferGeometry;

    for (const [name, attribute] of Object.entries(geometry.attributes)) {
      if (attribute.normalized && name !== 'skinIndex') {
        geometry.setAttribute(name, toFloats(attribute));
      }
    }

    const way = object.userData[QUANTIZATION];
    if (object instanceof THREE.SkinnedMesh && isQuantization(way)) {
      const back = new THREE.Matrix4()
        .makeScale(way.scale, way.scale, way.scale)
        .setPosition(...way.offset);
      geometry.applyMatrix4(back);
      // `applyMatrix4` turned the normals by the inverse transpose and normalized them: a uniform
      // scale changes no direction.
      const undo = back.clone().invert();
      const { bones, boneInverses } = object.skeleton;
      object.bind(
        new THREE.Skeleton(
          bones,
          boneInverses.map((inverse) => inverse.clone().multiply(undo)),
        ),
        object.bindMatrix,
      );
      delete object.userData[QUANTIZATION];
    }

    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
  });
}

/**
 * `attribute` as 32-bit floats of its own: what a shader reads from it. Quantized points often
 * come interleaved (three 16-bit numbers padded to eight bytes).
 */
function toFloats(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
): THREE.BufferAttribute {
  const { count, itemSize } = attribute;
  const values = new Float32Array(count * itemSize);
  for (let at = 0; at < count; at += 1) {
    for (let part = 0; part < itemSize; part += 1) {
      values[at * itemSize + part] = attribute.getComponent(at, part);
    }
  }

  return new THREE.BufferAttribute(values, itemSize);
}
