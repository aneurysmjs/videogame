import * as THREE from 'three';
import {
  MeshBasicNodeMaterial,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  type Node,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { CUT_LOOK, createCutLook, PLAIN_CUT } from '@/modules/game/engine/cutLook';
import { SCAR } from '@/modules/game/engine/scars';
import { attributesRead, held, nodesOf, reads, walk } from '@/modules/game/engine/testNodes';

/** A material as the cut look makes one: its colour and the light it gives off are nodes. */
interface Drawn {
  colorNode: Node | null;
  emissiveNode?: Node | null;
}

/** A small picture, for a surface's maps. */
const picture = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);

/** What a variant does not take from its surface: who it is, and what the rim does for it. */
const ITS_OWN = new Set(['uuid', 'type', 'version', 'fog', 'vertexColors']);

/** Everything a variant takes from `surface`: its every map and number, by name. */
const takenFrom = (surface: THREE.Material) =>
  Object.fromEntries(Object.entries(surface).filter(([key]) => !ITS_OWN.has(key)));

describe('createCutLook', () => {
  it('keeps the cut faces in one palette: the plain one first, each other once', () => {
    const { faceOf } = createCutLook().marks();
    const red = { color: '#331111', glow: '#ff2200' };

    expect(faceOf(undefined)).toBe(0);
    expect(faceOf(PLAIN_CUT)).toBe(0);
    expect(faceOf(red)).toBe(1);
    expect(faceOf({ ...red })).toBe(1);

    // Past the palette's end, a face shows as the plain one.
    const more = Array.from({ length: CUT_LOOK.faces }, (_, at) =>
      faceOf({ color: '#000000', glow: `#ff00${at.toString(16).padStart(2, '0')}` }),
    );
    expect(more.slice(0, CUT_LOOK.faces - 2)).toEqual(
      Array.from({ length: CUT_LOOK.faces - 2 }, (_, at) => at + 2),
    );
    expect(more.slice(CUT_LOOK.faces - 2)).toEqual([0, 0]);
  });

  it('gives the palette and the time to every material it makes, and the cuts cool with it', () => {
    const look = createCutLook();
    const { faceOf } = look.marks();
    const face = nodesOf(look.material);
    const rim = nodesOf(look.scarred(new THREE.MeshStandardMaterial()));
    faceOf({ color: '#00ff00', glow: '#0000ff' });
    look.advance(1.5);
    look.advance(0.25);

    expect(held<THREE.Color[]>(face, 'cutColors')).toHaveLength(CUT_LOOK.faces);
    expect(held<THREE.Color[]>(face, 'cutColors')[1].getHexString()).toBe('00ff00');
    // The rim glows as the face beside it does, and keeps the surface's own colour.
    for (const nodes of [face, rim]) {
      expect(held<number>(nodes, 'cutNow')).toBe(1.75);
      expect(held<THREE.Color[]>(nodes, 'cutGlows')[1].getHexString()).toBe('0000ff');
    }
    expect(reads(rim, 'cutColors')).toBe(false);
    expect(look.marks().now).toBe(1.75);
  });

  it('draws a cut face lit, in the colour and the glow its vertices’ scar names', () => {
    const { material } = createCutLook();

    expect(material).toBeInstanceOf(MeshStandardNodeMaterial);
    expect(material).toMatchObject({ roughness: 0.6, metalness: 0.2 });
    // Its colour is the face's and its light the face's glow, cooling: both by the scar.
    const { colorNode, emissiveNode } = material as unknown as Drawn;
    expect(attributesRead(walk(colorNode!))).toEqual([SCAR.attribute]);
    expect(reads(walk(colorNode!), 'cutColors')).toBe(true);
    expect(attributesRead(walk(emissiveNode!))).toEqual([SCAR.attribute]);
    expect(reads(walk(emissiveNode!), 'cutGlows')).toBe(true);
    expect(reads(walk(emissiveNode!), 'cutNow')).toBe(true);
  });

  it('puts the rim on a surface lit or not, one variant a surface', () => {
    const look = createCutLook();
    const surfaces = [
      new THREE.MeshStandardMaterial(),
      new THREE.MeshPhysicalMaterial(),
      new THREE.MeshBasicMaterial(),
    ];
    const [standard, physical, unlit] = surfaces.map((surface) => look.scarred(surface));

    expect(look.scarred(surfaces[0])).toBe(standard);
    expect(new Set([standard, physical, unlit, look.material]).size).toBe(4);
    // Each is three.js's own material of its surface's kind, drawn as nodes.
    expect(standard).toBeInstanceOf(MeshStandardNodeMaterial);
    expect(standard).not.toBeInstanceOf(MeshPhysicalNodeMaterial);
    expect(physical).toBeInstanceOf(MeshPhysicalNodeMaterial);
    expect(unlit).toBeInstanceOf(MeshBasicNodeMaterial);

    for (const variant of [standard, physical]) {
      // Lit: the char on its colour, the molten line added to the light it gives off.
      const { colorNode, emissiveNode } = variant as unknown as Drawn;
      expect(attributesRead(walk(colorNode!))).toEqual([SCAR.attribute]);
      expect(reads(walk(colorNode!), 'cutGlows')).toBe(false);
      expect(reads(walk(emissiveNode!), 'cutGlows')).toBe(true);
      expect(reads(walk(emissiveNode!), 'cutNow')).toBe(true);
    }
    // Unlit, it has no light of its own: the molten line is added to its colour.
    const { colorNode, emissiveNode } = unlit as unknown as Drawn;
    expect(emissiveNode ?? null).toBeNull();
    expect(reads(walk(colorNode!), 'cutGlows')).toBe(true);
    expect(reads(walk(colorNode!), 'cutNow')).toBe(true);
  });

  it('gives a variant every map and number of its surface: away from a cut it is the surface', () => {
    const look = createCutLook();
    const surface = new THREE.MeshPhysicalMaterial({
      name: 'armour',
      color: '#8090a0',
      map: picture(),
      roughness: 0.35,
      roughnessMap: picture(),
      metalness: 0.8,
      metalnessMap: picture(),
      normalMap: picture(),
      normalScale: new THREE.Vector2(0.5, -0.5),
      aoMap: picture(),
      aoMapIntensity: 0.7,
      emissive: '#221100',
      emissiveMap: picture(),
      emissiveIntensity: 3,
      envMapIntensity: 0.4,
      alphaMap: picture(),
      alphaTest: 0.3,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      clearcoat: 0.6,
      clearcoatRoughness: 0.2,
      sheen: 0.5,
      sheenColor: new THREE.Color('#102030'),
      ior: 1.4,
      flatShading: true,
      depthWrite: false,
    });
    const plain = new THREE.MeshBasicMaterial({ color: '#ffe066', map: picture(), opacity: 0.5 });

    for (const from of [surface, plain]) {
      const variant = look.scarred(from);

      expect(variant).toMatchObject(takenFrom(from));
      // The very pictures, not copies of them: nothing more for the card to hold.
      expect((variant as THREE.MeshBasicMaterial).map).toBe(from.map);
    }
    expect((look.scarred(surface) as THREE.MeshPhysicalMaterial).normalMap).toBe(surface.normalMap);
    // Fogged as a classic material is, by what draws the nodes, not by three.js's own node fog.
    expect(look.scarred(surface)).toMatchObject({ fog: false });
    expect(look.material).toMatchObject({ fog: false });
  });

  it('tints a surface coloured by its vertices under the char, not over it', () => {
    const look = createCutLook();
    const tinted = look.scarred(new THREE.MeshStandardMaterial({ vertexColors: true }));
    const whole = look.scarred(new THREE.MeshStandardMaterial());

    // The rim's colour holds the vertices' own: three.js is not left to tint the char after.
    expect(tinted.vertexColors).toBe(false);
    expect(attributesRead(nodesOf(tinted))).toEqual(
      expect.arrayContaining([SCAR.attribute, 'color']),
    );
    expect(attributesRead(nodesOf(whole))).not.toContain('color');
  });

  it('draws surfaces of a kind with one rim: three.js makes a program for each set of nodes', () => {
    const look = createCutLook();
    const [first, second, unlit, tinted] = [
      new THREE.MeshStandardMaterial({ color: '#ff0000' }),
      new THREE.MeshPhysicalMaterial({ color: '#00ff00', roughness: 0.1 }),
      new THREE.MeshBasicMaterial(),
      new THREE.MeshStandardMaterial({ vertexColors: true }),
    ].map((surface) => look.scarred(surface) as unknown as Drawn);

    expect(second.colorNode).toBe(first.colorNode);
    expect(second.emissiveNode).toBe(first.emissiveNode);
    expect(unlit.colorNode).not.toBe(first.colorNode);
    expect(tinted.colorNode).not.toBe(first.colorNode);
    // And another game's look has its own: its palette and its time are not this one's.
    const other = createCutLook().scarred(new THREE.MeshStandardMaterial()) as unknown as Drawn;
    expect(other.colorNode).not.toBe(first.colorNode);
  });

  it('refuses a surface of a kind it has no nodes for, as its body comes in', () => {
    const look = createCutLook();

    expect(() => look.scarred(new THREE.MeshLambertMaterial())).toThrow(/MeshLambertMaterial/);
  });

  it('lets go of the materials it made, and not of the surfaces it was given', () => {
    const look = createCutLook();
    const surface = new THREE.MeshStandardMaterial();
    const variant = look.scarred(surface);
    const disposed: THREE.Material[] = [];
    for (const material of [look.material, variant, surface]) {
      material.addEventListener('dispose', () => disposed.push(material));
    }
    look.dispose();

    expect(disposed).toEqual([look.material, variant]);
  });
});
