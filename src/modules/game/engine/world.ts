import * as THREE from 'three';
import { createLights, type Lights } from '@/modules/game/engine/look';
import {
  createPropMeshes,
  disposeShape,
  loadPropShape,
  type PropShape,
} from '@/modules/game/engine/props';
import { shadowDepthFor } from '@/modules/game/engine/shadowDepth';
import {
  disposeSurface,
  dressedBlocks,
  dressedFloor,
  loadSurface,
} from '@/modules/game/engine/surfaces';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { PropModels } from '@/modules/game/infra/propModels';
import type { SurfaceModels } from '@/modules/game/infra/surfaces';
import type { Decor, PropDefinition } from '@/modules/game/lib/content';
import type { Block, Box, Level } from '@/modules/game/lib/level';
import { SHADOWS_AS_EVER, type SunShadows } from '@/modules/game/lib/quality';
import { fitSun } from '@/modules/game/lib/sunFit';
import {
  blocksWorn,
  type LevelDress,
  surfacesWorn,
  type SurfaceDefinition,
} from '@/modules/game/lib/surface';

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
  /** What the level wears (`lib/surface.ts`): nothing unless given. */
  worn?: Worn;
}

/** What a level wears, and what there is to wear. */
export interface Worn {
  /** The level's dress (`dressOf`). */
  dress: LevelDress;
  /** Every surface there is: a dress names one by its id. */
  surfaces: readonly SurfaceDefinition[];
  /** Each surface's maps, by the surface's id (`surfaceModelsOf`). */
  models: SurfaceModels;
}

export interface World {
  root: THREE.Group;
  /** The sky's light and the sun, in `root`: a look says how strong each is (`engine/look.ts`). */
  lights: Lights;
  /**
   * Settles once every prop the level names is drawn, or is found to have no model or a file
   * that does not load (its blocks are then drawn as boxes, and it is reported in the console),
   * and every surface it wears is drawn, or its floor and blocks left plain the same way.
   */
  ready: Promise<void>;
  /** Let go of the props' models and the surfaces, their files in the store, and the sun's shadow map. */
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

/** What the mesh of a level's plain blocks is called, for whoever looks for it in the scene. */
export const BLOCKS_NAME = 'blocks';

/**
 * Every one of `blocks` in one mesh, each a box in its colour where it stands: one draw call
 * for them all, and one more into the sun's shadow map, where each was a draw of its own in both
 * (phase 6 of the rendering plan: 26 blocks were 38 draws of one player's 99 a frame). For the
 * blocks that name no prop: they never change, and nothing asks for one by itself. `null` with
 * no blocks.
 *
 * The same boxes as `boxMesh` draws, corner for corner, moved to their places as the mesh is
 * made, and lit the same: a block's colour is its corners' (`vertexColors`) where it was its
 * material's. Drawn whenever any of the level is in view, whichever way the camera faces: 12
 * triangles a block the card clips where three.js culled a box out of view.
 */
export function blocksMesh(blocks: readonly Block[]): THREE.Mesh | null {
  if (blocks.length === 0) {
    return null;
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const color = new THREE.Color();

  for (const block of blocks) {
    const width = block.max.x - block.min.x;
    const height = block.max.y - block.min.y;
    const depth = block.max.z - block.min.z;
    const box = new THREE.BoxGeometry(width, height, depth).translate(
      block.min.x + width / 2,
      block.min.y + height / 2,
      block.min.z + depth / 2,
    );
    const first = positions.length / 3;
    positions.push(...box.getAttribute('position').array);
    normals.push(...box.getAttribute('normal').array);
    color.set(block.color);
    for (let corner = 0; corner < box.getAttribute('position').count; corner++) {
      colors.push(color.r, color.g, color.b);
    }
    for (const corner of box.getIndex()!.array) {
      indices.push(first + corner);
    }
    box.dispose();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);

  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ roughness: 0.8, vertexColors: true }),
  );
  mesh.name = BLOCKS_NAME;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return mesh;
}

/** One prop's place in the level: the boxes it fills, and the boxes drawn until it is in. */
interface PropUse {
  boxes: Box[];
  standIns: THREE.Mesh[];
}

