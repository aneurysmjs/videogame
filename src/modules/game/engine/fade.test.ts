import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { letFade, showOpacity } from '@/modules/game/engine/fade';

/** The renderer has drawn `mesh`: what it calls on every mesh once it has. */
function drawn(mesh: THREE.Mesh) {
  (mesh.onAfterRender as () => void)();
}

/** A mesh made to fade, and its material: double-sided, as the characters' are. */
function fading(material: THREE.Material = new THREE.MeshStandardMaterial()) {
  material.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  letFade(mesh);

  return { mesh, material };
}

describe('letFade', () => {
  it('draws a body see-through for its first frame, and as solid from then on', () => {
    const { mesh, material } = fading();

    expect(material.transparent).toBe(true);
    showOpacity(material, 1);
    expect(material.transparent).toBe(true);

    drawn(mesh);

    expect(material.transparent).toBe(false);
    expect(material.opacity).toBe(1);
    expect(material.depthWrite).toBe(true);
  });

  it('leaves a body that is fading at its first frame see-through', () => {
    const { mesh, material } = fading();
    showOpacity(material, 0.3);

    drawn(mesh);

    expect(material.transparent).toBe(true);
    expect(material.opacity).toBe(0.3);
  });

  it('notes the first draw once, then leaves the mesh as three.js has it', () => {
    const { mesh } = fading();

    drawn(mesh);

    expect(mesh.onAfterRender).toBe(THREE.Object3D.prototype.onAfterRender);
  });

  it('gives a copy a first frame of its own: one not drawn yet is still see-through', () => {
    const { mesh, material } = fading();
    drawn(mesh);
    const copy = fading(material.clone());

    showOpacity(copy.material, 1);
    expect(material.transparent).toBe(false);
    expect(copy.material.transparent).toBe(true);

    drawn(copy.mesh);
    expect(copy.material.transparent).toBe(false);
  });

  it('never draws glass as solid, nor a copy of it', () => {
    const { mesh, material } = fading(new THREE.MeshStandardMaterial({ transparent: true }));
    drawn(mesh);
    showOpacity(material, 1);

    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(true);

    const copy = fading(material.clone());
    drawn(copy.mesh);
    showOpacity(copy.material, 1);

    expect(copy.material.transparent).toBe(true);
  });

  it('makes a mesh of several materials fade, each of them', () => {
    const materials = [new THREE.MeshStandardMaterial(), new THREE.MeshBasicMaterial()];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), materials);
    letFade(mesh);
    expect(materials.map(({ transparent }) => transparent)).toEqual([true, true]);

    drawn(mesh);

    expect(materials.map(({ transparent }) => transparent)).toEqual([false, false]);
  });
});

describe('showOpacity', () => {
  it('draws a faded body see-through, and leaves what is behind it in the depth buffer', () => {
    const { mesh, material } = fading();
    drawn(mesh);

    showOpacity(material, 0.4);

    expect(material.transparent).toBe(true);
    expect(material.opacity).toBe(0.4);
    expect(material.depthWrite).toBe(false);

    showOpacity(material, 1);
    expect(material.transparent).toBe(false);
    expect(material.depthWrite).toBe(true);
  });

  it('asks for the other program once, as it changes, and not every frame', () => {
    const { mesh, material } = fading();
    const before = material.version;
    drawn(mesh);
    const solid = material.version;

    showOpacity(material, 1);
    showOpacity(material, 1);

    expect(solid).toBe(before + 1);
    expect(material.version).toBe(solid);

    showOpacity(material, 0.5);
    showOpacity(material, 0.4);
    expect(material.version).toBe(solid + 1);
  });

  it('leaves a material that was never made to fade as it is drawn', () => {
    const material = new THREE.MeshStandardMaterial({ transparent: true });

    showOpacity(material, 1);

    expect(material.transparent).toBe(true);
    expect(material.opacity).toBe(1);
  });
});
