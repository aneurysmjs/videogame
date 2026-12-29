import { Document } from '@gltf-transform/core';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  DRESSED_NAME,
  disposeSurface,
  dressedBlocks,
  dressedFloor,
  FLOOR_NAME,
  loadSurface,
} from '@/modules/game/engine/surfaces';
import { blocksMesh } from '@/modules/game/engine/world';
import { GLB } from '@/modules/game/infra/assetFacts';
import { createAssetStore, type FetchBytes } from '@/modules/game/infra/assetStore';
import { testProp } from '@/modules/game/infra/testModel';
import type { Block } from '@/modules/game/lib/level';
import { mapPlace } from '@/modules/game/lib/surface';

/** Two blocks apart, of two colours and two sizes. */
const BLOCKS: Block[] = [
  { kind: 'block', min: { x: -4, y: 0, z: -3 }, max: { x: -2, y: 1.5, z: -2 }, color: '#aa2020' },
  { kind: 'wall', min: { x: 3, y: 0, z: 5 }, max: { x: 3.6, y: 2.5, z: 9 }, color: '#2040c0' },
];

/** A wall of two blocks of two sizes, end to end along x: their fronts in one plane, z = 1. */
const WALL: Block[] = [
  { kind: 'wall', min: { x: 0, y: 0, z: 0 }, max: { x: 3, y: 1, z: 1 }, color: '#808080' },
  { kind: 'wall', min: { x: 3, y: 0, z: -1 }, max: { x: 8, y: 2.5, z: 1 }, color: '#404040' },
];

const LAID = { tile: 2, tinted: false };

/** One corner of a mesh, as the card is given it. */
interface Corner {
  at: THREE.Vector3;
  normal: THREE.Vector3;
  uv: THREE.Vector2;
  color: THREE.Color;
}

/** Every corner of `mesh`, in its order. */
function cornersOf(mesh: THREE.Mesh): Corner[] {
  const { position, normal, color } = mesh.geometry.attributes;
  // A mesh made here keeps each attribute in a buffer of its own: none is interleaved.
  const uv = mesh.geometry.attributes.uv as THREE.BufferAttribute;

  return Array.from({ length: position.count }, (_, corner) => ({
    at: new THREE.Vector3().fromBufferAttribute(position, corner),
    normal: new THREE.Vector3().fromBufferAttribute(normal, corner),
    uv: new THREE.Vector2().fromBufferAttribute(uv, corner),
    color: new THREE.Color().fromBufferAttribute(color, corner),
  }));
}

/** The corner of `mesh` at `at` on the face looking along `normal`. */
function cornerAt(mesh: THREE.Mesh, at: THREE.Vector3, normal: THREE.Vector3): Corner[] {
  return cornersOf(mesh).filter(
    (corner) => corner.at.distanceTo(at) < 1e-5 && corner.normal.distanceTo(normal) < 1e-5,
  );
}

