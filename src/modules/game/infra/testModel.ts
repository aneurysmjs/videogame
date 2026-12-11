/**
 * Small .glb files made by hand for the asset tests: a rigged tetrahedron, closed or not, welded
 * or not, quantized or not, with a clip and data nothing uses as asked. Node only (gltf-transform).
 */
import { Document } from '@gltf-transform/core';
import { GLB } from '@/modules/game/infra/assetFacts';

export interface TestModelParams {
  /** One vertex a corner (as never welded), rather than one a point. */
  unwelded?: boolean;
  /** A face left out. */
  open?: boolean;
  /** Its positions as 16-bit integers. */
  quantized?: boolean;
  /** Bones besides the hips; a bone named `Prop` hangs from nothing, a second root. */
  bones?: readonly string[];
  /** How far the walk carries the hips over the floor, in their heights. */
  walkTravel?: number;
  /** Bytes of data nothing in it uses. */
  unused?: number;
}

const POINTS = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const FACES = [
  [0, 2, 1],
  [0, 1, 3],
  [0, 3, 2],
  [1, 2, 3],
];

export async function testModel({
  unwelded = false,
  open = false,
  quantized = false,
  bones = ['mixamorig:Spine'],
  walkTravel = 0,
  unused = 0,
}: TestModelParams = {}): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const faces = open ? FACES.slice(1) : FACES;
  const corners = faces.flat();

  const values = unwelded ? corners.flatMap((at) => POINTS[at]) : POINTS.flat();
  const position = document
    .createAccessor()
    .setType('VEC3')
    .setArray(quantized ? new Int16Array(values) : new Float32Array(values))
    .setBuffer(buffer);
  const primitive = document.createPrimitive().setAttribute('POSITION', position);
  if (!unwelded) {
    primitive.setIndices(
      document
        .createAccessor()
        .setType('SCALAR')
        .setArray(new Uint16Array(corners))
        .setBuffer(buffer),
    );
  }
  const mesh = document.createMesh().addPrimitive(primitive);

  const hips = document.createNode('mixamorig:Hips').setTranslation([0, 1, 0]);
  const skin = document.createSkin().addJoint(hips);
  for (const name of bones) {
    const bone = document.createNode(name);
    if (name !== 'Prop') {
      hips.addChild(bone);
    }
    skin.addJoint(bone);
  }
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  skin.setInverseBindMatrices(
    document
      .createAccessor()
      .setType('MAT4')
      .setArray(new Float32Array(skin.listJoints().flatMap(() => identity)))
      .setBuffer(buffer),
  );
  const body = document.createNode('Body').setMesh(mesh).setSkin(skin);
  document.createScene().addChild(hips).addChild(body);

  const times = document
    .createAccessor()
    .setType('SCALAR')
    .setArray(new Float32Array([0, 1.2]))
    .setBuffer(buffer);
  const places = document
    .createAccessor()
    .setType('VEC3')
    .setArray(new Float32Array([0, 1, 0, 0, 1, walkTravel]))
    .setBuffer(buffer);
  const sampler = document.createAnimationSampler().setInput(times).setOutput(places);
  document
    .createAnimation('Walking')
    .addSampler(sampler)
    .addChannel(
      document
        .createAnimationChannel()
        .setTargetNode(hips)
        .setTargetPath('translation')
        .setSampler(sampler),
    );

  if (unused > 0) {
    document
      .createAccessor()
      .setType('SCALAR')
      .setArray(new Float32Array(unused / 4))
      .setBuffer(buffer);
  }

  return GLB.writeBinary(document);
}
