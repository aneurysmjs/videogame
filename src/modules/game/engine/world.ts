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
import { SHADOWS_AS_EVER, type SunShadows } from '@/modules/game/lib/quality';
import { fitSun } from '@/modules/game/lib/sunFit';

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
  /** How the sun's shadows are drawn (a tier's, `Quality.sun`): as they always were unless given. */
  sun?: SunShadows;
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
  /** Let go of the props' models, their files in the store, and the sun's shadow map. */
  dispose(): void;
}

/**
 * How far the sun's shadow reaches into its map's depth before a surface is lit, of the map's
 * whole depth: what keeps a lit surface from shadowing itself. The box a game always had is 79 m
 * deep, so this is some 4 cm; a fitted box (`fitSun`) is given the same 4 cm of its own depth.
 */
const SHADOW_BIAS = { share: -0.0005, depth: 79 } as const;

/**
 * Metres above the tallest block that something still casts a shadow, on a map fitted to the
 * level: a drone over a player who stands on a block, a jump, a grenade's arc.
 */
const SHADOW_HEADROOM = 6;

/** How high above the floor a level's shadows are cast from, on a map fitted to it. */
function castersHeight(level: Level): number {
  return (
    level.blocks.reduce((tallest, block) => Math.max(tallest, block.max.y), 0) + SHADOW_HEADROOM
  );
}

/**
 * Set the sun's shadow up: one map of the whole level, so shadows never pop in as the player
 * moves and no edge swims. As a game always drew it, the map shows the level's half extent each
 * way from where the sun looks, upright: on the largest level two corners are outside it. Fitted
 * (`fitSun`), it is turned and sized to hold the whole level.
 */
function castShadows(sun: THREE.DirectionalLight, level: Level, { mapSize, fitted }: SunShadows) {
  sun.castShadow = true;
  sun.shadow.mapSize.set(mapSize, mapSize);
  const camera = sun.shadow.camera;

  if (!fitted) {
    camera.left = -level.halfExtent;
    camera.right = level.halfExtent;
    camera.top = level.halfExtent;
    camera.bottom = -level.halfExtent;
    camera.near = 1;
    camera.far = 80;
    sun.shadow.bias = SHADOW_BIAS.share;
    return;
  }

  const box = fitSun({
    sun: sun.position,
    halfExtent: level.halfExtent,
    height: castersHeight(level),
  });
  camera.up.set(box.up.x, box.up.y, box.up.z);
  camera.left = box.left;
  camera.right = box.right;
  camera.top = box.top;
  camera.bottom = box.bottom;
  camera.near = box.near;
  camera.far = box.far;
  sun.shadow.bias = (SHADOW_BIAS.share * SHADOW_BIAS.depth) / (box.far - box.near);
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
  { props = [], models = {}, store, sun: shadows = SHADOWS_AS_EVER }: CreateWorldParams = {},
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
  castShadows(sun, level, shadows);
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
      // The sun's shadow map: a colour and a depth of 4 bytes a pixel each, 75 MB of the
      // GPU's memory at 3072 pixels a side.
      sun.dispose();
    },
  };
}