/** Let go of a mesh made here for one place: its geometry, and its material where it is its own. */
function discard(mesh: THREE.Object3D, ownMaterial: boolean): void {
  const drawn = mesh as THREE.Mesh;
  drawn.geometry?.dispose();
  if (ownMaterial) {
    for (const material of [drawn.material ?? []].flat()) {
      material.dispose();
    }
  }
}

/**
 * Draws a level: floor, blocks, lights and sky. Colliders come from the same `Level` data. The
 * blocks that name no prop are one mesh (`blocksMesh`). A block that names a prop is drawn as
 * the prop's model fitted to its box (`engine/props.ts`), as its box until the model is in, and
 * for good without one; decor is drawn once its model is in.
 *
 * What the level wears (`worn`) is drawn the same way: the floor and the blocks of each surface
 * plain until the surface's maps are in, then the floor as one mesh with them and the blocks
 * that wear a surface as one mesh a surface (`engine/surfaces.ts`); plain for good where a
 * surface has no maps or its file does not load. A dressed floor has no grid of lines over it:
 * its maps say how far and how fast. With nothing worn, what is made is what was made before
 * there were surfaces, mesh for mesh.
 */
export function createWorld(
  level: DrawnLevel,
  { props = [], models = {}, store, sun: shadows = SHADOWS_AS_EVER, worn }: CreateWorldParams = {},
): World {
  const world = new THREE.Group();
  const size = level.halfExtent * 2;
  /** The surfaces the level wears that can be drawn: defined, their maps there, a store to fetch them. */
  const drawable = worn
    ? surfacesWorn(worn.dress).filter(
        (id) =>
          store !== undefined &&
          worn.surfaces.some((surface) => surface.id === id) &&
          (worn.models[id] ?? null) !== null,
      )
    : [];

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
  const sorted = worn
    ? blocksWorn(level.blocks, worn.dress, drawable)
    : { plain: level.blocks.filter((block) => block.prop === undefined), dressed: {} };
  const plain = blocksMesh(sorted.plain);
  if (plain) {
    world.add(plain);
  }
  /** The blocks of each surface, drawn plain until its maps are in. */
  const waiting = new Map<string, THREE.Mesh | null>(
    Object.entries(sorted.dressed).map(([surface, blocks]) => [surface, blocksMesh(blocks)]),
  );
  for (const mesh of waiting.values()) {
    if (mesh) {
      world.add(mesh);
    }
  }
  for (const block of level.blocks) {
    if (block.prop !== undefined) {
      // A box of its own: it goes once the prop's model is in.
      const mesh = boxMesh(block);
      world.add(mesh);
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

  /** The surfaces' materials, as loaded. */
  const laid: THREE.MeshStandardMaterial[] = [];

  /** Draw what wears `id` with its maps, in place of its plain meshes, once they are in. */
  const lay = async (id: string): Promise<void> => {
    const surface = worn?.surfaces.find((each) => each.id === id);
    const url = worn?.models[id] ?? null;
    if (!worn || !surface || url === null || !store) {
      return;
    }
    held.push(url);
    try {
      const material = await loadSurface({ url, store });
      if (disposed) {
        disposeSurface(material);
        return;
      }
      laid.push(material);
      const blocks = dressedBlocks(sorted.dressed[id] ?? [], material, surface);
      if (blocks) {
        world.add(blocks);
      }
      const standIn = waiting.get(id);
      if (standIn) {
        world.remove(standIn);
        discard(standIn, true);
      }
      if (worn.dress.floor === id) {
        world.add(dressedFloor(level.halfExtent, material, surface.tile));
        world.remove(floor, grid);
        discard(floor, true);
        grid.dispose();
      }
    } catch (error) {
      console.warn(`The surface "${id}" is not drawn, and what wears it is plain:`, error);
    }
  };

  const ready = Promise.all([
    ...[...uses].map(([prop, use]) => dress(prop, use)),
    ...drawable.map(lay),
  ]).then(() => {});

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
      for (const material of laid.splice(0)) {
        disposeSurface(material);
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
