/**
 * Small .glb files made by hand for the asset tests: a rigged tetrahedron, closed or not, welded
 * or not, quantized or not, with a clip and data nothing uses as asked; a prop, a box with a
 * texture; and a weapon, a rifle of boxes lying as Meshy exports one. Node only (gltf-transform,
 * sharp).
 */
import { Document, type TypedArray } from '@gltf-transform/core';
import sharp from 'sharp';
import { GLB } from '@/modules/game/infra/assetFacts';
import { shrinkModel } from '@/modules/game/infra/assetShrink';
import { layWeapon } from '@/modules/game/infra/weaponModel';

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

export interface TestPropParams {
  /** Its texture's side, in pixels: a PNG, one colour; 0 for none. */
  textureSide?: number;
  /**
   * Its emissive map's side, in pixels: a PNG, black with an orange band across its top quarter
   * (`TEST_LIGHT`), as a suit's lights are drawn; 0, or left out, for none. `'colour'` names
   * its colour map as its emissive map too, as some exports do.
   */
  lights?: number | 'colour';
}

/** The colour of the test prop's lights: its brightest part is its red. */
export const TEST_LIGHT = { r: 240, g: 120, b: 30 } as const;

/** A prop: a box a metre wide, half as deep and two high, standing on the floor, textured. */
export async function testProp({
  textureSide = 64,
  lights = 0,
}: TestPropParams = {}): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const [x, y, z] = [0.5, 2, 0.25];
  const points = [
    [-x, 0, -z],
    [x, 0, -z],
    [x, y, -z],
    [-x, y, -z],
    [-x, 0, z],
    [x, 0, z],
    [x, y, z],
    [-x, y, z],
  ];
  const faces = [
    [0, 2, 1, 0, 3, 2],
    [4, 5, 6, 4, 6, 7],
    [0, 1, 5, 0, 5, 4],
    [3, 7, 6, 3, 6, 2],
    [0, 4, 7, 0, 7, 3],
    [1, 2, 6, 1, 6, 5],
  ].flat();
  const accessor = (type: 'VEC3' | 'VEC2' | 'SCALAR', array: TypedArray) =>
    document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const material = document.createMaterial('Crate').setBaseColorFactor([0.6, 0.5, 0.4, 1]);
  if (textureSide > 0) {
    const image = await sharp({
      create: { width: textureSide, height: textureSide, channels: 3, background: '#a08060' },
    })
      .png()
      .toBuffer();
    material.setBaseColorTexture(
      document.createTexture('Crate').setImage(new Uint8Array(image)).setMimeType('image/png'),
    );
  }
  if (lights === 'colour') {
    material.setEmissiveTexture(material.getBaseColorTexture()).setEmissiveFactor([1, 1, 1]);
  } else if (lights > 0) {
    const band = await sharp({
      create: { width: lights, height: lights / 4, channels: 3, background: TEST_LIGHT },
    })
      .png()
      .toBuffer();
    const image = await sharp({
      create: { width: lights, height: lights, channels: 3, background: '#000000' },
    })
      .composite([{ input: band, top: 0, left: 0 }])
      .png()
      .toBuffer();
    material
      .setEmissiveTexture(
        document.createTexture('Lights').setImage(new Uint8Array(image)).setMimeType('image/png'),
      )
      .setEmissiveFactor([1, 1, 1]);
  }
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(points.flat())))
    .setAttribute(
      'TEXCOORD_0',
      accessor('VEC2', new Float32Array(points.flatMap(([px, py]) => [px + x, py / y]))),
    )
    .setIndices(accessor('SCALAR', new Uint16Array(faces)))
    .setMaterial(material);
  const mesh = document.createMesh('Crate').addPrimitive(primitive);
  document.createScene().addChild(document.createNode('Crate').setMesh(mesh));

  return GLB.writeBinary(document);
}

/** A box from `min` to `max` (x, y, z): its eight corners, and twelve triangles facing out. */
interface TestBox {
  min: [number, number, number];
  max: [number, number, number];
}

/**
 * The rifle's boxes, a metre long along x, its muzzle toward −x: a thin barrel whose middle is
 * 3 cm up, a receiver, a stock 16 cm tall at the back, and a grip hanging under the receiver.
 */
export const TEST_RIFLE_BOXES: readonly TestBox[] = [
  { min: [-0.5, 0.02, -0.01], max: [-0.1, 0.04, 0.01] },
  { min: [-0.1, -0.04, -0.03], max: [0.25, 0.07, 0.03] },
  { min: [0.25, -0.09, -0.025], max: [0.5, 0.07, 0.025] },
  { min: [0.15, -0.16, -0.02], max: [0.2, -0.04, 0.02] },
];

/**
 * A weapon as Meshy exports one: a rifle of closed boxes (`TEST_RIFLE_BOXES`), lying along x with
 * its muzzle toward −x, its mesh under a root scaled to a hundredth and itself scaled a hundred
 * times over (as an FBX converted to glTF is), textured (`textureSide`: 0 for none).
 */
export async function testWeapon({ textureSide = 64 }: TestPropParams = {}): Promise<Uint8Array> {
  const document = new Document();
  const buffer = document.createBuffer();
  const points: number[] = [];
  const corners: number[] = [];
  for (const { min, max } of TEST_RIFLE_BOXES) {
    const first = points.length / 3;
    for (const x of [min[0], max[0]]) {
      for (const y of [min[1], max[1]]) {
        for (const z of [min[2], max[2]]) {
          points.push(x, y, z);
        }
      }
    }
    // Corners numbered x·4 + y·2 + z (0 the least, 1 the greatest): each side, out of the box.
    const sides = [
      [0, 1, 3, 0, 3, 2],
      [4, 6, 7, 4, 7, 5],
      [0, 4, 5, 0, 5, 1],
      [2, 3, 7, 2, 7, 6],
      [0, 2, 6, 0, 6, 4],
      [1, 5, 7, 1, 7, 3],
    ];
    corners.push(...sides.flat().map((corner) => first + corner));
  }
  const accessor = (type: 'VEC3' | 'VEC2' | 'SCALAR', array: TypedArray) =>
    document.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const material = document.createMaterial('Rifle');
  if (textureSide > 0) {
    const image = await sharp({
      create: { width: textureSide, height: textureSide, channels: 3, background: '#40444c' },
    })
      .png()
      .toBuffer();
    material.setBaseColorTexture(
      document.createTexture('Rifle').setImage(new Uint8Array(image)).setMimeType('image/png'),
    );
  }
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', accessor('VEC3', new Float32Array(points)))
    .setAttribute(
      'TEXCOORD_0',
      accessor(
        'VEC2',
        new Float32Array(points.flatMap((_, index) => (index % 3 === 2 ? [] : [0.5]))),
      ),
    )
    .setIndices(accessor('SCALAR', new Uint16Array(corners)))
    .setMaterial(material);
  const mesh = document.createMesh('Rifle').addPrimitive(primitive);
  const model = document.createNode('model').setMesh(mesh).setScale([100, 100, 100]);
  const fbx = document.createNode('FBX_Root').setScale([0.01, 0.01, 0.01]).addChild(model);
  document.createScene().addChild(fbx);

  return GLB.writeBinary(document);
}

/**
 * The test weapon as `pnpm asset:add --kind weapon` ships it: laid along its barrel
 * (`layWeapon`), then shrunk. No texture: jsdom draws none.
 */
export async function shippedTestWeapon(): Promise<Uint8Array> {
  const laid = await layWeapon(await testWeapon({ textureSide: 0 }));

  return (await shrinkModel(laid.bytes)).bytes;
}
