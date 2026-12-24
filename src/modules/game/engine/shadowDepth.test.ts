import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { shadowDepthFor } from '@/modules/game/engine/shadowDepth';

const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());

describe('shadowDepthFor', () => {
  it('gives every mesh the same depth material, as three.js makes its own', () => {
    const meshes = [mesh(), mesh(), mesh()];

    const depth = shadowDepthFor(meshes);

    expect(depth).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect(meshes.map((each) => each.customDepthMaterial)).toEqual([depth, depth, depth]);
    // Three's own packs the depth as it does: the shadows are read the same.
    expect(depth.depthPacking).toBe(new THREE.MeshDepthMaterial().depthPacking);
  });

  it('makes one for each call: a kind of mesh never shares its own with another kind', () => {
    const skinned = [mesh()];
    const instanced = [mesh()];

    expect(shadowDepthFor(skinned)).not.toBe(shadowDepthFor(instanced));
    expect(skinned[0].customDepthMaterial).not.toBe(instanced[0].customDepthMaterial);
  });

  it('makes one for meshes yet to come, given by whoever makes them', () => {
    const depth = shadowDepthFor([]);

    expect(depth).toBeInstanceOf(THREE.MeshDepthMaterial);
  });
});
