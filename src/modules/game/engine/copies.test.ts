import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { type Copies, type CopiesParams, createCopies } from '@/modules/game/engine/copies';

const WHITE = new THREE.Color('#ffffff');
const RED = new THREE.Color('#ff0000');

/** A camera at the middle, looking down -z. */
const camera = new THREE.PerspectiveCamera();

/** Copies of a box in a scene of their own: `capacity` of them at the most. */
function boxes(params: Partial<CopiesParams> = {}): Copies {
  return createCopies(new THREE.Scene(), {
    geometry: new THREE.BoxGeometry(1, 1, 1),
    material: new THREE.MeshBasicMaterial(),
    capacity: 4,
    ...params,
  });
}

/** A place `z` metres down the view, nothing turned or sized. */
const at = (z: number) => new THREE.Matrix4().makeTranslation(0, 0, z);

/** Where the copy drawn in place `n` is. */
function placeOf({ mesh }: Copies, n: number): THREE.Vector3 {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(n, matrix);

  return new THREE.Vector3().setFromMatrixPosition(matrix);
}

/** The numbers of the colour of the copy drawn in place `n`. */
function tintOf({ mesh }: Copies, n: number): number[] {
  const colors = mesh.geometry.getAttribute('color');

  return Array.from({ length: colors.itemSize }, (_, part) => colors.getComponent(n, part));
}