describe('dressedBlocks', () => {
  it('draws every block in one mesh with the surface’s material: 24 corners, 12 triangles a block', () => {
    const material = new THREE.MeshStandardMaterial();
    const mesh = dressedBlocks(BLOCKS, material, LAID)!;

    expect(mesh).toBeInstanceOf(THREE.Mesh);
    expect(mesh.material).toBe(material);
    for (const name of ['position', 'normal', 'uv', 'color']) {
      expect(mesh.geometry.getAttribute(name).count, name).toBe(BLOCKS.length * 24);
    }
    expect(mesh.geometry.getIndex()?.count).toBe(BLOCKS.length * 12 * 3);
  });

  it('is the boxes the mesh of the plain blocks draws, corner for corner', () => {
    const mesh = dressedBlocks(BLOCKS, new THREE.MeshStandardMaterial(), LAID)!;
    const plain = blocksMesh(BLOCKS)!;

    for (const name of ['position', 'normal']) {
      expect(mesh.geometry.getAttribute(name).array).toEqual(
        plain.geometry.getAttribute(name).array,
      );
    }
    expect(mesh.geometry.getIndex()?.array).toEqual(plain.geometry.getIndex()?.array);
  });

  it('places each corner on the maps by where it is in the world, a repeat a tile', () => {
    const mesh = dressedBlocks(BLOCKS, new THREE.MeshStandardMaterial(), { ...LAID, tile: 2 })!;

    for (const corner of cornersOf(mesh)) {
      const { u, v } = mapPlace(corner.at, corner.normal, 2);

      expect(corner.uv.x).toBeCloseTo(u, 5);
      expect(corner.uv.y).toBeCloseTo(v, 5);
    }
    // The first block's top, at its corner towards +x and -z: 2 m and 3 m from the middle.
    const [top] = cornerAt(mesh, new THREE.Vector3(-2, 1.5, -3), new THREE.Vector3(0, 1, 0));
    expect(top.uv.toArray()).toEqual([-1, 1.5]);
    // The wall's side that looks towards +x, at its top towards -z: upright, 2.5 m up.
    const [side] = cornerAt(mesh, new THREE.Vector3(3.6, 2.5, 5), new THREE.Vector3(1, 0, 0));
    expect(side.uv.toArray()).toEqual([-2.5, 1.25]);
  });

  it('repeats the maps more often the shorter the tile, whatever the block’s size', () => {
    const material = new THREE.MeshStandardMaterial();
    const coarse = cornersOf(dressedBlocks(BLOCKS, material, { ...LAID, tile: 4 })!);
    const fine = cornersOf(dressedBlocks(BLOCKS, material, { ...LAID, tile: 0.5 })!);

    for (const [index, corner] of coarse.entries()) {
      expect(fine[index].uv.x).toBeCloseTo(corner.uv.x * 8, 4);
      expect(fine[index].uv.y).toBeCloseTo(corner.uv.y * 8, 4);
    }
  });

  it('runs the maps on from a block to the next in its plane: both place the seam alike', () => {
    const mesh = dressedBlocks(WALL, new THREE.MeshStandardMaterial(), LAID)!;
    const front = new THREE.Vector3(0, 0, 1);

    for (const y of [0, 1]) {
      const seam = cornerAt(mesh, new THREE.Vector3(3, y, 1), front);

      // One corner of the first block, and, at the floor, one of the second.
      expect(seam.length).toBe(y === 0 ? 2 : 1);
      for (const corner of seam) {
        expect(corner.uv.toArray()).toEqual([1.5, y / 2]);
      }
    }
    // From one end of the wall to the other, 8 m: four repeats.
    const [start] = cornerAt(mesh, new THREE.Vector3(0, 0, 1), front);
    const [end] = cornerAt(mesh, new THREE.Vector3(8, 0, 1), front);
    expect(end.uv.x - start.uv.x).toBe(4);
  });

  it('gives each block its own colour at its corners where the surface is tinted', () => {
    const mesh = dressedBlocks(BLOCKS, new THREE.MeshStandardMaterial(), {
      tile: 2,
      tinted: true,
    })!;
    const corners = cornersOf(mesh);

    for (const [n, block] of BLOCKS.entries()) {
      const wanted = new THREE.Color(block.color);
      for (const corner of corners.slice(n * 24, n * 24 + 24)) {
        expect(corner.color.r).toBeCloseTo(wanted.r, 6);
        expect(corner.color.g).toBeCloseTo(wanted.g, 6);
        expect(corner.color.b).toBeCloseTo(wanted.b, 6);
      }
    }
  });

  it('leaves every corner white where it is not: the maps show as they are', () => {
    const mesh = dressedBlocks(BLOCKS, new THREE.MeshStandardMaterial(), {
      tile: 2,
      tinted: false,
    })!;

    for (const corner of cornersOf(mesh)) {
      expect(corner.color.toArray()).toEqual([1, 1, 1]);
    }
  });

  it('casts and takes shadows, and is called what the world looks for', () => {
    const mesh = dressedBlocks(BLOCKS, new THREE.MeshStandardMaterial(), LAID)!;

    expect(mesh.name).toBe(DRESSED_NAME);
    expect(mesh.castShadow).toBe(true);
    expect(mesh.receiveShadow).toBe(true);
  });

  it('draws nothing for no blocks', () => {
    expect(dressedBlocks([], new THREE.MeshStandardMaterial(), LAID)).toBeNull();
  });
});

