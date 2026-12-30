import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  census,
  createTargetsKept,
  targetBytes,
  targetsOf,
  textureBytes,
} from '@/modules/game/engine/census';
import { probeBytes } from '@/modules/game/lib/probes';
import { mapBytes } from '@/modules/game/lib/videoMemory';

/** A picture `side` pixels a side, as a model's map comes: 8-bit colours, with its mipmaps. */
function map(side: number): THREE.Texture {
  return new THREE.Texture({ width: side, height: side } as unknown as HTMLImageElement);
}

/** What a map of 64 px takes: 4 bytes a pixel, and its mipmaps. */
const MAP = mapBytes({ width: 64, height: 64 });

/** What a box takes: 24 corners (a place, a normal and a UV each) and 36 corners of triangles. */
const BOX = 24 * (12 + 12 + 8) + 36 * 2;

/** A scene with nothing in it that the card holds. */
function emptyScene(): THREE.Scene {
  return new THREE.Scene();
}

/** A mesh of a box drawn with `material`, its geometry its own unless given. */
function boxWith(
  material: THREE.Material | THREE.Material[],
  geometry: THREE.BufferGeometry = new THREE.BoxGeometry(),
): THREE.Mesh {
  return new THREE.Mesh(geometry, material);
}

describe('textureBytes', () => {
  it('counts a model’s map as it is uploaded: four bytes a pixel and its mipmaps', () => {
    expect(textureBytes(map(2048))).toBe(22_369_620);
    expect(textureBytes(map(1024))).toBe(5_592_404);
  });

  it('counts a skeleton’s bones as floats, four to a pixel, with no mipmaps', () => {
    const bones = new THREE.DataTexture(
      new Float32Array(12 * 12 * 4),
      12,
      12,
      THREE.RGBAFormat,
      THREE.FloatType,
    );

    expect(textureBytes(bones)).toBe(12 * 12 * 16);
  });

  it('counts light kept as half floats at eight bytes a pixel, and one channel at one', () => {
    const light = new THREE.DataTexture(null, 16, 8, THREE.RGBAFormat, THREE.HalfFloatType);
    const mask = new THREE.DataTexture(null, 16, 8, THREE.RedFormat, THREE.UnsignedByteType);

    expect(textureBytes(light)).toBe(16 * 8 * 8);
    expect(textureBytes(mask)).toBe(16 * 8);
  });

  it('counts each of a cube’s six faces', () => {
    const face = { width: 256, height: 256 };
    const cube = new THREE.CubeTexture(Array.from({ length: 6 }, () => face));

    expect(textureBytes(cube)).toBe(6 * mapBytes(face));
  });

  it('counts no mipmaps for a picture sampled without them', () => {
    const plain = map(64);
    plain.minFilter = THREE.LinearFilter;
    const unmade = map(64);
    unmade.generateMipmaps = false;

    expect(textureBytes(plain)).toBe(64 * 64 * 4);
    expect(textureBytes(unmade)).toBe(64 * 64 * 4);
  });

  it('counts a depth as four bytes a pixel', () => {
    expect(textureBytes(new THREE.DepthTexture(64, 32))).toBe(64 * 32 * 4);
  });

  it('counts nothing for a texture with no picture yet', () => {
    expect(textureBytes(new THREE.Texture())).toBe(0);
  });
});

describe('targetBytes', () => {
  const AREA = 1920 * 1080;

  it('counts the sun’s shadow map as its colours and its depth: 75 MB at 3,072 px a side', () => {
    expect(targetBytes(new THREE.WebGLRenderTarget(3072, 3072))).toBe(75_497_472);
  });

  it('counts the colours alone for a target with no depth, each picture of them', () => {
    expect(targetBytes(new THREE.WebGLRenderTarget(64, 32, { depthBuffer: false }))).toBe(
      64 * 32 * 4,
    );
    expect(targetBytes(new THREE.WebGLRenderTarget(64, 32, { depthBuffer: false, count: 2 }))).toBe(
      2 * 64 * 32 * 4,
    );
  });

  it('counts a square of half floats drawn with four samples: resolved, sampled, and its depths', () => {
    const square = new THREE.WebGLRenderTarget(1920, 1080, {
      type: THREE.HalfFloatType,
      samples: 4,
    });

    expect(targetBytes(square)).toBe(AREA * 8 + AREA * 8 * 4 + AREA * 4 * 4);
  });

  it('counts every layer of a 3D target: a grid of light probes’ light, as three.js makes it', () => {
    // The yard's grid at 2 m (`lib/probes.ts`): 30 x 5 probes, its seven volumes 224 slices deep.
    const light = new THREE.WebGL3DRenderTarget(30, 5, 224, {
      format: THREE.RGBAFormat,
      type: THREE.FloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: false,
      depthBuffer: false,
    });

    expect(targetBytes(light)).toBe(probeBytes({ x: 30, y: 5, z: 30 }));
  });

  it('counts a depth read as a picture once more where the target is sampled', () => {
    const square = new THREE.WebGLRenderTarget(1920, 1080, {
      type: THREE.HalfFloatType,
      samples: 4,
      depthTexture: new THREE.DepthTexture(1920, 1080),
    });

    expect(targetBytes(square)).toBe(124_416_000);
  });
});

