import { Document, type TypedArray } from '@gltf-transform/core';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { dequantize } from '@/modules/game/engine/dequantize';
import { measureGeometry, sliceGeometry } from '@/modules/game/engine/geometrySlicer';
import { createPosedMesh } from '@/modules/game/engine/pose';
import { GLB, inspectModel } from '@/modules/game/infra/assetFacts';
import { shrinkModel } from '@/modules/game/infra/assetShrink';
import { QUANTIZATION } from '@/modules/game/lib/quantization';

/** The corners of a box 0.6 wide, 1.8 tall and 0.4 deep, standing on the floor: off centre. */
const LOW = [-0.3, 0, -0.2];
const HIGH = [0.3, 1.8, 0.2];
const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((at) =>
  [0, 1, 2].map((axis) => ((at >> axis) & 1 ? HIGH[axis] : LOW[axis])),
);
/** Two triangles a face, wound outward. */
const FACES = [
  [0, 2, 3, 1],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 6, 7, 3],
  [0, 4, 6, 2],
  [1, 3, 7, 5],
].flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);

/** The box, skinned to one bone (hips at 1 m), as a .glb with 32-bit points. */
async function skinnedBox(): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const accessor = (type: 'SCALAR' | 'VEC3' | 'VEC4' | 'MAT4', array: TypedArray) =>
    document.createAccessor().setType(type).setArray(array).setBuffer(buffer);

  const normals = CORNERS.flatMap((corner) => {
    const out = corner.map((value, axis) => value - (LOW[axis] + HIGH[axis]) / 2);
    const length = Math.hypot(...out);
    return out.map((value) => value / length);
  });
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(CORNERS.flat())))
    .setAttribute('NORMAL', accessor('VEC3', new Float32Array(normals)))
    .setAttribute('JOINTS_0', accessor('VEC4', new Uint8Array(8 * 4)))
    .setAttribute(
      'WEIGHTS_0',
      accessor('VEC4', new Float32Array(CORNERS.flatMap(() => [1, 0, 0, 0]))),
    )
    .setIndices(accessor('SCALAR', new Uint16Array(FACES)));

  const hips = document.createNode('Hips').setTranslation([0, 1, 0]);
  const inverse = new THREE.Matrix4().makeTranslation(0, -1, 0).toArray();
  const skin = document
    .createSkin()
    .addJoint(hips)
    .setInverseBindMatrices(accessor('MAT4', new Float32Array(inverse)));
  const body = document
    .createNode('Body')
    .setMesh(document.createMesh('Body').addPrimitive(primitive))
    .setSkin(skin);
  document.createScene().addChild(hips).addChild(body);

  return GLB.writeBinary(document);
}

async function load(bytes: Uint8Array): Promise<THREE.SkinnedMesh> {
  const gltf = await new GLTFLoader().parseAsync(bytes.slice().buffer, '');
  let found: THREE.SkinnedMesh | null = null;
  gltf.scene.traverse((object) => {
    if (object instanceof THREE.SkinnedMesh) {
      found = object;
    }
  });
  if (!found) {
    throw new Error('No skinned mesh');
  }
  gltf.scene.updateMatrixWorld(true);
  return found;
}

/** The pieces' volumes when the posed box is cut on a slant through its middle. */
function cut(skinned: THREE.SkinnedMesh): number[] {
  skinned.skeleton.bones[0].rotation.set(0.3, 0.2, 0.1);
  const posed = createPosedMesh(skinned, new THREE.MeshBasicMaterial());
  posed.update();
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
    new THREE.Vector3(1, 2, 0.5).normalize(),
    new THREE.Vector3(0, 0.9, 0),
  );
  const { front, back } = sliceGeometry(posed.mesh.geometry, plane);

  return [front, back].map((piece) => (piece ? measureGeometry(piece).volume : 0));
}

describe('a quantized model, put back on load', () => {
  it('is the model it was, to 16 bits: its points, its skeleton and the cuts made in it', async () => {
    const whole = await skinnedBox();
    const shrunk = await shrinkModel(whole);
    expect(shrunk.steps).toContain('quantized');
    expect((await inspectModel(shrunk.bytes)).quantized).toBe(false);

    const original = await load(whole);
    const quantized = await load(shrunk.bytes);
    expect(quantized.geometry.getAttribute('position').array).toBeInstanceOf(Int16Array);
    expect(quantized.userData[QUANTIZATION]).toBeDefined();

    dequantize(quantized);
    dequantize(original);

    const points = (mesh: THREE.SkinnedMesh) => {
      const position = mesh.geometry.getAttribute('position');
      return Array.from({ length: position.count * 3 }, (_, at) =>
        position.getComponent(Math.floor(at / 3), at % 3),
      );
    };
    expect(quantized.geometry.getAttribute('position').array).toBeInstanceOf(Float32Array);
    // One step of 16 bits over the box's longest half side, 0.9 m: under 0.03 mm.
    points(quantized).forEach((value, at) => expect(value).toBeCloseTo(points(original)[at], 4));
    expect(quantized.skeleton.boneInverses[0].elements).toEqual(
      original.skeleton.boneInverses[0].elements.map((value) => expect.closeTo(value, 6)),
    );
    expect(quantized.userData[QUANTIZATION]).toBeUndefined();

    const [front, back] = cut(original);
    const [quantizedFront, quantizedBack] = cut(quantized);
    expect(front + back).toBeCloseTo(0.6 * 1.8 * 0.4, 5);
    // The 16-bit step (0.014 mm) over the box's surface: a few millionths of a cubic metre.
    expect(quantizedFront).toBeCloseTo(front, 4);
    expect(quantizedBack).toBeCloseTo(back, 4);
  });

  it('leaves a model with nothing quantized as it is', async () => {
    const original = await load(await skinnedBox());
    const before = original.geometry.getAttribute('position');
    const inverses = original.skeleton.boneInverses;

    dequantize(original);

    expect(original.geometry.getAttribute('position')).toBe(before);
    expect(original.skeleton.boneInverses).toBe(inverses);
  });

  it('is not shrunk twice', async () => {
    const shrunk = await shrinkModel(await skinnedBox());

    expect(await shrinkModel(shrunk.bytes)).toEqual({ bytes: shrunk.bytes, steps: [] });
  });
});
