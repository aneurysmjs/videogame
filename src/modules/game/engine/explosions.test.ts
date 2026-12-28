import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createExplosionView, type ExplosionViewParams } from '@/modules/game/engine/explosions';
import { createLightPool } from '@/modules/game/engine/lightPool';
import { BLAST_LOOK } from '@/modules/game/lib/explosionLook';
import { EXPLOSION, type Explosion, type Explosions } from '@/modules/game/lib/explosions';
import { TEST_GRENADE_LAUNCHER, TEST_LAUNCHER } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** The layers of particles in the scene: meshes on an instanced quad, by how many each draws. */
const layersIn = (scene: THREE.Scene) =>
  scene.children
    .filter(
      (object): object is THREE.Mesh =>
        object instanceof THREE.Mesh && object.geometry instanceof THREE.InstancedBufferGeometry,
    )
    .map((mesh) =>
      mesh.visible ? (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount : 0,
    );

const lightsIn = (scene: THREE.Scene) =>
  scene.children.filter((object): object is THREE.PointLight => object instanceof THREE.PointLight);

const going = (...explosions: Explosion[]): Explosions => ({ going: explosions, nextId: 9 });

/** The test launcher's blast, 3.5 m across its radius, just gone off. */
const ROCKET_BLAST: Explosion = {
  id: 3,
  at: vec(0, 1, 0),
  radius: 3.5,
  weapon: TEST_LAUNCHER.id,
  age: 0,
  among: [],
};

/** A grenade's blast, 6 m across its radius, just gone off on the floor. */
const GRENADE_BLAST: Explosion = {
  id: 4,
  at: vec(5, 0.12, -2),
  radius: 6,
  weapon: TEST_GRENADE_LAUNCHER.id,
  age: 0,
  among: [],
};

const CAMERA = new THREE.PerspectiveCamera();

interface ViewParams extends Partial<Omit<ExplosionViewParams, 'lights'>> {
  /** How many lights the game's pool has for blasts: none unless given, as a low tier. */
  lights?: number;
}

/** The view in a scene of its own, with the game's pool of lights where it has one. */
const view = ({ lights = 0, ...params }: ViewParams = {}) => {
  const scene = new THREE.Scene();
  const pool =
    lights > 0
      ? createLightPool(scene, { size: lights, beams: 0, flames: 0, blasts: lights })
      : null;
  const explosions = createExplosionView(scene, {
    weapons: [TEST_LAUNCHER, TEST_GRENADE_LAUNCHER],
    lights: pool,
    ...params,
  });
  /** A frame: the view draws, then the game lights what it offered. */
  const sync = (...shown: Explosion[]) => {
    explosions.sync({ explosions: going(...shown), ahead: 0, camera: CAMERA });
    pool?.light(vec(0, 2, 8));
  };

  return { scene, explosions, sync, pool };
};

describe('createExplosionView', () => {
  it('draws a rocket’s as a grenade’s is, at its own radius, lit in its own fire’s colour', () => {
    const { scene, explosions, sync } = view({ lights: 1 });
    const before = scene.children.length;

    sync({ ...ROCKET_BLAST, age: 0.1 });
    const [bright, clouds, ground] = layersIn(scene);
    const [light] = lightsIn(scene);

    expect(scene.children).toHaveLength(before);
    expect(bright).toBeGreaterThan(10);
    expect(clouds).toBeGreaterThan(10);
    expect(ground).toBe(2);
    expect(light.intensity).toBeGreaterThan(0);
    expect(`#${light.color.getHexString()}`).toBe(TEST_LAUNCHER.shot.impactColor);
    explosions.dispose();
  });

  it('draws a grenade’s in three layers, however many go off', () => {
    const { scene, explosions, sync } = view();
    const before = scene.children.length;

    sync({ ...GRENADE_BLAST, age: 0.1 });
    const one = layersIn(scene);
    sync(
      ...[1, 2, 3, 4, 5].map((n) => ({
        ...GRENADE_BLAST,
        id: n,
        age: 0.1,
        at: vec(n * 3, 0.12, 0),
      })),
    );
    const five = layersIn(scene);

    expect(scene.children).toHaveLength(before);
    expect(one).toHaveLength(3);
    // Its flash and sparks; its flames (its smoke comes after); on the ground, its shockwave and glow.
    expect(one[0]).toBeGreaterThan(10);
    expect(one[1]).toBeGreaterThan(10);
    expect(one[2]).toBe(2);
    expect(five[0]).toBe(one[0] * 5);
    explosions.dispose();
  });

  it('draws the youngest first: past its room, what is dropped is old smoke, not a new blast', () => {
    const { scene, explosions, sync } = view();
    // A hundred blasts' smoke, far more than it has room for, and one just gone off far from it.
    const old = Array.from({ length: 100 }, (_, n) => ({
      ...GRENADE_BLAST,
      id: n + 1,
      age: BLAST_LOOK.fire + 0.2,
      at: vec(-40 + (n % 10), 0.12, -40 + Math.floor(n / 10)),
    }));
    const young: Explosion = { ...GRENADE_BLAST, id: 101, age: 0.15, at: vec(30, 0.12, 30) };
    sync(young);
    const alone = layersIn(scene);
    sync(...old, young);
    const crowded = layersIn(scene);

    const [, clouds] = scene.children.filter(
      (object): object is THREE.Mesh =>
        object instanceof THREE.Mesh && object.geometry instanceof THREE.InstancedBufferGeometry,
    );
    const centres = clouds.geometry.getAttribute('center');
    const nearYoung = Array.from({ length: crowded[1] }, (_, n) =>
      Math.hypot(centres.getX(n) - 30, centres.getZ(n) - 30),
    ).filter((distance) => distance < 10);

    // Every flame of the young blast is drawn, its flash and sparks too, among the old smoke.
    expect(crowded[1]).toBeGreaterThan(alone[1]);
    expect(nearYoung).toHaveLength(alone[1]);
    expect(crowded[0]).toBe(alone[0]);
    explosions.dispose();
  });

  it('leaves only its smoke after a second, and nothing once it is let go', () => {
    const { scene, explosions, sync } = view();
    const layers = (age: number) => {
      sync({ ...GRENADE_BLAST, age });

      return layersIn(scene);
    };

    const [bright, smoke, ground] = layers(BLAST_LOOK.fire + 0.05);
    expect([bright, ground]).toEqual([0, 0]);
    expect(smoke).toBeGreaterThan(0);
    expect(layers(EXPLOSION.shown)).toEqual([0, 0, 0]);
    sync();
    expect(layersIn(scene)).toEqual([0, 0, 0]);
    explosions.dispose();
  });

  it('lights the pool’s lights, the youngest blasts first, in their fire’s colour', () => {
    const { scene, explosions, sync } = view({ lights: 2 });
    const lights = lightsIn(scene);

    expect(lights).toHaveLength(2);
    expect(lights.map(({ intensity }) => intensity)).toEqual([0, 0]);

    sync(
      { ...GRENADE_BLAST, id: 1, age: 0.3, at: vec(10, 0.1, 0) },
      { ...GRENADE_BLAST, id: 2, age: 0, at: vec(20, 0.1, 0) },
      { ...GRENADE_BLAST, id: 3, age: 0.1, at: vec(30, 0.1, 0) },
      { ...ROCKET_BLAST, id: 5, age: 0.2 },
    );
    expect(lights.map(({ position }) => position.x)).toEqual([20, 30]);
    expect(lights[0].intensity).toBeGreaterThan(lights[1].intensity);
    expect(`#${lights[0].color.getHexString()}`).toBe(TEST_GRENADE_LAUNCHER.shot.impactColor);

    sync({ ...GRENADE_BLAST, age: 0.6 });
    expect(lights.map(({ intensity }) => intensity)).toEqual([0, 0]);
    explosions.dispose();
    // The lights are the game's: they outlive the view.
    expect(lightsIn(scene)).toEqual(lights);
  });

  it('throws no light without a pool (a low tier)', () => {
    const { scene, explosions, sync } = view();
    sync(GRENADE_BLAST);

    expect(lightsIn(scene)).toEqual([]);
    expect(layersIn(scene)[2]).toBe(2);
    explosions.dispose();
  });

  it('lays its shockwave on the block it burst on', () => {
    const block = { min: vec(3, 0, -4), max: vec(7, 1.5, 0) };
    const { scene, explosions, sync } = view({ blocks: [block] });
    sync({ ...GRENADE_BLAST, at: vec(5, 1.62, -2) });
    const ground = scene.children.find(
      (object): object is THREE.Mesh =>
        object instanceof THREE.Mesh && object.renderOrder === 0 && object.visible,
    );
    const centre = (ground!.geometry as THREE.InstancedBufferGeometry).getAttribute('center');

    expect(centre.getY(0)).toBeCloseTo(1.5 + BLAST_LOOK.lift, 6);
    explosions.dispose();
  });

  it('draws nothing of a weapon there is not, and lets everything go on dispose', () => {
    const { scene, explosions, sync, pool } = view({ lights: 2 });
    sync({ ...ROCKET_BLAST, weapon: 'nothing' });
    expect(layersIn(scene)).toEqual([0, 0, 0]);

    sync(ROCKET_BLAST, GRENADE_BLAST);
    expect(layersIn(scene)[0]).toBeGreaterThan(0);
    explosions.dispose();
    pool?.dispose();
    expect(scene.children).toEqual([]);
  });
});
