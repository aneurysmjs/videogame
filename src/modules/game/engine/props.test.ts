import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createPropMeshes, type PropShape, propShape } from '@/modules/game/engine/props';
import { BLOCKS_NAME, createWorld, type DrawnLevel } from '@/modules/game/engine/world';
import { shrinkModel } from '@/modules/game/infra/assetShrink';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { testProp } from '@/modules/game/infra/testModel';
import type { Decor } from '@/modules/game/lib/content';
import { TEST_PROP } from '@/modules/game/lib/fixtures';
import { at, block, type Block, type Box } from '@/modules/game/lib/level';

/** A box `[w, h, d]` standing on the floor, its corner at `x, z`. */
function boxAt(x: number, z: number, [w, h, d]: readonly number[]): Box {
  return { min: { x, y: 0, z }, max: { x: x + w, y: h, z: z + d } };
}

/** Where a copy of an instanced mesh is drawn: its part's box, moved by its matrix. */
function drawnBox(mesh: THREE.InstancedMesh, index: number): Box {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(index, matrix);
  mesh.geometry.computeBoundingBox();
  const box = (mesh.geometry.boundingBox ?? new THREE.Box3()).clone().applyMatrix4(matrix);
  return { min: { ...box.min }, max: { ...box.max } };
}

function expectBox(actual: Box, expected: Box): void {
  for (const corner of ['min', 'max'] as const) {
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(actual[corner][axis], `${corner}.${axis}`).toBeCloseTo(expected[corner][axis], 5);
    }
  }
}

/** A model of two parts: a box at its origin, and one moved and scaled by its node. */
function twoParts(): THREE.Group {
  const scene = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshBasicMaterial());
  base.position.y = 0.5;
  const top = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  top.position.set(0.5, 1.5, 0);
  top.scale.set(1, 2, 1);
  scene.add(base, top);
  return scene;
}

describe('propShape', () => {
  it('bakes every part where its node puts it, into one geometry a group each', () => {
    const shape = propShape(twoParts()) as PropShape;

    expect(shape.parts).toHaveLength(1);
    expect(shape.parts[0].geometry.groups).toHaveLength(2);
    expect(shape.parts[0].material).toHaveLength(2);
    expectBox(shape.bounds, { min: { x: -1, y: 0, z: -0.5 }, max: { x: 1, y: 2.5, z: 0.5 } });
  });

  it('reads quantized points as the numbers they stand for', () => {
    // As shrinking leaves a still mesh: 16-bit fractions, the way back in its node's scale.
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Int16Array([-32767, 0, 0, 32767, 32767, 32767]), 3, true),
    );
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    mesh.scale.setScalar(4);
    const scene = new THREE.Group().add(mesh);

    const shape = propShape(scene) as PropShape;

    expect(shape.parts[0].geometry.getAttribute('position').array).toBeInstanceOf(Float32Array);
    expectBox(shape.bounds, { min: { x: -4, y: 0, z: 0 }, max: { x: 4, y: 4, z: 4 } });
  });

  it('finds nothing to copy in a scene with no mesh', () => {
    expect(propShape(new THREE.Group())).toBeNull();
  });
});

describe('createPropMeshes', () => {
  it('draws thirty blocks sharing a prop as one instanced mesh, each copy in its box', () => {
    const shape = propShape(twoParts()) as PropShape;
    const boxes = Array.from({ length: 30 }, (_, index) =>
      boxAt((index % 6) * 3, Math.floor(index / 6) * 3, [1 + (index % 3), 1, 0.5]),
    );

    const meshes = createPropMeshes({ shape, boxes, fit: 'stretch' });

    expect(meshes).toHaveLength(1);
    expect(meshes[0].count).toBe(30);
    boxes.forEach((box, index) => expectBox(drawnBox(meshes[0], index), box));
  });

  it('turns a model to lie along a block that runs the other way', () => {
    const shape = propShape(twoParts()) as PropShape;
    const box = boxAt(0, 0, [0.8, 2.6, 6]);

    const [mesh] = createPropMeshes({ shape, boxes: [box], fit: 'stretch' });
    const turn = new THREE.Euler().setFromRotationMatrix(
      new THREE.Matrix4().extractRotation(new THREE.Matrix4().fromArray(mesh.instanceMatrix.array)),
    );

    expect(turn.y).toBeCloseTo(Math.PI / 2);
    expectBox(drawnBox(mesh, 0), box);
  });

  it('lays a tiled prop as several copies along its block', () => {
    const shape = propShape(twoParts()) as PropShape;

    const [mesh] = createPropMeshes({ shape, boxes: [boxAt(0, 0, [8, 2.5, 0.8])], fit: 'tile' });

    expect(mesh.count).toBe(4);
    expect(drawnBox(mesh, 3).max.x).toBeCloseTo(8, 5);
  });
});