describe('dressedFloor', () => {
  it('is one square from edge to edge of the level, flat on the ground, facing up', () => {
    const material = new THREE.MeshStandardMaterial();
    const floor = dressedFloor(15, material, 2);
    const corners = cornersOf(floor);
    const index = floor.geometry.getIndex()!;

    expect(floor.material).toBe(material);
    expect(corners).toHaveLength(4);
    expect(index.count).toBe(6);
    floor.geometry.computeBoundingBox();
    expect(floor.geometry.boundingBox?.min.toArray()).toEqual([-15, 0, -15]);
    expect(floor.geometry.boundingBox?.max.toArray()).toEqual([15, 0, 15]);
    for (const corner of corners) {
      expect(corner.normal.toArray()).toEqual([0, 1, 0]);
    }
    // Each triangle is seen from above: its corners turn that way round.
    for (const first of [0, 3]) {
      const [a, b, c] = [0, 1, 2].map((n) => corners[index.getX(first + n)].at);
      const facing = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));

      expect(facing.y).toBeGreaterThan(0);
    }
  });

  it('repeats its maps every tile metres, counted from the middle of the level', () => {
    for (const [halfExtent, tile] of [
      [15, 2],
      [10, 0.5],
      [24, 6],
    ]) {
      const corners = cornersOf(dressedFloor(halfExtent, new THREE.MeshStandardMaterial(), tile));
      const us = corners.map(({ uv }) => uv.x);
      const vs = corners.map(({ uv }) => uv.y);

      expect(Math.max(...us) - Math.min(...us)).toBe((2 * halfExtent) / tile);
      expect(Math.max(...vs) - Math.min(...vs)).toBe((2 * halfExtent) / tile);
      // As far each way: the middle of the level is where the count begins.
      expect(Math.max(...us)).toBe(-Math.min(...us));
      for (const corner of corners) {
        const { u, v } = mapPlace(corner.at, corner.normal, tile);

        expect(corner.uv.toArray()).toEqual([u, v]);
      }
    }
  });

  it('lays its maps as the tops of the blocks standing on it have theirs', () => {
    const material = new THREE.MeshStandardMaterial();
    const floor = cornersOf(dressedFloor(4, material, 2));
    const block: Block = {
      kind: 'block',
      min: { x: -4, y: 0, z: -4 },
      max: { x: 4, y: 1, z: 4 },
      color: '#808080',
    };
    const mesh = dressedBlocks([block], material, LAID)!;

    for (const corner of floor) {
      const [top] = cornerAt(mesh, corner.at.clone().setY(1), new THREE.Vector3(0, 1, 0));

      expect(top.uv.toArray()).toEqual(corner.uv.toArray());
    }
  });

  it('takes shadows and casts none, white all over, and is called what the world looks for', () => {
    const floor = dressedFloor(15, new THREE.MeshStandardMaterial(), 2);

    expect(floor.name).toBe(FLOOR_NAME);
    expect(floor.receiveShadow).toBe(true);
    expect(floor.castShadow).toBe(false);
    for (const corner of cornersOf(floor)) {
      expect(corner.color.toArray()).toEqual([1, 1, 1]);
    }
  });
});

describe('disposeSurface', () => {
  it('lets go of the material and of each of its maps', () => {
    const maps = {
      map: new THREE.Texture(),
      normalMap: new THREE.Texture(),
      roughnessMap: new THREE.Texture(),
    };
    const material = new THREE.MeshStandardMaterial(maps);
    const gone: unknown[] = [];
    for (const each of [material, ...Object.values(maps)]) {
      each.addEventListener('dispose', () => gone.push(each));
    }

    disposeSurface(material);

    expect(gone).toHaveLength(4);
    expect(gone).toEqual(expect.arrayContaining([material, ...Object.values(maps)]));
  });

  it('lets go of a material with no map', () => {
    const material = new THREE.MeshStandardMaterial();
    const gone = vi.fn<() => void>();
    material.addEventListener('dispose', gone);

    disposeSurface(material);

    expect(gone).toHaveBeenCalledOnce();
  });
});

describe('loadSurface', () => {
  // A file with no picture in it: three.js decodes none in Node.
  it('gives the file’s material, to be coloured corner by corner, its bytes held in the store', async () => {
    const bytes = await testProp({ textureSide: 0 });
    const fetchBytes = vi.fn<FetchBytes>(async () => bytes.slice().buffer);
    const store = createAssetStore({ fetchBytes });

    const material = await loadSurface({ url: '/surfaces/crate.glb', store });

    expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(material.name).toBe('Crate');
    expect(material.vertexColors).toBe(true);
    // Held until whoever asked lets go: asked for again, it is not fetched again.
    void store.hold('/surfaces/crate.glb');
    expect(fetchBytes).toHaveBeenCalledOnce();
    expect(fetchBytes).toHaveBeenCalledWith('/surfaces/crate.glb', expect.any(Function));
    disposeSurface(material);
  });

  it('refuses a file with nothing drawn in it', async () => {
    const document = new Document();
    document.createScene().addChild(document.createNode('Empty'));
    const bytes = await GLB.writeBinary(document);
    const store = createAssetStore({ fetchBytes: async () => bytes.slice().buffer });

    await expect(loadSurface({ url: '/surfaces/empty.glb', store })).rejects.toThrow(
      '/surfaces/empty.glb has no material in it',
    );
  });

  it('fails as the store does for a file that does not come', async () => {
    const store = createAssetStore({
      fetchBytes: async (url) => {
        throw new Error(`${url}: 404`);
      },
    });

    await expect(loadSurface({ url: '/surfaces/gone.glb', store })).rejects.toThrow('404');
  });
});
