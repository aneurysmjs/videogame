import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ANISOTROPY, sharpenTextures } from '@/modules/game/engine/textures';

describe('sharpenTextures', () => {
  it('asks for every texture of every material under a model to be read at a slant', () => {
    const colours = new THREE.Texture();
    const bumps = new THREE.Texture();
    const second = new THREE.Texture();
    const root = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(),
        new THREE.MeshStandardMaterial({ map: colours, normalMap: bumps }),
      ),
    );
    root.add(
      inner,
      new THREE.Mesh(new THREE.BoxGeometry(), [
        new THREE.MeshStandardMaterial({ roughnessMap: second }),
        new THREE.MeshBasicMaterial(),
      ]),
    );

    sharpenTextures(root);

    expect([colours, bumps, second].map(({ anisotropy }) => anisotropy)).toEqual([
      ANISOTROPY,
      ANISOTROPY,
      ANISOTROPY,
    ]);
  });

  it('leaves a model with no texture as it is', () => {
    const material = new THREE.MeshStandardMaterial();
    const root = new THREE.Mesh(new THREE.BoxGeometry(), material);

    expect(() => sharpenTextures(root)).not.toThrow();
    expect(material.map).toBeNull();
  });
});