/** A store that hands out `bytes` for any url, and counts who holds what. */
function storeOf(bytes: Uint8Array): AssetStore & { holding: () => number } {
  let holders = 0;
  return {
    hold: vi.fn<AssetStore['hold']>(async () => {
      holders += 1;
      return bytes.slice().buffer;
    }),
    release: vi.fn<AssetStore['release']>(() => {
      holders -= 1;
    }),
    progress: () => ({ loaded: 0, total: 0 }),
    subscribe: () => () => {},
    fetched: () => 0,
    dispose: () => {},
    holding: () => holders,
  };
}

function crate(x: number, z: number): Block {
  return {
    ...block({ x, z, width: 1, depth: 1, height: 1, color: '#806040' }),
    prop: TEST_PROP.id,
  };
}

interface LevelWithDecor extends DrawnLevel {
  decor: Decor[];
}

const LEVEL: LevelWithDecor = {
  halfExtent: 10,
  spawn: at(0, 0),
  blocks: [
    crate(-4, -4),
    crate(4, -4),
    crate(4, 4),
    block({ x: -4, z: 4, width: 2, depth: 2, height: 1, color: '#123456' }),
  ],
  enemies: [],
  decor: [{ ...boxAt(0, -6, [1, 0.5, 1]), prop: TEST_PROP.id }],
};

/** How many blocks the world's one mesh of its plain blocks draws: 24 corners a box. */
function plainBlocks(root: THREE.Object3D): number {
  const mesh = root.children.find((child) => child.name === BLOCKS_NAME) as THREE.Mesh | undefined;

  return (mesh?.geometry.getAttribute('position').count ?? 0) / 24;
}

/** The world's boxes of their own: those of the blocks that name a prop, until its model is in. */
function boxes(root: THREE.Object3D): THREE.Mesh[] {
  return root.children.filter(
    (child): child is THREE.Mesh =>
      child instanceof THREE.Mesh &&
      !(child instanceof THREE.InstancedMesh) &&
      child.geometry instanceof THREE.BoxGeometry,
  );
}

function instanced(root: THREE.Object3D): THREE.InstancedMesh[] {
  return root.children.filter(
    (child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh,
  );
}

describe('createWorld', () => {
  it('draws the blocks naming a prop, and its decor, as its model once it is in', async () => {
    // Shrunk, as `pnpm asset:add` ships it: quantized, the way back in its node.
    const { bytes } = await shrinkModel(await testProp({ textureSide: 0 }));
    const store = storeOf(bytes);
    const world = createWorld(LEVEL, {
      props: [TEST_PROP],
      models: { [TEST_PROP.id]: '/crate.glb' },
      store,
    });

    // The three crates' boxes, and the one plain block in the mesh of them all.
    expect(boxes(world.root)).toHaveLength(3);
    expect(plainBlocks(world.root)).toBe(1);
    await world.ready;

    const [mesh, ...more] = instanced(world.root);
    expect(more).toEqual([]);
    expect(mesh.count).toBe(4);
    LEVEL.blocks.slice(0, 3).forEach((each, index) => expectBox(drawnBox(mesh, index), each));
    expectBox(drawnBox(mesh, 3), LEVEL.decor[0]);
    expect(boxes(world.root)).toHaveLength(0);
    expect(plainBlocks(world.root)).toBe(1);
    expect(store.hold).toHaveBeenCalledTimes(1);

    world.dispose();
    expect(store.holding()).toBe(0);
  });

  it('keeps the boxes of a prop with no model, and of one whose file does not load', async () => {
    const missing = createWorld(LEVEL, {
      props: [TEST_PROP],
      models: {},
      store: storeOf(new Uint8Array()),
    });
    const broken = createWorld(LEVEL, {
      props: [TEST_PROP],
      models: { [TEST_PROP.id]: '/crate.glb' },
      store: storeOf(new Uint8Array([1, 2, 3])),
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await Promise.all([missing.ready, broken.ready]);

    for (const world of [missing, broken]) {
      expect(instanced(world.root)).toEqual([]);
      expect(boxes(world.root)).toHaveLength(3);
      expect(plainBlocks(world.root)).toBe(1);
    }
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('lets go of a model that comes in after the world is gone', async () => {
    const { bytes } = await shrinkModel(await testProp({ textureSide: 0 }));
    const store = storeOf(bytes);
    const world = createWorld(LEVEL, {
      props: [TEST_PROP],
      models: { [TEST_PROP.id]: '/crate.glb' },
      store,
    });

    world.dispose();
    await world.ready;

    expect(instanced(world.root)).toEqual([]);
    expect(store.holding()).toBe(0);
  });
});
