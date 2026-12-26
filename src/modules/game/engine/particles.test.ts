import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createParticles, type Particle, SCREENED_GLOW } from '@/modules/game/engine/particles';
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
  const blendingFor = (layer: ReturnType<typeof createParticles>, renderer: object) => {
    (layer.mesh.onBeforeRender as (renderer: object) => void)(renderer);

    return (layer.mesh.material as THREE.ShaderMaterial).blending;
  };

  /** A renderer as a layer reads it: its curve, and what it is drawing into. */
  const drawing = (toneMapping: THREE.ToneMapping, target: object | null = null) => ({
    toneMapping,
    getRenderTarget: () => target,
  });

  it('adds what glows up while the picture has no curve, as it always did', () => {
    const scene = new THREE.Scene();
    const layer = createParticles(scene, { capacity: 4, blend: 'add' });

    expect((layer.mesh.material as THREE.ShaderMaterial).blending).toBe(THREE.AdditiveBlending);
    expect(blendingFor(layer, drawing(THREE.NoToneMapping))).toBe(THREE.AdditiveBlending);
    layer.dispose();
  });

  it('screens what glows under a curve: never past white, on the canvas and in the scope’s lens', () => {
    const scene = new THREE.Scene();
    const layer = createParticles(scene, { capacity: 4, blend: 'add' });
    const material = layer.mesh.material as THREE.ShaderMaterial;

    expect(blendingFor(layer, drawing(THREE.NeutralToneMapping))).toBe(THREE.CustomBlending);
    expect(material.blendSrc).toBe(THREE.OneFactor);
    expect(material.blendDst).toBe(THREE.OneMinusSrcColorFactor);
    // The lens is marked as a display: three.js applies the curve there too.
    expect(blendingFor(layer, drawing(THREE.NeutralToneMapping, { isXRRenderTarget: true }))).toBe(
      THREE.CustomBlending,
    );
    // Any other render target is drawn without the curve: added up, as the shader expects.
    expect(blendingFor(layer, drawing(THREE.NeutralToneMapping, {}))).toBe(THREE.AdditiveBlending);
    // And back, once the picture has no curve again.
    expect(blendingFor(layer, drawing(THREE.NoToneMapping))).toBe(THREE.AdditiveBlending);
    layer.dispose();
  });

  it('leaves what is mixed in mixed in, with or without a curve', () => {
    const scene = new THREE.Scene();
    const layer = createParticles(scene, { capacity: 4, blend: 'mix' });

    expect(layer.mesh.onBeforeRender).toBe(THREE.Object3D.prototype.onBeforeRender);
    expect((layer.mesh.material as THREE.ShaderMaterial).blending).toBe(THREE.NormalBlending);
    layer.dispose();
  });

  it('sends every particle through the curve before the colour space, and multiplies a screened one by its share', () => {
    const scene = new THREE.Scene();
    const layer = createParticles(scene, { capacity: 4, blend: 'add' });
    const { fragmentShader } = layer.mesh.material as THREE.ShaderMaterial;

    expect(fragmentShader.indexOf('#include <tonemapping_fragment>')).toBeGreaterThan(-1);
    expect(fragmentShader.indexOf('#include <tonemapping_fragment>')).toBeLessThan(
      fragmentShader.indexOf('#include <colorspace_fragment>'),
    );
    expect(fragmentShader).toContain('#if defined(ADDED) && defined(TONE_MAPPING)');
    layer.dispose();
  });

  it('lays on more of what glows where it is screened, to make up for what screening takes off', () => {
    const scene = new THREE.Scene();
    const glow = createParticles(scene, { capacity: 4, blend: 'add' });
    const smoke = createParticles(scene, { capacity: 4, blend: 'mix' });
    const { fragmentShader, defines } = glow.mesh.material as THREE.ShaderMaterial;

    expect(defines.SCREENED_GLOW).toBe(SCREENED_GLOW.toFixed(2));
    expect(SCREENED_GLOW).toBeGreaterThan(1);
    // Only under a curve, only what glows, after the curve (the colour stays its own), and never
    // more than all of it.
    const raised = fragmentShader.indexOf(
      'gl_FragColor.rgb *= min(1.0, gl_FragColor.a * SCREENED_GLOW);',
    );
    expect(raised).toBeGreaterThan(fragmentShader.indexOf('#include <tonemapping_fragment>'));
    expect((smoke.mesh.material as THREE.ShaderMaterial).defines.SCREENED_GLOW).toBeUndefined();
    glow.dispose();
    smoke.dispose();
  });
});
