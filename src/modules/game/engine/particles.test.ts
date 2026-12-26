import * as THREE from 'three';
import type { NodeMaterial } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { createParticles, type Particle, type Particles } from '@/modules/game/engine/particles';
import { attributesRead, walk } from '@/modules/game/engine/testNodes';
import type { Vec3 } from '@/modules/game/lib/level';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

const RED = new THREE.Color('#ff0000');

const particle = (at: Vec3, extra: Partial<Particle> = {}): Particle => ({
  at,
  size: 1,
  color: RED,
  opacity: 0.5,
  ...extra,
});

/** A camera at the origin. */
const eye = () => new THREE.PerspectiveCamera();

/** What the layer's mesh draws: its copies' places, in the order drawn. */
function centres(mesh: THREE.Mesh): number[] {
  const geometry = mesh.geometry as THREE.InstancedBufferGeometry;
  const centre = geometry.getAttribute('center') as THREE.InstancedBufferAttribute;

  return Array.from({ length: geometry.instanceCount }, (_, n) => centre.getZ(n));
}

/** The material a layer is drawn with: its shader is nodes. */
const materialOf = (layer: Particles) => layer.mesh.material as NodeMaterial;

describe('createParticles', () => {
  it('draws what is added in one mesh, and nothing when nothing is', () => {
    const scene = new THREE.Scene();
    const layer = createParticles(scene, { capacity: 8, blend: 'add' });

    expect(scene.children).toEqual([layer.mesh]);
    expect(layer.mesh.visible).toBe(false);

    layer.add(particle(vec(0, 0, -1)));
    layer.add(particle(vec(0, 0, -2), { streak: vec(0, -1, 0), hollow: 0.5 }));
    layer.show(eye());

    const geometry = layer.mesh.geometry as THREE.InstancedBufferGeometry;
    expect(layer.count()).toBe(2);
    expect(layer.mesh.visible).toBe(true);
    expect(geometry.getAttribute('streak').getY(1)).toBe(-1);
    expect(geometry.getAttribute('hollow').getX(1)).toBe(0.5);
    expect(geometry.getAttribute('alpha').getX(0)).toBe(0.5);

    layer.clear();
    layer.show(eye());
    expect(layer.count()).toBe(0);
    expect(layer.mesh.visible).toBe(false);
    layer.dispose();
  });

  it('draws what is mixed in back to front, and what is added as it came', () => {
    const scene = new THREE.Scene();
    const mixed = createParticles(scene, { capacity: 8, blend: 'mix' });
    const added = createParticles(scene, { capacity: 8, blend: 'add' });

    for (const layer of [mixed, added]) {
      for (const z of [-2, -9, -5]) {
        layer.add(particle(vec(0, 0, z)));
      }
      layer.show(eye());
    }

    expect(centres(mixed.mesh)).toEqual([-9, -5, -2]);
    expect(centres(added.mesh)).toEqual([-2, -9, -5]);
  });

  it('keeps each colour as it was added, and drops what is past its capacity or unseen', () => {
    const scene = new THREE.Scene();
    const layer = createParticles(scene, { capacity: 2, blend: 'add' });
    const colour = new THREE.Color('#00ff00');

    layer.add(particle(vec(0, 0, -1), { color: colour }));
    colour.set('#0000ff');
    layer.add(particle(vec(0, 0, -2), { opacity: 0 }));
    layer.add(particle(vec(0, 0, -3), { color: colour }));
    layer.add(particle(vec(0, 0, -4)));
    layer.show(eye());

    const tint = (layer.mesh.geometry as THREE.InstancedBufferGeometry).getAttribute('tint');
    expect(layer.count()).toBe(2);
    expect([tint.getX(0), tint.getY(0), tint.getZ(0)]).toEqual([0, 1, 0]);
    expect([tint.getX(1), tint.getY(1), tint.getZ(1)]).toEqual([0, 0, 1]);
  });

  it('lets go of everything on dispose', () => {
    const scene = new THREE.Scene();
    const layer = createParticles(scene, { capacity: 4, blend: 'mix', facing: 'up' });
    let released = 0;
    layer.mesh.geometry.addEventListener('dispose', () => (released += 1));
    (layer.mesh.material as THREE.Material).addEventListener('dispose', () => (released += 1));

    layer.dispose();

    expect(scene.children).toEqual([]);
    expect(released).toBe(2);
  });

  /** The layer's material as it is set for a pass drawn by `renderer`. */
  const blendingFor = (layer: Particles, renderer: object) => {
    (layer.mesh.onBeforeRender as (renderer: object) => void)(renderer);

    return materialOf(layer).blending;
  };

  /** A renderer as a layer reads it: its curve, and what it is drawing into. */
  const drawing = (
    toneMapping: THREE.ToneMapping,
    target: THREE.WebGLRenderTarget | null = null,
  ) => ({
    toneMapping,
    outputColorSpace: THREE.SRGBColorSpace,
    getRenderTarget: () => target,
  });

  it('adds what glows up while the picture has no curve, as it always did', () => {
    const scene = new THREE.Scene();
    const layer = createParticles(scene, { capacity: 4, blend: 'add' });

    expect(materialOf(layer).blending).toBe(THREE.AdditiveBlending);
    expect(blendingFor(layer, drawing(THREE.NoToneMapping))).toBe(THREE.AdditiveBlending);
    layer.dispose();
  });

  it('screens what glows under a curve: never past white, on the canvas and in the scope’s lens', () => {
    const scene = new THREE.Scene();
    const layer = createParticles(scene, { capacity: 4, blend: 'add' });
    const material = materialOf(layer);
    // The lens is marked as a display: three.js applies the curve there too.
    const lens = Object.assign(new THREE.WebGLRenderTarget(1, 1), { isXRRenderTarget: true });

    expect(blendingFor(layer, drawing(THREE.NeutralToneMapping))).toBe(THREE.CustomBlending);
    expect(material.blendSrc).toBe(THREE.OneFactor);
    expect(material.blendDst).toBe(THREE.OneMinusSrcColorFactor);
    expect(blendingFor(layer, drawing(THREE.NeutralToneMapping, lens))).toBe(THREE.CustomBlending);
    // Any other render target is drawn without the curve: added up, as its shader is built there.
    expect(
      blendingFor(layer, drawing(THREE.NeutralToneMapping, new THREE.WebGLRenderTarget(1, 1))),
    ).toBe(THREE.AdditiveBlending);
    // And back, once the picture has no curve again.
    expect(blendingFor(layer, drawing(THREE.NoToneMapping))).toBe(THREE.AdditiveBlending);
    layer.dispose();
  });

  it('leaves what is mixed in mixed in, with or without a curve', () => {
    const scene = new THREE.Scene();
    const layer = createParticles(scene, { capacity: 4, blend: 'mix' });

    expect(layer.mesh.onBeforeRender).toBe(THREE.Object3D.prototype.onBeforeRender);
    expect(materialOf(layer).blending).toBe(THREE.NormalBlending);
    layer.dispose();
  });

  it('draws a layer once, both its sides, over what is behind it and fogged by its own shader', () => {
    const scene = new THREE.Scene();

    for (const blend of ['add', 'mix'] as const) {
      const layer = createParticles(scene, { capacity: 4, blend, order: 3 });

      expect(materialOf(layer)).toMatchObject({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        // One draw for both sides: three.js would draw a see-through material's back, then its
        // front, two draws and two programs a layer.
        forceSinglePass: true,
        // Not by three.js's node fog, which comes before the curve: by the shader, after it.
        fog: false,
      });
      expect(layer.mesh.renderOrder).toBe(3);
      expect(layer.mesh.frustumCulled).toBe(false);
      layer.dispose();
    }
  });

  it('draws layers of a kind with one shader, so with one program: three.js makes one for each set of nodes', () => {
    const scene = new THREE.Scene();
    const layers = [
      createParticles(scene, { capacity: 4, blend: 'add' }),
      createParticles(scene, { capacity: 9, blend: 'add', order: 2 }),
      createParticles(scene, { capacity: 4, blend: 'mix' }),
      createParticles(scene, { capacity: 4, blend: 'add', facing: 'up' }),
    ];
    const [glow, sparks, smoke, ground] = layers.map(materialOf);

    expect(sparks).not.toBe(glow);
    expect(sparks.vertexNode).toBe(glow.vertexNode);
    expect(sparks.fragmentNode).toBe(glow.fragmentNode);
    // Mixed in, it is fogged another way; lying flat, it is placed another way.
    expect(smoke.fragmentNode).not.toBe(glow.fragmentNode);
    expect(ground.vertexNode).not.toBe(glow.vertexNode);
    layers.forEach((layer) => layer.dispose());
  });

  it('places a copy by its own attributes: stretched along its streak only when it faces the camera', () => {
    const scene = new THREE.Scene();
    const facing = createParticles(scene, { capacity: 4, blend: 'add' });
    const flat = createParticles(scene, { capacity: 4, blend: 'add', facing: 'up' });
    const placedBy = (layer: Particles) => attributesRead(walk(materialOf(layer).vertexNode!));

    expect(placedBy(facing).sort()).toEqual(['center', 'position', 'size', 'streak']);
    expect(placedBy(flat).sort()).toEqual(['center', 'position', 'size']);
    // Each is an attribute the layer fills, a copy at a time.
    for (const name of ['center', 'size', 'streak', 'tint', 'alpha', 'hollow']) {
      expect(facing.mesh.geometry.getAttribute(name)).toBeInstanceOf(
        THREE.InstancedBufferAttribute,
      );
    }
    facing.dispose();
    flat.dispose();
  });
});
