import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { sliceSolid } from '@/modules/game/engine/fragments';
import { createLightPool } from '@/modules/game/engine/lightPool';
import { openEdgesOf } from '@/modules/game/engine/meshChecks';
import { createRocketView } from '@/modules/game/engine/rockets';
import { STEP } from '@/modules/game/lib/clock';
import { TEST_LAUNCHER } from '@/modules/game/lib/fixtures';
import type { Vec3 } from '@/modules/game/lib/level';
import { type Rocket, type Rockets } from '@/modules/game/lib/rockets';
import { playerId } from '@/modules/game/lib/seats';
import type { BySeat } from '@/modules/game/lib/step/matchState';
import { ROCKET_TRAIL } from '@/modules/game/lib/trail';
import { facingAlong } from '@/modules/game/lib/vec3';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A rocket of the test launcher, flying along +x at 18 m/s, its nose that way, its motor burning. */
const ROCKET_1: Rocket = {
  id: 1,
  phase: 'active',
  position: vec(2, 1.5, -3),
  velocity: vec(18, 0, 0),
  orientation: facingAlong(vec(1, 0, 0)),
  spin: vec(0, 0, 0),
  flown: 4,
  age: 0.5,
  burning: true,
  dud: null,
  weapon: TEST_LAUNCHER.id,
  by: playerId(0),
  reach: TEST_LAUNCHER.shot.length / 2,
};

/** One seat's rockets, as the view takes them: by seat. */
const flying = (...rockets: Rocket[]): BySeat<Rockets> => [{ flying: rockets, nextId: 9 }];

const camera = new THREE.PerspectiveCamera();

/** The flame of each rocket drawn: the one unlit mesh of each. */
const flamesIn = (scene: THREE.Scene) =>
  meshesIn(scene).filter(({ material }) => material instanceof THREE.MeshBasicMaterial);

/** The rockets drawn: a group each (the smoke's layer and the lights are the view's own). */
const rocketsIn = (scene: THREE.Scene) =>
  scene.children.filter((object): object is THREE.Group => object instanceof THREE.Group);

/** Every mesh of the rockets drawn. */
const meshesIn = (scene: THREE.Scene) => {
  const meshes: THREE.Mesh[] = [];
  for (const rocket of rocketsIn(scene)) {
    rocket.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        meshes.push(object);
      }
    });
  }

  return meshes;
};

/** The view in a scene of its own, with the game's pool of `lights` for flames where given. */
const view = (lights = 0) => {
  const scene = new THREE.Scene();
  const pool =
    lights > 0
      ? createLightPool(scene, { size: lights, beams: 0, flames: lights, blasts: 0 })
      : null;

  return {
    scene,
    pool,
    rockets: createRocketView(scene, { weapons: [TEST_LAUNCHER], lights: pool }),
  };
};

/** `rocket`, `by` metres further along +x. */
const on = (rocket: Rocket, by: number): Rocket => ({
  ...rocket,
  position: { ...rocket.position, x: rocket.position.x + by },
});

