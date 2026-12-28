import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BLOCKS_NAME, blocksMesh, createWorld } from '@/modules/game/engine/world';
import { TEST_LEVEL, TEST_PROP } from '@/modules/game/lib/fixtures';
import type { Block } from '@/modules/game/lib/level';
import { SHADOWS_AS_EVER } from '@/modules/game/lib/quality';
import { fitSun } from '@/modules/game/lib/sunFit';

/** Each corner of the level's slab, floor and `height` above it. */
const cornersOf = (halfExtent: number, height: number) =>
  [-halfExtent, halfExtent].flatMap((x) =>
    [-halfExtent, halfExtent].flatMap((z) => [0, height].map((y) => new THREE.Vector3(x, y, z))),
  );

/** `point` as the sun's shadow camera sees it, each side of its box from -1 to 1. */
function seenBy(sun: THREE.DirectionalLight, point: THREE.Vector3): THREE.Vector3 {
  sun.updateMatrixWorld();
  sun.target.updateMatrixWorld();
  // As three.js does when it makes the map, with the first frame.
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.updateMatrices(sun);

  return point.clone().project(sun.shadow.camera);
}

describe('createWorld, the sun’s shadows', () => {
  it('draws them as a game always did unless told: 2048 px over the level’s square, upright', () => {
    const world = createWorld(TEST_LEVEL);
    const { sun } = world.lights;
    const { camera, mapSize, bias } = sun.shadow;

    expect(sun.castShadow).toBe(true);
    expect(mapSize.toArray()).toEqual([2048, 2048]);
    expect([camera.left, camera.right, camera.bottom, camera.top]).toEqual([
      -TEST_LEVEL.halfExtent,
      TEST_LEVEL.halfExtent,
      -TEST_LEVEL.halfExtent,
      TEST_LEVEL.halfExtent,
    ]);
    expect([camera.near, camera.far]).toEqual([1, 80]);
    expect(camera.up.toArray()).toEqual([0, 1, 0]);
    expect(bias).toBe(-0.0005);
    world.dispose();
  });

  it('is the same given the shadows a game always had', () => {
    const asEver = createWorld(TEST_LEVEL, { sun: SHADOWS_AS_EVER });
    const plain = createWorld(TEST_LEVEL);

    const { camera, mapSize, bias } = asEver.lights.sun.shadow;
    const was = plain.lights.sun.shadow;

    expect(mapSize).toEqual(was.mapSize);
    expect(bias).toBe(was.bias);
    expect(camera.up).toEqual(was.camera.up);
    expect([camera.left, camera.right, camera.bottom, camera.top, camera.near, camera.far]).toEqual(
      [
        was.camera.left,
        was.camera.right,
        was.camera.bottom,
        was.camera.top,
        was.camera.near,
        was.camera.far,
      ],
    );
    asEver.dispose();
    plain.dispose();
  });

  it('takes a larger map over the same square', () => {
    const world = createWorld(TEST_LEVEL, { sun: { mapSize: 4096, fitted: false } });
    const { camera, mapSize } = world.lights.sun.shadow;

    expect(mapSize.toArray()).toEqual([4096, 4096]);
    expect(camera.right).toBe(TEST_LEVEL.halfExtent);
    world.dispose();
  });

  it('fitted, holds the whole level in its map: every corner, and what stands tall on it', () => {
    const world = createWorld(TEST_LEVEL, { sun: { mapSize: 4096, fitted: true } });
    const { sun } = world.lights;
    const tallest = Math.max(...TEST_LEVEL.blocks.map((block) => block.max.y));

    for (const corner of cornersOf(TEST_LEVEL.halfExtent, tallest + 6)) {
      const seen = seenBy(sun, corner);

      expect(Math.abs(seen.x), `x of ${corner.toArray()}`).toBeLessThanOrEqual(1);
      expect(Math.abs(seen.y), `y of ${corner.toArray()}`).toBeLessThanOrEqual(1);
      expect(Math.abs(seen.z), `depth of ${corner.toArray()}`).toBeLessThanOrEqual(1);
    }
    world.dispose();
  });

  it('fitted, is the box the rule gives: turned so a side of the floor runs along the map', () => {
    const world = createWorld(TEST_LEVEL, { sun: { mapSize: 4096, fitted: true } });
    const { sun } = world.lights;
    const { camera } = sun.shadow;
    const tallest = Math.max(...TEST_LEVEL.blocks.map((block) => block.max.y));
    const box = fitSun({
      sun: sun.position,
      halfExtent: TEST_LEVEL.halfExtent,
      height: tallest + 6,
    });

    expect(camera.up.toArray()).toEqual([box.up.x, box.up.y, box.up.z]);
    expect([camera.left, camera.right, camera.bottom, camera.top, camera.near, camera.far]).toEqual(
      [box.left, box.right, box.bottom, box.top, box.near, box.far],
    );
    // As deep into the map before a surface is lit as it always was, in metres.
    expect(sun.shadow.bias * (box.far - box.near)).toBeCloseTo(-0.0005 * 79, 9);
    world.dispose();
  });

  it('upright, leaves a corner of the floor out of the map; fitted, holds it', () => {
    const corner = new THREE.Vector3(TEST_LEVEL.halfExtent, 0, -TEST_LEVEL.halfExtent);
    const asEver = createWorld(TEST_LEVEL);
    const fitted = createWorld(TEST_LEVEL, { sun: { mapSize: 2048, fitted: true } });

    const outside = seenBy(asEver.lights.sun, corner);
    const inside = seenBy(fitted.lights.sun, corner);

    expect(Math.max(Math.abs(outside.x), Math.abs(outside.y))).toBeGreaterThan(1);
    expect(Math.max(Math.abs(inside.x), Math.abs(inside.y))).toBeLessThanOrEqual(1);
    asEver.dispose();
    fitted.dispose();
  });

  it('lets go of the sun’s shadow map with the world, and may be told to twice', () => {
    const world = createWorld(TEST_LEVEL, { sun: { mapSize: 4096, fitted: true } });
    const { sun } = world.lights;
    const map = new THREE.WebGLRenderTarget(4, 4);
    const released = { map: 0 };
    map.addEventListener('dispose', () => {
      released.map += 1;
    });
    // As the renderer leaves it once it has drawn a frame.
    sun.shadow.map = map;

    world.dispose();
    world.dispose();

    expect(released.map).toBeGreaterThanOrEqual(1);
  });
});