describe('createCopies', () => {
  it('draws what a frame adds, each where it is placed and in its own colour', () => {
    const copies = boxes();

    copies.add({ place: at(-3), color: WHITE });
    copies.add({ place: at(-7), color: RED });
    copies.show(camera);

    expect(copies.count()).toBe(2);
    expect(copies.mesh.count).toBe(2);
    expect(placeOf(copies, 0).z).toBe(-3);
    expect(placeOf(copies, 1).z).toBe(-7);
    expect(tintOf(copies, 0)).toEqual([1, 1, 1]);
    expect(tintOf(copies, 1)).toEqual([1, 0, 0]);
    // The material takes each copy's colour, and stays white itself.
    expect(copies.mesh.material).toMatchObject({ vertexColors: true });
  });

  it('holds nothing from one frame to the next: what is not added again is not drawn again', () => {
    const copies = boxes();

    copies.add({ place: at(-3), color: WHITE });
    copies.add({ place: at(-7), color: WHITE });
    copies.show(camera);
    // The next frame has one, somewhere else: it is drawn in the first place.
    copies.add({ place: at(-9), color: RED });
    copies.show(camera);

    expect(copies.count()).toBe(1);
    expect(placeOf(copies, 0).z).toBe(-9);
    expect(tintOf(copies, 0)).toEqual([1, 0, 0]);

    copies.show(camera);
    expect(copies.count()).toBe(0);
  });

  it('reads a copy as it is added: its place and its colour may be used again for the next', () => {
    const copies = boxes();
    const place = at(-3);
    const color = WHITE.clone();

    copies.add({ place, color });
    place.makeTranslation(0, 0, -7);
    color.copy(RED);
    copies.add({ place, color });
    copies.show(camera);

    expect(placeOf(copies, 0).z).toBe(-3);
    expect(tintOf(copies, 0)).toEqual([1, 1, 1]);
    expect(placeOf(copies, 1).z).toBe(-7);
  });

  it('draws no more than its capacity: one past it is refused, and those before it stay', () => {
    const copies = boxes({ capacity: 2 });

    expect(copies.add({ place: at(-1), color: WHITE })).toBe(true);
    expect(copies.add({ place: at(-2), color: WHITE })).toBe(true);
    expect(copies.add({ place: at(-3), color: RED })).toBe(false);
    copies.show(camera);

    expect(copies.count()).toBe(2);
    expect([placeOf(copies, 0).z, placeOf(copies, 1).z]).toEqual([-1, -2]);
    // The next frame has room again.
    expect(copies.add({ place: at(-3), color: RED })).toBe(true);
  });

  it('shows with no copies for its first frame, which makes its programs, and never after', () => {
    const copies = boxes();

    // Before the first frame is drawn: there to be drawn, with nothing of it to draw.
    copies.show(camera);
    expect(copies.mesh.visible).toBe(true);
    expect(copies.mesh.count).toBe(0);

    copies.show(camera);
    expect(copies.mesh.visible).toBe(false);
    copies.add({ place: at(-3), color: WHITE });
    copies.show(camera);
    expect(copies.mesh.visible).toBe(true);
    copies.show(camera);
    expect(copies.mesh.visible).toBe(false);
  });

  it('is never culled as a whole, and tells the card only of the copies it has', () => {
    const copies = boxes();

    copies.add({ place: at(-3), color: WHITE });
    copies.add({ place: at(-7), color: WHITE });
    copies.show(camera);

    expect(copies.mesh.frustumCulled).toBe(false);
    expect(copies.mesh.instanceMatrix.updateRanges).toEqual([{ start: 0, count: 32 }]);
    const colors = copies.mesh.geometry.getAttribute('color') as THREE.BufferAttribute;
    expect(colors.updateRanges).toEqual([{ start: 0, count: 6 }]);
  });

  it('casts a shadow only when told to, with a depth material of its own it lets go of', () => {
    const plain = boxes();
    expect(plain.mesh.castShadow).toBe(false);
    // three.js's own depth material draws what casts no shadow of its own making: none here.
    expect(plain.mesh.customDepthMaterial).toBeUndefined();

    const casting = boxes({ castShadow: true });
    const depth = casting.mesh.customDepthMaterial;
    expect(casting.mesh.castShadow).toBe(true);
    // Their own, so the shadow pass keeps one program for the copies from frame to frame.
    expect(depth).toBeInstanceOf(THREE.MeshDepthMaterial);
    const released = vi.fn<() => void>();
    depth?.addEventListener('dispose', released);

    casting.dispose();
    casting.dispose();
    expect(released).toHaveBeenCalledTimes(1);
  });

  describe('copies that fade', () => {
    it('gives each its own opacity, kept between none and all', () => {
      const copies = boxes({ fades: true });

      copies.add({ place: at(-3), color: RED, opacity: 0.25 });
      copies.show(camera);
      expect(tintOf(copies, 0)).toEqual([1, 0, 0, 0.25]);

      copies.add({ place: at(-3), color: RED, opacity: 3 });
      copies.show(camera);
      expect(tintOf(copies, 0)).toEqual([1, 0, 0, 1]);

      copies.add({ place: at(-3), color: RED });
      copies.show(camera);
      expect(tintOf(copies, 0)).toEqual([1, 0, 0, 1]);
    });

    it('draws the farthest from the camera first, whatever order they were added in', () => {
      const copies = boxes({ fades: true });

      copies.add({ place: at(-3), color: WHITE, opacity: 0.3 });
      copies.add({ place: at(-9), color: RED, opacity: 0.9 });
      copies.add({ place: at(-6), color: WHITE, opacity: 0.6 });
      copies.show(camera);

      expect([0, 1, 2].map((n) => placeOf(copies, n).z)).toEqual([-9, -6, -3]);
      expect([0, 1, 2].map((n) => tintOf(copies, n)[3])).toEqual([
        expect.closeTo(0.9),
        expect.closeTo(0.6),
        expect.closeTo(0.3),
      ]);
      expect(tintOf(copies, 0).slice(0, 3)).toEqual([1, 0, 0]);

      // Seen from the other side, the other way round.
      const behind = new THREE.PerspectiveCamera();
      behind.position.set(0, 0, -20);
      behind.updateMatrixWorld();
      copies.add({ place: at(-3), color: WHITE });
      copies.add({ place: at(-9), color: WHITE });
      copies.show(behind);
      expect([0, 1].map((n) => placeOf(copies, n).z)).toEqual([-3, -9]);
    });

    it('takes its place among the frame’s see-through things by its copies’ middle', () => {
      const copies = boxes({ fades: true });

      copies.add({ place: at(-2), color: WHITE });
      copies.add({ place: at(-6), color: WHITE });
      copies.show(camera);

      expect(copies.mesh.boundingSphere?.center.toArray()).toEqual([0, 0, -4]);
    });
  });

  it('lets go of its shape, its material and its buffers, and may be told to twice', () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshBasicMaterial();
    const copies = createCopies(scene, { geometry, material, capacity: 4 });
    const heard = () => vi.fn<() => void>();
    const gone = { geometry: heard(), material: heard(), mesh: heard() };
    geometry.addEventListener('dispose', gone.geometry);
    material.addEventListener('dispose', gone.material);
    copies.mesh.addEventListener('dispose', gone.mesh);

    copies.add({ place: at(-3), color: WHITE });
    copies.show(camera);
    expect(scene.children).toEqual([copies.mesh]);

    copies.dispose();
    copies.dispose();

    expect(scene.children).toEqual([]);
    expect(gone.geometry).toHaveBeenCalledTimes(1);
    expect(gone.material).toHaveBeenCalledTimes(1);
    expect(gone.mesh).toHaveBeenCalledTimes(1);
  });
});