describe('census', () => {
  it('finds nothing held by a scene with nothing in it', () => {
    expect(census({ scene: emptyScene(), targets: [], shared: true })).toEqual({
      maps: { count: 0, bytes: 0 },
      targets: { count: 0, bytes: 0 },
      meshes: { count: 0, bytes: 0 },
      bytes: 0,
      shared: true,
    });
  });

  it('counts a geometry once, however many meshes are drawn with it', () => {
    const scene = emptyScene();
    const geometry = new THREE.BoxGeometry();
    const material = new THREE.MeshStandardMaterial();
    scene.add(boxWith(material, geometry), new THREE.Group().add(boxWith(material, geometry)));

    expect(census({ scene, targets: [], shared: true }).meshes).toEqual({ count: 1, bytes: BOX });

    scene.add(boxWith(material));
    expect(census({ scene, targets: [], shared: true }).meshes).toEqual({
      count: 2,
      bytes: 2 * BOX,
    });
  });

  it('counts each copy’s place and colour of a mesh drawn in copies, beside its geometry', () => {
    const scene = emptyScene();
    const copies = new THREE.InstancedMesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial(),
      10,
    );
    scene.add(copies);

    // A place is sixteen floats a copy.
    expect(census({ scene, targets: [], shared: true }).meshes).toEqual({
      count: 2,
      bytes: BOX + 10 * 16 * 4,
    });

    copies.setColorAt(0, new THREE.Color('#ff0000'));
    expect(census({ scene, targets: [], shared: true }).meshes).toEqual({
      count: 3,
      bytes: BOX + 10 * 16 * 4 + 10 * 3 * 4,
    });
  });

  it('counts a buffer two attributes share once', () => {
    const scene = emptyScene();
    const buffer = new THREE.InterleavedBuffer(new Float32Array(3 * 5), 5);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
    geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(buffer, 2, 3));
    scene.add(boxWith(new THREE.MeshBasicMaterial(), geometry));

    expect(census({ scene, targets: [], shared: true }).meshes).toEqual({
      count: 1,
      bytes: 3 * 5 * 4,
    });
  });

  it('counts every map a material draws with, of every material of a mesh', () => {
    const scene = emptyScene();
    scene.add(
      boxWith([
        new THREE.MeshStandardMaterial({ map: map(64), normalMap: map(64) }),
        new THREE.MeshStandardMaterial({ roughnessMap: map(64) }),
      ]),
    );

    expect(census({ scene, targets: [], shared: true }).maps).toEqual({
      count: 3,
      bytes: 3 * MAP,
    });
  });

  it('counts a texture once, however many materials draw with it', () => {
    const scene = emptyScene();
    const colour = map(64);
    scene.add(
      boxWith(new THREE.MeshStandardMaterial({ map: colour })),
      boxWith(new THREE.MeshStandardMaterial({ map: colour, emissiveMap: colour })),
    );

    for (const shared of [true, false]) {
      expect(census({ scene, targets: [], shared }).maps).toEqual({ count: 1, bytes: MAP });
    }
  });

  it('counts two textures of one picture, sampled alike, once where the renderer shares them and twice where it does not', () => {
    const scene = emptyScene();
    const first = map(64);
    // Another copy of the file's map, pointed at the first's picture (`engine/sharedMaps.ts`).
    const second = map(64);
    second.source = first.source;
    scene.add(
      boxWith(new THREE.MeshStandardMaterial({ map: first })),
      boxWith(new THREE.MeshStandardMaterial({ map: second })),
    );

    const shared = census({ scene, targets: [], shared: true });
    const apart = census({ scene, targets: [], shared: false });

    expect(shared.maps).toEqual({ count: 1, bytes: MAP });
    expect(shared.shared).toBe(true);
    expect(apart.maps).toEqual({ count: 2, bytes: 2 * MAP });
    expect(apart.shared).toBe(false);
  });

  it('counts two textures of one picture twice where they are sampled another way', () => {
    const scene = emptyScene();
    const first = map(64);
    const repeated = map(64);
    repeated.source = first.source;
    repeated.wrapS = THREE.RepeatWrapping;
    scene.add(
      boxWith(new THREE.MeshStandardMaterial({ map: first })),
      boxWith(new THREE.MeshStandardMaterial({ map: repeated })),
    );

    expect(census({ scene, targets: [], shared: true }).maps).toEqual({ count: 2, bytes: 2 * MAP });
  });

  it('counts a skeleton’s bones and the scene’s surroundings among the maps', () => {
    const scene = emptyScene();
    const body = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const skeleton = new THREE.Skeleton([new THREE.Bone()]);
    body.bind(skeleton);
    skeleton.computeBoneTexture();
    scene.add(body);
    const bones = textureBytes(skeleton.boneTexture as THREE.Texture);

    expect(bones).toBeGreaterThan(0);
    expect(census({ scene, targets: [], shared: true }).maps).toEqual({ count: 1, bytes: bones });

    scene.environment = map(64);
    expect(census({ scene, targets: [], shared: true }).maps).toEqual({
      count: 2,
      bytes: bones + MAP,
    });

    scene.background = map(64);
    expect(census({ scene, targets: [], shared: true }).maps).toEqual({
      count: 3,
      bytes: bones + 2 * MAP,
    });
  });

  it('takes a background that is a colour for no picture', () => {
    const scene = emptyScene();
    scene.background = new THREE.Color('#203040');

    expect(census({ scene, targets: [], shared: true }).maps).toEqual({ count: 0, bytes: 0 });
  });

  it('counts a light’s shadow map, and the targets it is given, as what is drawn into', () => {
    const scene = emptyScene();
    const sun = new THREE.DirectionalLight();
    sun.shadow.map = new THREE.WebGLRenderTarget(128, 128);
    scene.add(sun);
    const square = new THREE.WebGLRenderTarget(32, 16, { depthBuffer: false });

    expect(census({ scene, targets: [], shared: true }).targets).toEqual({
      count: 1,
      bytes: 2 * 128 * 128 * 4,
    });
    expect(census({ scene, targets: [square], shared: true }).targets).toEqual({
      count: 2,
      bytes: 2 * 128 * 128 * 4 + 32 * 16 * 4,
    });
    // A light that has drawn no shadow yet holds no map.
    scene.add(new THREE.DirectionalLight());
    expect(census({ scene, targets: [], shared: true }).targets.count).toBe(1);
  });

  it('counts a target once, though it is given twice or is a light’s too', () => {
    const scene = emptyScene();
    const sun = new THREE.DirectionalLight();
    const shadows = new THREE.WebGLRenderTarget(128, 128);
    sun.shadow.map = shadows;
    scene.add(sun);

    expect(census({ scene, targets: [shadows, shadows], shared: true }).targets).toEqual({
      count: 1,
      bytes: 2 * 128 * 128 * 4,
    });
  });

  it('does not count a target’s own pictures again as maps, though a material reads them', () => {
    const scene = emptyScene();
    const sun = new THREE.DirectionalLight();
    sun.shadow.map = new THREE.WebGLRenderTarget(128, 128);
    const scope = new THREE.WebGLRenderTarget(64, 64, {
      depthTexture: new THREE.DepthTexture(64, 64),
    });
    scene.add(
      sun,
      // The scope's lens shows what was drawn into its square; a debug view, the depths.
      boxWith(new THREE.MeshBasicMaterial({ map: scope.texture })),
      boxWith(new THREE.MeshBasicMaterial({ map: scope.depthTexture })),
      boxWith(new THREE.MeshBasicMaterial({ map: sun.shadow.map.texture })),
      boxWith(new THREE.MeshBasicMaterial({ map: map(64) })),
    );

    const held = census({ scene, targets: [scope], shared: true });

    expect(held.maps).toEqual({ count: 1, bytes: MAP });
    expect(held.targets.count).toBe(2);
  });

  it('counts a target’s picture as a map where the target itself is not counted', () => {
    const scene = emptyScene();
    const scope = new THREE.WebGLRenderTarget(64, 64, { depthBuffer: false });
    scene.add(boxWith(new THREE.MeshBasicMaterial({ map: scope.texture })));

    // Nobody said the game draws into it: it is a picture like another.
    expect(census({ scene, targets: [], shared: true }).maps).toEqual({
      count: 1,
      bytes: 64 * 64 * 4,
    });
  });

  it('adds the three parts up', () => {
    const scene = emptyScene();
    const sun = new THREE.DirectionalLight();
    sun.shadow.map = new THREE.WebGLRenderTarget(128, 128);
    scene.add(sun, boxWith(new THREE.MeshStandardMaterial({ map: map(64) })));
    scene.environment = map(64);
    const square = new THREE.WebGLRenderTarget(32, 16, { depthBuffer: false });

    const held = census({ scene, targets: [square], shared: true });

    expect(held.maps).toEqual({ count: 2, bytes: 2 * MAP });
    expect(held.targets).toEqual({ count: 2, bytes: 2 * 128 * 128 * 4 + 32 * 16 * 4 });
    expect(held.meshes).toEqual({ count: 1, bytes: BOX });
    expect(held.bytes).toBe(held.maps.bytes + held.targets.bytes + held.meshes.bytes);
  });
});