describe('createRocketView', () => {
  it('draws a rocket as far along as the time since the step, nose first', () => {
    const { rockets } = view();
    rockets.sync({ rockets: flying(ROCKET_1), ahead: 0.01, elapsed: 0, camera });
    const solid = rockets.solid(1, {
      position: ROCKET_1.position,
      orientation: facingAlong(vec(1, 0, 0)),
    })!;
    // Asked for as a solid, it is put where the step has it…
    expect(solid.root.position.x).toBeCloseTo(2, 6);

    rockets.sync({ rockets: flying(ROCKET_1), ahead: 0.01, elapsed: 0, camera });
    // …and drawn again where it is drawn.
    expect(solid.root.position.x).toBeCloseTo(2.18, 6);
    const nose = new THREE.Vector3(0, 0, 1).applyQuaternion(solid.root.quaternion);
    expect(nose.x).toBeCloseTo(1, 6);
    rockets.dispose();
  });

  it('turns it as the world turns it, not as it goes: its nose where its fins hold it', () => {
    const { scene, rockets } = view();
    // Going along +x, its nose up (it was fired up, and has not yet turned), spinning about z.
    const up = { ...ROCKET_1, orientation: facingAlong(vec(0, 1, 0)), spin: vec(0, 0, 2) };
    rockets.sync({ rockets: flying(up), ahead: 0, elapsed: 0, camera });
    const [root] = rocketsIn(scene);
    const nose = new THREE.Vector3(0, 0, 1).applyQuaternion(root.quaternion);

    expect(nose.y).toBeCloseTo(1, 6);
    // A frame ahead, it has turned with its spin, about z: its nose a little toward −x.
    rockets.sync({ rockets: flying(up), ahead: 0.02, elapsed: 0, camera });
    const later = new THREE.Vector3(0, 0, 1).applyQuaternion(root.quaternion);
    expect(later.x).toBeCloseTo(-Math.sin(0.04), 4);
    expect(later.y).toBeCloseTo(Math.cos(0.04), 4);
    rockets.dispose();
  });

  it('shows its flame while its motor burns, and none before it lights or once it is out', () => {
    const { scene, rockets } = view();
    rockets.sync({
      rockets: flying({ ...ROCKET_1, burning: false }),
      ahead: 0,
      elapsed: 0,
      camera,
    });
    const [flame] = flamesIn(scene);

    expect(flamesIn(scene)).toHaveLength(1);
    expect(flame.visible).toBe(false);
    rockets.sync({ rockets: flying(ROCKET_1), ahead: 0, elapsed: 0, camera });
    expect(flame.visible).toBe(true);
    rockets.sync({
      rockets: flying({ ...ROCKET_1, burning: false }),
      ahead: 0,
      elapsed: 0,
      camera,
    });
    expect(flame.visible).toBe(false);
    rockets.dispose();
  });

  it('gives the laser closed solids, which a cut across its middle leaves in two', () => {
    const { rockets } = view();
    rockets.sync({ rockets: flying(ROCKET_1), ahead: 0, elapsed: 0, camera });
    const solid = rockets.solid(1, {
      position: ROCKET_1.position,
      orientation: facingAlong(vec(1, 0, 0)),
    })!;

    expect(solid.parts.length).toBeGreaterThan(1);
    for (const { mesh, face } of solid.parts) {
      expect(openEdgesOf(mesh.geometry)).toBe(0);
      // Cut, it shows its launcher's cut face (R4).
      expect(face).toBe(TEST_LAUNCHER.cutFace);
    }
    // In its own frame, as cuts are made: its nose along +z.
    const sliced = sliceSolid(solid, { point: vec(0, 0, -0.05), normal: vec(0, 0.2, 1) });
    expect(sliced?.pieces.filter((piece) => !piece.crumb)).toHaveLength(2);
    // Nothing of it is further from its middle than its reach, fins and flame aside.
    const box = new THREE.Box3();
    for (const { mesh } of solid.parts) {
      box.expandByObject(mesh);
    }
    expect(box.max.x - 2).toBeLessThanOrEqual(ROCKET_1.reach + 1e-6);
    expect(2 - box.min.x).toBeLessThanOrEqual(ROCKET_1.reach + 1e-6);
    rockets.dispose();
  });

  it('lets a rocket go once the step has no more of it, and has no solid of it then', () => {
    const { scene, rockets } = view();
    rockets.sync({ rockets: flying(ROCKET_1), ahead: 0, elapsed: 0, camera });
    const drawn = meshesIn(scene).length;
    rockets.sync({ rockets: flying(), ahead: 0, elapsed: 0, camera });

    expect(drawn).toBeGreaterThan(0);
    expect(meshesIn(scene)).toHaveLength(0);
    expect(
      rockets.solid(1, { position: ROCKET_1.position, orientation: facingAlong(vec(1, 0, 0)) }),
    ).toBeNull();
    rockets.dispose();
  });

  it('leaves smoke behind its nozzle while its motor burns, which lingers once it is out', () => {
    const { rockets } = view();
    const frame = (...going: Rocket[]) =>
      rockets.sync({ rockets: flying(...going), ahead: 0, elapsed: STEP, camera });

    frame(ROCKET_1);
    expect(rockets.puffs()).toBe(0);
    // Some way on, a puff every so far of it.
    frame(on(ROCKET_1, 3.5 * ROCKET_TRAIL.spacing));
    expect(rockets.puffs()).toBe(3);
    // Its motor out, it leaves none; gone, its smoke stays where it was left.
    frame({ ...on(ROCKET_1, 8 * ROCKET_TRAIL.spacing), burning: false });
    frame();
    expect(rockets.puffs()).toBe(3);
    for (let n = 0; n < Math.ceil(ROCKET_TRAIL.lasts / STEP); n++) {
      frame();
    }
    expect(rockets.puffs()).toBe(0);
    rockets.dispose();
  });

  it("lights its nozzle in its flame's colour while its motor burns: the youngest's", () => {
    const { scene, rockets, pool } = view(1);
    const eye = vec(0, 2, 8);
    const [light] = pool!.lights();
    const older = { ...on(ROCKET_1, 10), id: 2, age: 0.9 };
    rockets.sync({ rockets: flying(older, ROCKET_1), ahead: 0, elapsed: STEP, camera });
    pool!.light(eye);

    expect(pool!.lights()).toHaveLength(1);
    expect(light.intensity).toBeGreaterThan(0);
    expect(light.position.x).toBeCloseTo(ROCKET_1.position.x - TEST_LAUNCHER.shot.length / 2, 6);
    expect(light.color.getHexString()).toBe(
      new THREE.Color(TEST_LAUNCHER.shot.color).getHexString(),
    );
    rockets.sync({
      rockets: flying({ ...ROCKET_1, burning: false }),
      ahead: 0,
      elapsed: STEP,
      camera,
    });
    pool!.light(eye);
    expect(light.intensity).toBe(0);

    rockets.dispose();
    pool!.dispose();
    expect(scene.children).toEqual([]);
  });

  it('tells two seats’ rockets of the same id apart, and lets go of each on its own', () => {
    const { scene, rockets } = view();
    const [hers] = flying(ROCKET_1);
    const [theirs] = flying(on(ROCKET_1, 20));
    const places = () =>
      rocketsIn(scene)
        .map(({ position }) => position.x)
        .sort((a, b) => a - b);
    const frame = (...seats: Rockets[]) =>
      rockets.sync({ rockets: seats, ahead: 0, elapsed: STEP, camera });

    frame(hers, theirs);
    const [first, second] = rocketsIn(scene);
    expect(places()).toEqual([2, 22]);
    frame(hers, theirs);
    // The same two groups, neither made again nor moved into the other's place.
    expect(rocketsIn(scene)).toEqual([first, second]);
    // No smoke between the two: each goes from where it was itself.
    expect(rockets.puffs()).toBe(0);

    frame({ flying: [], nextId: 9 }, theirs);
    expect(places()).toEqual([22]);
    // What the laser cuts is seat 0's: hers is gone, and the other's is not taken for it.
    expect(
      rockets.solid(1, { position: ROCKET_1.position, orientation: ROCKET_1.orientation }),
    ).toBeNull();
    // A seat that is not in the match any more takes hers with her.
    frame({ flying: [], nextId: 9 });
    expect(places()).toEqual([]);
    rockets.dispose();
  });

  it('draws nothing of a weapon there is not', () => {
    const { scene, rockets } = view();
    rockets.sync({
      rockets: flying({ ...ROCKET_1, weapon: 'nothing' }),
      ahead: 0,
      elapsed: 0,
      camera,
    });

    expect(meshesIn(scene)).toHaveLength(0);
    rockets.dispose();
  });
});
