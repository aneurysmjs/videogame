import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createExplosionView } from '@/modules/game/engine/explosions';
import { EXPLOSION, type Explosion, type Explosions } from '@/modules/game/lib/explosions';
import { TEST_GRENADE_LAUNCHER, TEST_LAUNCHER } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

type Glow = THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;

/** Every mesh in the scene. */
const meshesIn = (scene: THREE.Scene) => {
  const meshes: Glow[] = [];
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      meshes.push(object as Glow);
    }
  });

  return meshes;
};

const going = (...explosions: Explosion[]): Explosions => ({ going: explosions, nextId: 9 });

/** The test launcher's blast, 3.5 m across its radius, just gone off. */
const ROCKET_BLAST: Explosion = {
  id: 3,
  at: vec(0, 1, 0),
  radius: 3.5,
  weapon: TEST_LAUNCHER.id,
  age: 0,
};

const view = () => {
  const scene = new THREE.Scene();
  const explosions = createExplosionView(scene, {
    weapons: [TEST_LAUNCHER, TEST_GRENADE_LAUNCHER],
  });

  return { scene, explosions };
};

describe('createExplosionView', () => {
  it('draws one swelling to its radius and fading, then lets it go', () => {
    const { scene, explosions } = view();
    const at = (age: number) => {
      explosions.sync({ explosions: going({ ...ROCKET_BLAST, age }), ahead: 0 });
      const [fireball] = meshesIn(scene);

      return { size: fireball.scale.x, opacity: fireball.material.opacity };
    };

    const start = at(0);
    const swollen = at(EXPLOSION.shown / 2);
    expect(start.size).toBeLessThan(swollen.size);
    expect(swollen.size).toBeCloseTo(3.5, 6);
    expect(swollen.opacity).toBeLessThan(start.opacity);

    explosions.sync({ explosions: going(), ahead: 0 });
    expect(meshesIn(scene)).toHaveLength(0);
    explosions.dispose();
  });

  it('draws each in its own weapon’s colours, where it went off, whatever set it off', () => {
    const { scene, explosions } = view();
    explosions.sync({
      explosions: going(ROCKET_BLAST, {
        ...ROCKET_BLAST,
        id: 4,
        at: vec(5, 0.12, -2),
        radius: 6,
        weapon: TEST_GRENADE_LAUNCHER.id,
      }),
      ahead: 0,
    });
    const meshes = meshesIn(scene);
    const colours = (at: Vec3) =>
      meshes
        .filter(({ position }) => position.distanceTo(new THREE.Vector3(at.x, at.y, at.z)) < 1e-9)
        .map(({ material }) => `#${material.color.getHexString()}`);

    expect(meshes).toHaveLength(4);
    expect(colours(vec(0, 1, 0))).toEqual([
      TEST_LAUNCHER.shot.impactColor,
      TEST_LAUNCHER.shot.color,
    ]);
    expect(colours(vec(5, 0.12, -2))).toEqual([
      TEST_GRENADE_LAUNCHER.shot.impactColor,
      TEST_GRENADE_LAUNCHER.shot.color,
    ]);
    explosions.dispose();
  });

  it('draws nothing of a weapon there is not, and lets everything go on dispose', () => {
    const { scene, explosions } = view();
    explosions.sync({
      explosions: going({ ...ROCKET_BLAST, weapon: 'nothing' }),
      ahead: 0,
    });
    expect(meshesIn(scene)).toHaveLength(0);

    explosions.sync({ explosions: going(ROCKET_BLAST), ahead: 0 });
    expect(meshesIn(scene)).toHaveLength(2);
    explosions.dispose();
    expect(meshesIn(scene)).toHaveLength(0);
  });
});
