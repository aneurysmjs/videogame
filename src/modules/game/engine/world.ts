import * as THREE from 'three';
import type { Level } from '@/modules/game/lib/level';

/** Draws a level: floor, blocks, lights and sky. Colliders come from the same `Level` data. */
export function createWorld(level: Level): THREE.Group {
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

  for (const block of level.blocks) {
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
    world.add(mesh);
  }

  world.add(new THREE.HemisphereLight('#cfe8ff', '#5d7a4a', 1.2));

  const sun = new THREE.DirectionalLight('#fff4e0', 2);
  sun.position.set(15, 25, 10);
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

  return world;
}
