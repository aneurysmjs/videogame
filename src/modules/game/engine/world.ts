import * as THREE from 'three';
import { createLights, type Lights } from '@/modules/game/engine/look';
import {
  createPropMeshes,
  disposeShape,
  loadPropShape,
  type PropShape,
} from '@/modules/game/engine/props';
import { shadowDepthFor } from '@/modules/game/engine/shadowDepth';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { PropModels } from '@/modules/game/infra/propModels';
import type { Decor, PropDefinition } from '@/modules/game/lib/content';
import type { Block, Box, Level } from '@/modules/game/lib/level';

/** What `createWorld` draws: a level, and its decor if it has any. */
export interface DrawnLevel extends Level {
  decor?: readonly Decor[];
}

export interface CreateWorldParams {
  /** Every prop there is (`content.props`): a block names one by its id. */
  props?: readonly PropDefinition[];
  /** Each prop's model, by the prop's id (`propModelsOf`). */
  models?: PropModels;
  /** Where the models' bytes come from; without one, nothing is fetched and boxes are drawn. */
  store?: AssetStore;
}

export interface World {
  root: THREE.Group;
  /** The sky's light and the sun, in `root`: a look says how strong each is (`engine/look.ts`). */
  lights: Lights;
  /**
   * Settles once every prop the level names is drawn, or is found to have no model or a file
   * that does not load (its blocks are then drawn as boxes, and it is reported in the console).
   */
  ready: Promise<void>;
  /** Let go of the props' models and their files in the store. */
  dispose(): void;
}

/** A block drawn as its box, in its colour. */
function boxMesh(block: Block): THREE.Mesh {
  const width = block.max.x - block.min.x;
  const height = block.max.y - block.min.y;
  const depth = block.max.z - block.min.z;

  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, depth),
    new THREE.MeshStandardMaterial({ color: block.color, roughness: 0.8 }),
  );
  mesh.position.set(block.min.x + width / 2, block.min.y + height / 2, block.min.z + depth / 2);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return mesh;
}

/** One prop's place in the level: the boxes it fills, and the boxes drawn until it is in. */
interface PropUse {
  boxes: Box[];
  standIns: THREE.Mesh[];
}

/**
 * Draws a level: floor, blocks, lights and sky. Colliders come from the same `Level` data. A
 * block that names a prop is drawn as the prop's model fitted to its box (`engine/props.ts`), as
 * its box until the model is in, and for good without one; decor is drawn once its model is in.
 */
export function createWorld(
  level: DrawnLevel,
  { props = [], models = {}, store }: CreateWorldParams = {},
): World {
  const world = new THREE.Group();
  const size = level.halfExtent * 2;

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ color: '#8fb57a', roughness: 1 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  world.add(floor);

  // One line per unit: makes speed and distance readable while moving.
  const grid = new THREE.GridHelper(size, size, '#6f9460', '#7ea56d');
  grid.position.y = 0.01;
  world.add(grid);

  const uses = new Map<string, PropUse>();
  const useOf = (prop: string): PropUse => {
    const use = uses.get(prop) ?? { boxes: [], standIns: [] };
    uses.set(prop, use);
    return use;
  };
  for (const block of level.blocks) {
    const mesh = boxMesh(block);
    world.add(mesh);
    if (block.prop !== undefined) {
      const use = useOf(block.prop);
      use.boxes.push(block);
      use.standIns.push(mesh);
    }
  }
  for (const piece of level.decor ?? []) {
    useOf(piece.prop).boxes.push(piece);
  }

  const lights = createLights();
  world.add(lights.sky);

  const { sun } = lights;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  // The shadow camera covers the whole map, so shadows never pop in as the player moves.
  const shadowCamera = sun.shadow.camera;
  shadowCamera.left = -level.halfExtent;
  shadowCamera.right = level.halfExtent;
  shadowCamera.top = level.halfExtent;
  shadowCamera.bottom = -level.halfExtent;
  shadowCamera.near = 1;
  shadowCamera.far = 80;
  sun.shadow.bias = -0.0005;
  world.add(sun);

  let disposed = false;
  const shapes: PropShape[] = [];
  const held: string[] = [];
  /** What the props' copies cast their shadows with: one for each prop (`shadowDepthFor`). */
  const depths: THREE.Material[] = [];

  /** Draw `prop` as its model, in place of its blocks' boxes, once the model is in. */
  const dress = async (prop: string, use: PropUse): Promise<void> => {
    const definition = props.find(({ id }) => id === prop);
    const url = models[prop] ?? null;
    if (!definition || url === null || !store) {
      return;
    }
    held.push(url);
    try {
      const shape = await loadPropShape({ url, store });
      if (disposed) {
        disposeShape(shape);
        return;
      }
      shapes.push(shape);
      const meshes = createPropMeshes({ shape, boxes: use.boxes, fit: definition.fit });
      depths.push(shadowDepthFor(meshes));
      for (const mesh of meshes) {
        world.add(mesh);
      }
      for (const standIn of use.standIns) {
        world.remove(standIn);
        standIn.geometry.dispose();
        (standIn.material as THREE.Material).dispose();
      }
    } catch (error) {
      console.warn(`The prop "${prop}" is drawn as its boxes:`, error);
    }
  };

  const ready = Promise.all([...uses].map(([prop, use]) => dress(prop, use))).then(() => {});

  return {
    root: world,
    lights,
    ready,
    dispose() {
      disposed = true;
      for (const shape of shapes.splice(0)) {
        disposeShape(shape);
      }
      for (const depth of depths.splice(0)) {
        depth.dispose();
      }
      for (const url of held.splice(0)) {
        store?.release(url);
      }
    },
  };
}
