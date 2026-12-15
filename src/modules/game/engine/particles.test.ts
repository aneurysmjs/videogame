import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createParticles, type Particle } from '@/modules/game/engine/particles';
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
});
