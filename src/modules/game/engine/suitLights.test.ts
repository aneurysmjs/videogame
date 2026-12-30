import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GLOW } from '@/modules/game/engine/glow';
import { isLit, lightsOut, lightSuit } from '@/modules/game/engine/suitLights';

/** A model of one mesh as its file was parsed: a colour map, and a mask of its lights or none. */
function suit(
  mask: THREE.Texture | null,
): THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial> {
  const material = new THREE.MeshStandardMaterial({ map: new THREE.Texture() });
  if (mask) {
    // What `GLTFLoader` makes of an `emissiveTexture`: the map, under a white emissive colour.
    material.emissiveMap = mask;
    material.emissive.set('#ffffff');
    material.emissiveIntensity = 3;
  }

  return new THREE.Mesh(new THREE.BoxGeometry(), material);
}

describe('lightSuit', () => {
  it('takes the mask off the emissive colour, which is the flashes’: dark, at their own strength', () => {
    for (const glows of [false, true]) {
      const { material } = suit(new THREE.Texture());

      lightSuit(new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), material)), glows);

      expect(material.emissiveMap).toBeNull();
      expect(material.emissive.getHex()).toBe(0x000000);
      expect(material.emissiveIntensity).toBe(1);
    }
  });

  it('draws the lights as paint without a bloom: the mask is on no material', () => {
    const mask = new THREE.Texture();
    const mesh = suit(mask);

    lightSuit(mesh, false);

    expect(Object.values(mesh.material)).not.toContain(mask);
    expect(mesh.material.lightMap).toBeNull();
    expect(mesh.material.lightMapIntensity).toBe(1);
  });

  it('lights the paint under the mask where a bloom spreads light, `GLOW.lights` times over', () => {
    const mask = new THREE.Texture();
    const mesh = suit(mask);

    lightSuit(mesh, true);

    expect(mesh.material.lightMap).toBe(mask);
    // A full light map lights a paint to 1/π of its colour.
    expect(mesh.material.lightMapIntensity).toBeCloseTo(GLOW.lights * Math.PI);
  });

  it('leaves a model with no such map as it is, whatever the tier', () => {
    for (const glows of [false, true]) {
      const mesh = suit(null);
      mesh.material.emissive.set('#ff0000');
      const before = mesh.material.toJSON();
      const { version } = mesh.material;

      lightSuit(mesh, glows);

      expect(mesh.material.toJSON()).toEqual({ ...before, uuid: mesh.material.uuid });
      expect(mesh.material.version).toBe(version);
    }
  });

  it('leaves a material that is not the file’s kind alone', () => {
    const material = new THREE.MeshBasicMaterial({ lightMap: new THREE.Texture() });
    const kept = material.lightMap;

    lightSuit(new THREE.Mesh(new THREE.BoxGeometry(), material), true);

    expect(material.lightMap).toBe(kept);
  });
});

describe('lightsOut', () => {
  it('puts the lights of a copy out, and leaves the body’s on', () => {
    const mesh = suit(new THREE.Texture());
    lightSuit(mesh, true);
    const wreck = mesh.material.clone();

    lightsOut(wreck);

    expect(wreck.lightMap).toBeNull();
    expect(mesh.material.lightMap).not.toBeNull();
    // Everything else of the surface is the body's: the pieces are drawn as it was.
    expect(wreck.map).toBe(mesh.material.map);
  });
});

describe('isLit', () => {
  it('says a body is lit only where its lights glow', () => {
    const paint = new THREE.Group().add(suit(new THREE.Texture()));
    const lit = new THREE.Group().add(suit(new THREE.Texture()));
    lightSuit(paint, false);
    lightSuit(lit, true);

    expect(isLit(paint)).toBe(false);
    expect(isLit(lit)).toBe(true);
  });

  it('says a model with no lights is not, on either tier', () => {
    for (const glows of [false, true]) {
      const body = new THREE.Group().add(suit(null));
      lightSuit(body, glows);

      expect(isLit(body)).toBe(false);
    }
  });

  it('finds the one lit mesh among a body’s several', () => {
    const body = new THREE.Group().add(
      suit(null),
      new THREE.Group().add(suit(new THREE.Texture())),
    );
    lightSuit(body, true);

    expect(isLit(body)).toBe(true);
  });
});
