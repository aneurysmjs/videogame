import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { shareMaps } from '@/modules/game/engine/sharedMaps';
import { sharpenTextures } from '@/modules/game/engine/textures';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import type { Block } from '@/modules/game/lib/level';
import { mapPlace } from '@/modules/game/lib/surface';

/**
 * A surface drawn (`lib/surface.ts`): its maps as a material, and what wears it as meshes whose
 * maps repeat by the metre.
 *
 * The maps come in a `.glb` like every model's (one material on a square), so they are fetched,
 * held, budgeted and shared as a model's are, and the material is three.js's own, read from the
 * file: no shader of ours. What makes them tile is where each corner is on them (`mapPlace`),
 * worked out as the mesh is made from where the corner is in the world.
 */

/** What the meshes of a level's dressed blocks are called, for whoever looks for one in the scene. */
export const DRESSED_NAME = 'dressed';

/** What the mesh of a level's dressed floor is called. */
export const FLOOR_NAME = 'floor';

export interface LoadSurfaceParams {
  url: string;
  store: AssetStore;
}

/** A model's material as its file gives it. */
function isStandard(material: THREE.Material): material is THREE.MeshStandardMaterial {
  return (material as THREE.MeshStandardMaterial).isMeshStandardMaterial === true;
}

/**
 * The surface at `url`, from `store`, as the material its maps make: its bytes held in the store
 * until whoever asked lets go (as a prop's are). Its maps repeat, and every corner drawn with it
 * has a colour: white where nothing tints it.
 */
export async function loadSurface({
  url,
  store,
}: LoadSurfaceParams): Promise<THREE.MeshStandardMaterial> {
  const file = await store.hold(url);
  const gltf = await new GLTFLoader().parseAsync(file, '');
  let found: THREE.MeshStandardMaterial | null = null;
  gltf.scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      const [material] = [object.material as THREE.Material | THREE.Material[]].flat();
      found ??= isStandard(material) ? material : null;
    }
  });
  const material = found as THREE.MeshStandardMaterial | null;
  if (!material) {
    throw new Error(`${url} has no material in it`);
  }

  sharpenTextures(gltf.scene);
  for (const value of Object.values(material)) {
    if (value instanceof THREE.Texture) {
      value.wrapS = THREE.RepeatWrapping;
      value.wrapT = THREE.RepeatWrapping;
    }
  }
  shareMaps(gltf, file);
  // The file's square was only there to carry the material.
  gltf.scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      (object.geometry as THREE.BufferGeometry).dispose();
    }
  });
  material.vertexColors = true;

  return material;
}

/** Let go of a surface's material and its maps. */
export function disposeSurface(material: THREE.MeshStandardMaterial): void {
  for (const value of Object.values(material)) {
    if (value instanceof THREE.Texture) {
      value.dispose();
    }
  }
  material.dispose();
}

/** How a surface is laid on what wears it. */
export interface Laid {
  /** Metres one repeat covers (`SurfaceDefinition.tile`). */
  tile: number;
  /** Whether a block's own colour tints it (`SurfaceDefinition.tinted`). */
  tinted: boolean;
}

const WHITE = new THREE.Color('#ffffff');

/**
 * Every one of `blocks` in one mesh drawn with a surface's `material`: the boxes `blocksMesh`
 * draws, corner for corner, each corner placed on the maps by where it is in the world, and
 * coloured its block's colour where the surface is tinted. One draw call for them all, and one
 * more into the sun's shadow map, whatever their sizes. `null` with no blocks.
 */
export function dressedBlocks(
  blocks: readonly Block[],
  material: THREE.MeshStandardMaterial,
  { tile, tinted }: Laid,
): THREE.Mesh | null {
  if (blocks.length === 0) {
    return null;
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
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
    const position = box.getAttribute('position');
    const normal = box.getAttribute('normal');
    positions.push(...position.array);
    normals.push(...normal.array);
    color.set(tinted ? block.color : WHITE);
    for (let corner = 0; corner < position.count; corner++) {
      const { u, v } = mapPlace(
        { x: position.getX(corner), y: position.getY(corner), z: position.getZ(corner) },
        { x: normal.getX(corner), y: normal.getY(corner), z: normal.getZ(corner) },
        tile,
      );
      uvs.push(u, v);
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
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = DRESSED_NAME;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  return mesh;
}

/**
 * A level's floor drawn with a surface's `material`: the square from `-halfExtent` to
 * `+halfExtent`, flat at the level of the ground, its maps repeated every `tile` metres from the
 * middle of the level. Shadows fall on it and it casts none, as the plain floor.
 */
export function dressedFloor(
  halfExtent: number,
  material: THREE.MeshStandardMaterial,
  tile: number,
): THREE.Mesh {
  const up = { x: 0, y: 1, z: 0 };
  const corners = [
    { x: -halfExtent, y: 0, z: halfExtent },
    { x: halfExtent, y: 0, z: halfExtent },
    { x: -halfExtent, y: 0, z: -halfExtent },
    { x: halfExtent, y: 0, z: -halfExtent },
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      corners.flatMap(({ x, y, z }) => [x, y, z]),
      3,
    ),
  );
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      corners.flatMap(() => [up.x, up.y, up.z]),
      3,
    ),
  );
  geometry.setAttribute(
    'uv',
    new THREE.Float32BufferAttribute(
      corners.flatMap((corner) => {
        const { u, v } = mapPlace(corner, up, tile);
        return [u, v];
      }),
      2,
    ),
  );
  geometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(
      corners.flatMap(() => [WHITE.r, WHITE.g, WHITE.b]),
      3,
    ),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3]);

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = FLOOR_NAME;
  mesh.receiveShadow = true;

  return mesh;
}
