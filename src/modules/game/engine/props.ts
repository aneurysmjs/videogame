import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { shareMaps } from '@/modules/game/engine/sharedMaps';
import { sharpenTextures } from '@/modules/game/engine/textures';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { Box } from '@/modules/game/lib/level';
import { type PropFit, propPlacements } from '@/modules/game/lib/propFit';

/**
 * Props: a model drawn where a block's box is (or a piece of decor's), fitted to it by
 * `lib/propFit.ts`. Every copy of one prop in a level is one `InstancedMesh`, one draw call
 * however many blocks name it. Only the look changes: the box still collides, hides, stops shots
 * and the camera, and the laser does not cut a prop.
 */

/** A part of a prop's model: a geometry in the model's own frame, and what it is drawn with. */
export interface PropPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
}

/** A model ready to be copied: its parts, and the box round them. */
export interface PropShape {
  /** One, every mesh of the model merged, when they can be (one material each, alike). */
  parts: PropPart[];
  /** Round every part, in the model's frame: what `propPlacements` fits to a box. */
  bounds: Box;
}

/** What a copy standing still has no use for. */
const STILL = ['skinIndex', 'skinWeight'];

/**
 * `geometry`, copied, every attribute in 32-bit floats: a quantized one (16-bit integers, read as
 * fractions) is turned into the numbers it stands for, so moving its points keeps them.
 */
function inFloats(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const copy = geometry.clone();
  for (const name of STILL) {
    copy.deleteAttribute(name);
  }
  copy.morphAttributes = {};

  for (const [name, attribute] of Object.entries(copy.attributes)) {
    const plain =
      attribute instanceof THREE.BufferAttribute &&
      attribute.array instanceof Float32Array &&
      !attribute.normalized;
    if (plain) {
      continue;
    }
    const { count, itemSize } = attribute;
    const values = new Float32Array(count * itemSize);
    for (let index = 0; index < count; index += 1) {
      for (let component = 0; component < itemSize; component += 1) {
        // Read as the number it stands for: a fraction for a normalized integer.
        values[index * itemSize + component] = attribute.getComponent(index, component);
      }
    }
    copy.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  }

  return copy;
}

/** `pieces` as one geometry with a group each, or `null` when they cannot be merged. */
function merged(pieces: readonly PropPart[]): PropPart[] | null {
  if (pieces.length < 2 || pieces.some(({ material }) => Array.isArray(material))) {
    return null;
  }
  const geometry = mergeGeometries(
    pieces.map((piece) => piece.geometry),
    true,
  );
  if (!geometry) {
    return null;
  }
  for (const piece of pieces) {
    piece.geometry.dispose();
  }

  return [{ geometry, material: pieces.map((piece) => piece.material as THREE.Material) }];
}

/**
 * Every mesh in `scene` (a loaded model), placed as the scene places it, as a shape to copy:
 * baked into the scene's frame, so a model quantized by shrinking (its way back in its node's
 * place and scale) comes out in its own units. `null` for a scene with no mesh.
 */
export function propShape(scene: THREE.Object3D): PropShape | null {
  scene.updateMatrixWorld(true);
  const toScene = scene.matrixWorld.clone().invert();
  const pieces: PropPart[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      const geometry = inFloats(object.geometry as THREE.BufferGeometry);
      geometry.applyMatrix4(toScene.clone().multiply(object.matrixWorld));
      pieces.push({ geometry, material: object.material as PropPart['material'] });
    }
  });
  if (pieces.length === 0) {
    return null;
  }

  const parts = merged(pieces) ?? pieces;
  const bounds = new THREE.Box3();
  for (const { geometry } of parts) {
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox ?? new THREE.Box3());
  }

  return {
    parts,
    bounds: {
      min: { x: bounds.min.x, y: bounds.min.y, z: bounds.min.z },
      max: { x: bounds.max.x, y: bounds.max.y, z: bounds.max.z },
    },
  };
}

export interface CreatePropMeshesParams {
  shape: PropShape;
  /** Every box the prop fills: the blocks that name it, and its decor. */
  boxes: readonly Box[];
  fit: PropFit;
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Every copy of a prop, fitted to each of `boxes` (`propPlacements`): one `InstancedMesh` for
 * each part of its shape, so one for a model of one mesh, however many boxes.
 */
export function createPropMeshes({
  shape,
  boxes,
  fit,
}: CreatePropMeshesParams): THREE.InstancedMesh[] {
  const placements = boxes.flatMap((box) => propPlacements({ model: shape.bounds, box, fit }));
  if (placements.length === 0) {
    return [];
  }

  const matrix = new THREE.Matrix4();
  const turn = new THREE.Quaternion();
  const place = new THREE.Vector3();
  const size = new THREE.Vector3();

  return shape.parts.map(({ geometry, material }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
    placements.forEach(({ position, turn: angle, scale }, index) => {
      matrix.compose(
        place.set(position.x, position.y, position.z),
        turn.setFromAxisAngle(UP, angle),
        size.set(scale.x, scale.y, scale.z),
      );
      mesh.setMatrixAt(index, matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    // Round every copy, so the whole is culled only when none of it is in view.
    mesh.computeBoundingBox();
    mesh.computeBoundingSphere();
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  });
}

/** Let go of a shape's geometries, materials and textures. */
export function disposeShape(shape: PropShape): void {
  for (const { geometry, material } of shape.parts) {
    geometry.dispose();
    for (const each of [material].flat()) {
      for (const value of Object.values(each)) {
        if (value instanceof THREE.Texture) {
          value.dispose();
        }
      }
      each.dispose();
    }
  }
}

export interface LoadPropShapeParams {
  url: string;
  store: AssetStore;
}

/**
 * The model at `url`, from `store`, as a shape: its bytes held in the store until `release` is
 * called (as a character's are), so a game started again on the same page fetches nothing.
 */
export async function loadPropShape({ url, store }: LoadPropShapeParams): Promise<PropShape> {
  const file = await store.hold(url);
  const gltf = await new GLTFLoader().parseAsync(file, '');
  // Its materials go into the shape as they are: their textures with them, showing the file's
  // maps, which are on the card once however many shapes are made of it.
  sharpenTextures(gltf.scene);
  shareMaps(gltf, file);
  const shape = propShape(gltf.scene);
  // The scene's own geometries were copied; their numbers can go.
  gltf.scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      (object.geometry as THREE.BufferGeometry).dispose();
    }
  });
  if (!shape) {
    throw new Error(`${url} has no mesh in it`);
  }

  return shape;
}