describe('createWorld, the blocks', () => {
  /** Two blocks apart, of two colours and two sizes. */
  const BLOCKS: Block[] = [
    { kind: 'block', min: { x: -4, y: 0, z: -3 }, max: { x: -2, y: 1.5, z: -2 }, color: '#aa2020' },
    { kind: 'wall', min: { x: 3, y: 0, z: 5 }, max: { x: 3.6, y: 2.5, z: 9 }, color: '#2040c0' },
  ];

  /** The corners of block `n` of the mesh, as the card is given them. */
  function cornersOf(mesh: THREE.Mesh, n: number): THREE.Vector3[] {
    const position = mesh.geometry.getAttribute('position');

    return Array.from({ length: 24 }, (_, corner) =>
      new THREE.Vector3().fromBufferAttribute(position, n * 24 + corner),
    );
  }

  it('draws every block that names no prop in one mesh, whatever their number', () => {
    const world = createWorld(TEST_LEVEL);
    const plain = TEST_LEVEL.blocks.filter((block) => block.prop === undefined);
    const meshes = world.root.children.filter(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh,
    );
    const blocks = meshes.filter((mesh) => mesh.name === BLOCKS_NAME);

    expect(plain.length).toBeGreaterThan(1);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].geometry.getAttribute('position').count).toBe(plain.length * 24);
    expect(blocks[0].geometry.getIndex()?.count).toBe(plain.length * 36);
    // The floor, the mesh of the blocks, and a box for each block that names a prop.
    expect(meshes).toHaveLength(2 + TEST_LEVEL.blocks.length - plain.length);
    world.dispose();
  });

  it('puts each block where its own box was drawn, corner for corner', () => {
    const mesh = blocksMesh(BLOCKS)!;

    for (const [n, block] of BLOCKS.entries()) {
      const width = block.max.x - block.min.x;
      const height = block.max.y - block.min.y;
      const depth = block.max.z - block.min.z;
      // The block as it was drawn before: a box of its size, moved to its middle.
      const box = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth));
      box.position.set(block.min.x + width / 2, block.min.y + height / 2, block.min.z + depth / 2);
      box.updateMatrixWorld();
      const position = box.geometry.getAttribute('position');
      const normal = box.geometry.getAttribute('normal');
      const merged = mesh.geometry.getAttribute('normal');

      for (const [corner, at] of cornersOf(mesh, n).entries()) {
        const was = new THREE.Vector3()
          .fromBufferAttribute(position, corner)
          .applyMatrix4(box.matrixWorld);
        expect(at.distanceTo(was)).toBeLessThan(1e-5);
        expect(new THREE.Vector3().fromBufferAttribute(merged, n * 24 + corner)).toEqual(
          new THREE.Vector3().fromBufferAttribute(normal, corner),
        );
      }
      // Its faces are the box's own, in its order: the same triangles.
      const index = mesh.geometry.getIndex()!;
      const boxIndex = box.geometry.getIndex()!;
      for (let corner = 0; corner < 36; corner++) {
        expect(index.getX(n * 36 + corner)).toBe(n * 24 + boxIndex.getX(corner));
      }
    }
    // Where the mesh is said to be holds every block: it is culled only with them all.
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox?.min.toArray()).toEqual([-4, 0, -3]);
    expect(mesh.geometry.boundingBox?.max.x).toBeCloseTo(3.6);
    expect(mesh.geometry.boundingBox?.max.z).toBe(9);
  });

  it('gives each block its colour at its corners, as light, and lights them all as one was', () => {
    const mesh = blocksMesh(BLOCKS)!;
    const color = mesh.geometry.getAttribute('color');
    const material = mesh.material as THREE.MeshStandardMaterial;

    for (const [n, block] of BLOCKS.entries()) {
      const wanted = new THREE.Color(block.color);
      for (let corner = 0; corner < 24; corner++) {
        const at = new THREE.Color().fromBufferAttribute(color, n * 24 + corner);
        expect(at.r).toBeCloseTo(wanted.r, 6);
        expect(at.g).toBeCloseTo(wanted.g, 6);
        expect(at.b).toBeCloseTo(wanted.b, 6);
      }
    }
    expect(material.vertexColors).toBe(true);
    expect(material.roughness).toBe(0.8);
    // White itself: a corner's colour is multiplied in, and shows as it is.
    expect(material.color.getHexString()).toBe('ffffff');
    expect(mesh.castShadow).toBe(true);
    expect(mesh.receiveShadow).toBe(true);
  });

  it('leaves the blocks that name a prop out of the mesh: each keeps a box of its own', () => {
    const named: Block = { ...BLOCKS[1], prop: TEST_PROP.id };
    const world = createWorld({ ...TEST_LEVEL, blocks: [BLOCKS[0], named] });
    const meshes = world.root.children.filter(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh,
    );
    const blocks = meshes.find((mesh) => mesh.name === BLOCKS_NAME);
    const boxes = meshes.filter((mesh) => mesh.geometry instanceof THREE.BoxGeometry);

    expect(blocks?.geometry.getAttribute('position').count).toBe(24);
    expect(boxes).toHaveLength(1);
    expect(boxes[0].position.toArray()).toEqual([3.3, 1.25, 7].map((n) => expect.closeTo(n)));
    world.dispose();
  });

  it('draws no mesh of blocks for a level with none', () => {
    expect(blocksMesh([])).toBeNull();
    const world = createWorld({ ...TEST_LEVEL, blocks: [] });

    expect(world.root.children.some((child) => child.name === BLOCKS_NAME)).toBe(false);
    world.dispose();
  });
});