describe('createTargetsKept', () => {
  it('gives a target back as it remembers it', () => {
    const kept = createTargetsKept();
    const scope = new THREE.WebGLRenderTarget(64, 64);

    expect(kept.keep(scope)).toBe(scope);
    expect(kept.held()).toEqual([scope]);
  });

  it('forgets a target once whoever keeps it disposes of it, and remembers the others', () => {
    const kept = createTargetsKept();
    const first = kept.keep(new THREE.WebGLRenderTarget(64, 64));
    const second = kept.keep(new THREE.WebGLRenderTarget(32, 32));

    first.dispose();

    expect(kept.held()).toEqual([second]);
    second.dispose();
    expect(kept.held()).toEqual([]);
  });

  it('remembers a target kept twice once, and forgets it at once', () => {
    const kept = createTargetsKept();
    const scope = new THREE.WebGLRenderTarget(64, 64);

    kept.keep(scope);
    kept.keep(scope);

    expect(kept.held()).toEqual([scope]);
    scope.dispose();
    expect(kept.held()).toEqual([]);
  });

  // three.js disposes of a target as it gives it a new size: the scope's square is made of one
  // pixel and sized with the first frame, and was forgotten there.
  it('remembers a target given a new size, until it is disposed of', () => {
    const kept = createTargetsKept();
    const scope = kept.keep(new THREE.WebGLRenderTarget(1, 1));

    scope.setSize(518, 518);
    expect(kept.held()).toEqual([scope]);
    scope.setSize(346, 346);
    expect(kept.held()).toEqual([scope]);

    scope.dispose();
    expect(kept.held()).toEqual([]);
  });

  it('forgets a target of a new size kept again after it was let go of', () => {
    const kept = createTargetsKept();
    const scope = kept.keep(new THREE.WebGLRenderTarget(1, 1));

    scope.dispose();
    kept.keep(scope);
    scope.setSize(64, 64);
    scope.dispose();

    expect(kept.held()).toEqual([]);
  });
});

describe('targetsOf', () => {
  it('finds the targets something holds itself, and those in its lists', () => {
    const own = new THREE.WebGLRenderTarget(8, 8);
    const [first, second] = [new THREE.WebGLRenderTarget(4, 4), new THREE.WebGLRenderTarget(2, 2)];
    // As a pass of three.js's keeps its own: some by name, a chain of them in a list.
    const pass = {
      enabled: true,
      strength: 0.4,
      nothing: null,
      texture: map(8),
      renderTargetBright: own,
      renderTargetsHorizontal: [first, second, null, 'not one'],
    };

    expect(targetsOf(pass)).toEqual([own, first, second]);
  });

  it('looks one level down, and no further', () => {
    const deep = new THREE.WebGLRenderTarget(8, 8);

    expect(targetsOf({ inner: { target: deep }, lists: [[deep]] })).toEqual([]);
    expect(targetsOf({})).toEqual([]);
  });
});
