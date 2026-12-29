import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it, type Mock, vi } from 'vitest';
import { shareMaps } from '@/modules/game/engine/sharedMaps';

/** A picture as the browser decodes one: all that is read of it is that it can be closed. */
interface Picture {
  close: Mock<() => void>;
}

/** One parsed copy of a file: what `GLTFLoader` gives, as far as the sharing reads it. */
interface Copy {
  gltf: GLTF;
  /** Its colour map, the file's texture 0. */
  colour: THREE.Texture;
  /** Its normal map, the file's texture 1. */
  normal: THREE.Texture;
  /** A map the file does not number: one made after the file was read. */
  made: THREE.Texture;
  pictures: Record<'colour' | 'normal' | 'made', Picture>;
}

/** A texture of a picture of its own. */
function textureOf(picture: Picture): THREE.Texture {
  return new THREE.Texture(picture as unknown as HTMLImageElement);
}

/**
 * A copy of a model of one mesh, its material coloured by the file's first texture and bumped by
 * its second, and lit by a map the file knows nothing of.
 */
function parsedCopy(): Copy {
  const pictures = {
    colour: { close: vi.fn<() => void>() },
    normal: { close: vi.fn<() => void>() },
    made: { close: vi.fn<() => void>() },
  };
  const colour = textureOf(pictures.colour);
  const normal = textureOf(pictures.normal);
  const made = textureOf(pictures.made);
  const material = new THREE.MeshStandardMaterial({
    map: colour,
    normalMap: normal,
    emissiveMap: made,
  });
  const scene = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  const associations = new Map<THREE.Texture, { textures: number }>([
    [colour, { textures: 0 }],
    [normal, { textures: 1 }],
  ]);

  return {
    gltf: { scene, parser: { associations } } as unknown as GLTF,
    colour,
    normal,
    made,
    pictures,
  };
}

describe('shareMaps', () => {
  it('points a second copy of a file at the first copy’s pictures, texture for texture', () => {
    const file = new ArrayBuffer(8);
    const first = parsedCopy();
    const second = parsedCopy();
    const firstColour = first.colour.source;
    const firstNormal = first.normal.source;

    shareMaps(first.gltf, file);
    shareMaps(second.gltf, file);

    // The first copy keeps what it came with.
    expect(first.colour.source).toBe(firstColour);
    expect(first.normal.source).toBe(firstNormal);
    expect(second.colour.source).toBe(firstColour);
    expect(second.normal.source).toBe(firstNormal);
    // Each copy keeps textures of its own, to let go of by itself.
    expect(second.colour).not.toBe(first.colour);
  });

  it('closes the pictures a later copy came with, and leaves the first copy’s open', () => {
    const file = new ArrayBuffer(8);
    const first = parsedCopy();
    const second = parsedCopy();
    const third = parsedCopy();

    shareMaps(first.gltf, file);
    shareMaps(second.gltf, file);
    shareMaps(third.gltf, file);

    expect(first.pictures.colour.close).not.toHaveBeenCalled();
    expect(first.pictures.normal.close).not.toHaveBeenCalled();
    for (const later of [second, third]) {
      expect(later.pictures.colour.close).toHaveBeenCalledOnce();
      expect(later.pictures.normal.close).toHaveBeenCalledOnce();
      expect(later.colour.source).toBe(first.colour.source);
    }
  });

  it('keeps a file’s different textures apart', () => {
    const file = new ArrayBuffer(8);
    const first = parsedCopy();
    const second = parsedCopy();

    shareMaps(first.gltf, file);
    shareMaps(second.gltf, file);

    expect(second.colour.source).not.toBe(second.normal.source);
    expect(first.colour.source).not.toBe(first.normal.source);
  });

  it('shares nothing between two files, though their bytes are the same', () => {
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const first = parsedCopy();
    const other = parsedCopy();
    const own = other.colour.source;

    shareMaps(first.gltf, bytes.slice().buffer);
    shareMaps(other.gltf, bytes.slice().buffer);

    expect(other.colour.source).toBe(own);
    expect(other.colour.source).not.toBe(first.colour.source);
    expect(other.pictures.colour.close).not.toHaveBeenCalled();
    expect(other.pictures.normal.close).not.toHaveBeenCalled();
  });

  it('leaves alone a texture the file does not number', () => {
    const file = new ArrayBuffer(8);
    const first = parsedCopy();
    const second = parsedCopy();
    const own = second.made.source;

    shareMaps(first.gltf, file);
    shareMaps(second.gltf, file);

    expect(second.made.source).toBe(own);
    expect(second.made.source).not.toBe(first.made.source);
    expect(second.pictures.made.close).not.toHaveBeenCalled();
  });

  it('may be told of a copy twice: nothing more is closed', () => {
    const file = new ArrayBuffer(8);
    const first = parsedCopy();
    const second = parsedCopy();

    shareMaps(first.gltf, file);
    shareMaps(first.gltf, file);
    shareMaps(second.gltf, file);
    shareMaps(second.gltf, file);

    expect(first.pictures.colour.close).not.toHaveBeenCalled();
    expect(second.pictures.colour.close).toHaveBeenCalledOnce();
  });

  it('finds the maps of every mesh in the copy, a material of several included', () => {
    const file = new ArrayBuffer(8);
    const first = parsedCopy();
    const second = parsedCopy();
    // A second mesh deep in the scene, drawn with two materials: the same colour map on one, a
    // third texture of the file on the other.
    const third = {
      first: textureOf({ close: vi.fn<() => void>() }),
      second: textureOf({ close: vi.fn<() => void>() }),
    };
    for (const [copy, texture] of [
      [first, third.first],
      [second, third.second],
    ] as const) {
      const limb = new THREE.Mesh(new THREE.BoxGeometry(), [
        new THREE.MeshStandardMaterial({ map: copy.colour }),
        new THREE.MeshStandardMaterial({ roughnessMap: texture }),
      ]);
      copy.gltf.scene.add(new THREE.Group().add(limb));
      copy.gltf.parser.associations.set(texture, { textures: 2 });
    }

    shareMaps(first.gltf, file);
    shareMaps(second.gltf, file);

    expect(third.second.source).toBe(third.first.source);
    expect(second.pictures.colour.close).toHaveBeenCalledOnce();
  });
});
