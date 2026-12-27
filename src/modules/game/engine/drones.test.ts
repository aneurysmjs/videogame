import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDroneView, FLASH } from '@/modules/game/engine/drones';
import type { DrawnOwner } from '@/modules/game/engine/drones';
import { GLOW } from '@/modules/game/engine/glow';
import type { DroneDefinition } from '@/modules/game/lib/content';
import {
  createDrones,
  DRONE,
  type Drone,
  type DroneKind,
  type DroneKinds,
  type Patient,
} from '@/modules/game/lib/drones';
import { TEST_DRONE, TEST_INTERCEPTOR, TEST_MEDIC, TEST_SQUAD } from '@/modules/game/lib/fixtures';
import { INTERCEPT, type ShownInterception } from '@/modules/game/lib/intercept';

const FRAME = 1 / 60;
/** Far enough off that no drone fades, and one that would not fade one anyway. */
const FADE = { droneFadeStart: 3, droneFadeEnd: 1.6 };

/** A type that carries no weapon as the rules take it: its own numbers. */
function unarmed(definition: DroneDefinition): DroneKind {
  return {
    id: definition.id,
    tuning: definition.tuning,
    movement: definition.movement,
    targeting: definition.targeting,
    interceptors: definition.interceptors,
    abilities: definition.abilities,
    weapon: null,
  };
}

/** The test drone, the test Medic and the test Interceptor, as the rules take them. */
const MEDIC_KINDS: DroneKinds = {
  ...TEST_SQUAD.kinds,
  [TEST_MEDIC.id]: unarmed(TEST_MEDIC),
  [TEST_INTERCEPTOR.id]: unarmed(TEST_INTERCEPTOR),
};

/** Their owner at the middle, unhurt: nobody repairs her. */
const UNHURT: Patient = {
  position: { x: 0, y: 0, z: 0 },
  health: 100,
  maxHealth: 100,
  alive: true,
};

/** What each drone's repair beam is called in the scene. */
const BEAM = 'drone-repair-beam';
/** What the group of the zaps of their stops is called in the scene. */
const ZAPS = 'drone-intercepts';
/** Whether something in the scene is a drone itself: neither a repair beam nor the zaps. */
const isDrone = (child: THREE.Object3D) => child.name !== BEAM && child.name !== ZAPS;
/** How tall their owner's model is drawn here, in metres. */
const HEIGHT = 1.8;

/**
 * What a frame is drawn with besides the drones: power, their owner as the state has her, and as
 * she is drawn (where the state has her, unless given).
 */
interface DrawWith {
  powered?: boolean;
  patient?: Patient;
  owner?: DrawnOwner;
  /** What the drones stopped in the last moments. None unless given. */
  interceptions?: readonly ShownInterception[];
}

/** A zap as drawn: whether it shows, its bar and its spark. */
interface DrawnZap {
  visible: boolean;
  bar: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  spark: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

/** A drone's repair beam as drawn: whether it shows, and its glow. */
interface DrawnBeam {
  visible: boolean;
  glow: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}

interface Stage {
  scene: THREE.Scene;
  /** Draw `frames` frames of the drones as they are in `current`. */
  draw(current: readonly Drone[], frames?: number, powered?: boolean): void;
  /** Draw one frame of `current`, round an owner as `drawn` says. */
  drawWith(current: readonly Drone[], drawn: DrawWith): void;
  /** Each drone's eye colour (`#rrggbb`), by its id. */
  lights(): Record<number, string>;
  /** Each drone's jet, in the order the drones were first drawn. */
  jets(): THREE.Mesh[];
  /** Each drone's body colour (`#rrggbb`), in the order they are in the scene. */
  bodies(): string[];
  /** Each drone's repair beam, in the order the drones were first drawn. */
  beams(): DrawnBeam[];
  /** Every zap made so far, shown or not, in the order they were made. */
  zaps(): DrawnZap[];
  dispose(): void;
}

function stage(definitions: readonly DroneDefinition[] = [TEST_DRONE], glows = false): Stage {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, 20);
  const view = createDroneView(scene, { definitions, glows });
  const sync = (
    current: readonly Drone[],
    {
      powered = true,
      patient = UNHURT,
      owner = { feet: new THREE.Vector3().copy(patient.position), height: HEIGHT },
      interceptions = [],
    }: DrawWith,
  ) =>
    view.sync({
      previous: current,
      current,
      alpha: 1,
      frameTime: FRAME,
      camera,
      fade: FADE,
      powered,
      kinds: MEDIC_KINDS,
      patient,
      owner,
      interceptions,
    });

  return {
    scene,
    draw(current, frames = 1, powered = true) {
      for (let frame = 0; frame < frames; frame++) {
        sync(current, { powered });
      }
    },
    drawWith: sync,
    lights() {
      const found: Record<number, string> = {};
      // Each drone's group in the scene, in the order they were made: their ids, here. Its
      // repair beam is beside it, and no drone's.
      const roots = scene.children.filter(isDrone);
      for (const [id, root] of roots.entries()) {
        const eye = root.children[1] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
        found[id] = `#${eye.material.color.getHexString()}`;
      }

      return found;
    },
    jets() {
      const found: THREE.Mesh[] = [];
      scene.traverse((object) => {
        if (object.name === 'drone-jet') {
          found.push(object as THREE.Mesh);
        }
      });

      return found;
    },
    bodies() {
      const found: string[] = [];
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial) {
          found.push(`#${object.material.color.getHexString()}`);
        }
      });

      return found;
    },
    beams() {
      return scene.children
        .filter((child) => child.name === BEAM)
        .map((beam) => ({
          visible: beam.visible,
          glow: beam.children[0] as DrawnBeam['glow'],
        }));
    },
    zaps() {
      const group = scene.children.find((child) => child.name === ZAPS);

      return (group?.children ?? []).map((zap) => ({
        visible: zap.visible,
        bar: zap.children[0] as DrawnZap['bar'],
        spark: zap.children[1] as DrawnZap['spark'],
      }));
    },
    dispose: () => view.dispose(),
  };
}

describe('createDroneView', () => {
  const drones = createDrones({ x: 0, y: 0, z: 0 }, 0, TEST_SQUAD);
  const lifting = drones.map((drone) => ({ ...drone, lifting: drone.id < 2 }));

  it('burns a jet under a drone that is lifting its owner, and under no other', () => {
    const { draw, jets, dispose } = stage();

    draw(drones, 5);
    expect(jets()).toHaveLength(drones.length);
    expect(jets().every((jet) => !jet.visible)).toBe(true);

    // On within a few frames: the lift is over in a third of a second.
    draw(lifting, 4);
    expect(jets().map((jet) => jet.visible)).toEqual([true, true, false, false]);
    for (const [index, jet] of jets().slice(0, 2).entries()) {
      const box = new THREE.Box3().setFromObject(jet);

      expect(jet.scale.y).toBeGreaterThan(0.7);
      // Under the drone's middle, all of it, and reaching well below the drone.
      expect(box.max.y).toBeLessThan(lifting[index].position.y);
      expect(box.min.y).toBeLessThan(lifting[index].position.y - DRONE.radius - 0.3);
    }
    dispose();
  });

  it('lets the jet die away once the drone lets go', () => {
    const { draw, jets, dispose } = stage();

    draw(lifting, 10);
    draw(drones, 3);
    const dying = jets()[0].scale.x;
    expect(dying).toBeLessThan(0.9);

    draw(drones, 60);
    expect(jets().every((jet) => !jet.visible)).toBe(true);
    dispose();
  });

  it('burns nothing without power: an owner who is down is not lifted', () => {
    const { draw, jets, dispose } = stage();

    draw(lifting, 10, false);
    expect(jets().every((jet) => !jet.visible)).toBe(true);
    dispose();
  });

  it('draws each drone in its own type’s colours, and again when its type changes', () => {
    const red: DroneDefinition = {
      ...TEST_DRONE,
      id: 'red',
      look: { ...TEST_DRONE.look, body: '#aa2020' },
    };
    const { draw, bodies, dispose } = stage([TEST_DRONE, red]);
    const two = drones.slice(0, 2);

    draw(two);
    expect(bodies()).toEqual([TEST_DRONE.look.body, TEST_DRONE.look.body]);

    draw([two[0], { ...two[1], type: red.id }]);
    expect([...bodies()].sort()).toEqual([red.look.body, TEST_DRONE.look.body].sort());
    dispose();
  });

  it('lights a drone repairing her in its type’s repairing colour, as the rules would have it', () => {
    const { drawWith, lights, dispose } = stage([TEST_DRONE, TEST_MEDIC]);
    const [sentinel, medic] = createDrones({ x: 0, y: 0, z: 0 }, 0, {
      types: [TEST_DRONE.id, TEST_MEDIC.id],
      kinds: MEDIC_KINDS,
    });
    const hurt: Patient = { ...UNHURT, health: 40 };

    // Hurt and near it: the Medic repairs her; the Sentinel cannot, and stays as it was.
    drawWith([sentinel, medic], { patient: hurt });
    expect(lights()).toEqual({ 0: TEST_DRONE.look.idle, 1: TEST_MEDIC.look.repairing });
    // Unhurt, far off, or down: nothing to repair.
    drawWith([sentinel, medic], { patient: UNHURT });
    expect(lights()[1]).toBe(TEST_MEDIC.look.idle);
    drawWith([sentinel, medic], { patient: { ...hurt, position: { x: 30, y: 0, z: 0 } } });
    expect(lights()[1]).toBe(TEST_MEDIC.look.idle);
    drawWith([sentinel, medic], { powered: false, patient: { ...hurt, alive: false } });
    expect(lights()[1]).toBe(TEST_MEDIC.look.off);
    dispose();
  });

  it('flares a drone’s eye for a shot: none if it never fired, full as it fires, gone after FLASH', () => {
    const { draw, lights, dispose } = stage();
    const [drone] = drones;
    const eyeAt = (sinceShot: number | null) => {
      draw([{ ...drone, sinceShot }]);

      return lights()[0];
    };

    expect(drone.sinceShot).toBeNull();
    expect(eyeAt(null)).toBe(TEST_DRONE.look.idle);
    expect(eyeAt(0)).toBe(TEST_DRONE.look.firing);
    expect(eyeAt(FLASH / 2)).not.toBe(TEST_DRONE.look.idle);
    expect(eyeAt(FLASH / 2)).not.toBe(TEST_DRONE.look.firing);
    expect(eyeAt(FLASH)).toBe(TEST_DRONE.look.idle);
    expect(eyeAt(5)).toBe(TEST_DRONE.look.idle);
    dispose();
  });

  it('draws a powered drone’s lights past the screen’s white where a bloom spreads them, and only there', () => {
    /** Each drone's eye colour as light, by its place. */
    const eyes = ({ scene }: Stage) =>
      scene.children
        .filter(isDrone)
        .map(
          (root) =>
            (root.children[1] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material
              .color,
        );
    const plain = stage();
    const glowing = stage([TEST_DRONE], true);
    const [drone] = drones;

    plain.draw([drone]);
    glowing.draw([drone]);

    const [was] = eyes(plain);
    const [now] = eyes(glowing);
    expect(Math.max(was.r, was.g, was.b)).toBeLessThanOrEqual(1);
    expect(now.r).toBeCloseTo(was.r * GLOW.eye);
    expect(now.g).toBeCloseTo(was.g * GLOW.eye);
    expect(now.b).toBeCloseTo(was.b * GLOW.eye);

    // Without power its lights are off: nothing of them to spread.
    plain.draw([drone], 1, false);
    glowing.draw([drone], 1, false);
    expect(eyes(glowing)[0]).toEqual(eyes(plain)[0]);
    plain.dispose();
    glowing.dispose();
  });

  it('takes its meshes out of the scene when disposed', () => {
    const { scene, draw, dispose } = stage();

    draw(lifting, 2);
    // A group for each drone, and its repair beam beside it.
    expect(scene.children.filter(isDrone)).toHaveLength(drones.length);
    expect(scene.children.filter((child) => child.name === BEAM)).toHaveLength(drones.length);
    dispose();
    expect(scene.children).toHaveLength(0);
  });
});

describe('the repair beam', () => {
  const [sentinel, medic] = createDrones({ x: 0, y: 0, z: 0 }, 0, {
    types: [TEST_DRONE.id, TEST_MEDIC.id],
    kinds: MEDIC_KINDS,
  });
  const hurt: Patient = { ...UNHURT, health: 40 };
  /** Her chest, as the beam aims at it, standing on `feet`. */
  const chestOf = (feet: THREE.Vector3) => feet.clone().setY(feet.y + HEIGHT * 0.62);
  const placeOf = ({ position: { x, y, z } }: Drone) => new THREE.Vector3(x, y, z);

  it('runs from a drone repairing her to her chest, in its type’s repairing colour', () => {
    const { drawWith, beams, dispose } = stage([TEST_DRONE, TEST_MEDIC]);

    drawWith([sentinel, medic], { patient: hurt });

    const [sentinels, medics] = beams();
    expect(sentinels.visible).toBe(false);
    expect(medics.visible).toBe(true);
    const from = placeOf(medic);
    const to = chestOf(new THREE.Vector3());
    expect(medics.glow.position.distanceTo(from.clone().lerp(to, 0.5))).toBeLessThan(1e-9);
    expect(medics.glow.scale.y).toBeCloseTo(from.distanceTo(to), 9);
    expect(`#${medics.glow.material.color.getHexString()}`).toBe(TEST_MEDIC.look.repairing);
    dispose();
  });

  it('shows nothing while she is whole, out of its reach, or down', () => {
    const { drawWith, beams, dispose } = stage([TEST_DRONE, TEST_MEDIC]);
    const far = { ...hurt, position: { x: 30, y: 0, z: 0 } };

    for (const drawn of [
      { patient: UNHURT },
      { patient: far },
      { powered: false, patient: { ...hurt, alive: false } },
    ]) {
      drawWith([sentinel, medic], drawn);
      expect(beams().map(({ visible }) => visible)).toEqual([false, false]);
    }
    dispose();
  });

  it('dies away once the repair ends, rather than going out at once', () => {
    const { drawWith, beams, dispose } = stage([TEST_DRONE, TEST_MEDIC]);

    for (let frame = 0; frame < 30; frame++) {
      drawWith([sentinel, medic], { patient: hurt });
    }
    const on = beams()[1].glow.material.opacity;
    drawWith([sentinel, medic], { patient: UNHURT });

    expect(beams()[1].visible).toBe(true);
    expect(beams()[1].glow.material.opacity).toBeLessThan(on);
    // Gone within two seconds.
    for (let frame = 0; frame < 120; frame++) {
      drawWith([sentinel, medic], { patient: UNHURT });
    }
    expect(beams()[1].visible).toBe(false);
    dispose();
  });

  it('ends on her as she is drawn, not where the last step left her', () => {
    const { drawWith, beams, dispose } = stage([TEST_DRONE, TEST_MEDIC]);
    const feet = new THREE.Vector3(0.3, 0.1, -0.2);

    drawWith([sentinel, medic], { patient: hurt, owner: { feet, height: HEIGHT } });

    const { glow } = beams()[1];
    expect(glow.position.distanceTo(placeOf(medic).lerp(chestOf(feet), 0.5))).toBeLessThan(1e-9);
    dispose();
  });
});

describe('what a drone stopped', () => {
  const [sentinel, interceptor] = createDrones({ x: 0, y: 0, z: 0 }, 0, {
    types: [TEST_DRONE.id, TEST_INTERCEPTOR.id],
    kinds: MEDIC_KINDS,
  });
  const squad = [sentinel, interceptor];
  const AT = { x: 2, y: 1.2, z: -3 };
  const placeOf = ({ x, y, z }: Drone['position']) => new THREE.Vector3(x, y, z);
  /** A stop the test Interceptor made `age` seconds ago, of something at `AT`. */
  const stop = (age = 0, id = 1): ShownInterception => ({
    id,
    drone: interceptor.id,
    kind: 'bullets',
    from: interceptor.position,
    at: AT,
    age,
  });
  const hex = (color: THREE.Color) => `#${color.getHexString()}`;

  it('is a zap from the drone to where that was, with a spark there, in its firing colour', () => {
    const { drawWith, zaps, dispose } = stage([TEST_DRONE, TEST_INTERCEPTOR]);

    drawWith(squad, {});
    expect(zaps()).toHaveLength(0);

    drawWith(squad, { interceptions: [stop()] });
    const [zap] = zaps();
    const from = placeOf(interceptor.position);
    const to = placeOf(AT);
    expect(zaps()).toHaveLength(1);
    expect(zap.visible).toBe(true);
    expect(zap.bar.position.distanceTo(from.clone().lerp(to, 0.5))).toBeLessThan(1e-9);
    expect(zap.bar.scale.y).toBeCloseTo(from.distanceTo(to), 9);
    expect(zap.spark.position.distanceTo(to)).toBeLessThan(1e-9);
    expect(hex(zap.bar.material.color)).toBe(TEST_INTERCEPTOR.look.firing);
    dispose();
  });

  it('thins and fades as the stop ages while its spark swells, and goes with it', () => {
    const { drawWith, zaps, dispose } = stage([TEST_DRONE, TEST_INTERCEPTOR]);

    drawWith(squad, { interceptions: [stop()] });
    const fresh = zaps()[0];
    const made = {
      opacity: fresh.bar.material.opacity,
      thick: fresh.bar.scale.x,
      spark: fresh.spark.scale.x,
    };

    drawWith(squad, { interceptions: [stop(INTERCEPT.shown / 2)] });
    const [older] = zaps();
    expect(older.bar.material.opacity).toBeLessThan(made.opacity);
    expect(older.bar.material.opacity).toBeGreaterThan(0);
    expect(older.bar.scale.x).toBeLessThan(made.thick);
    expect(older.spark.scale.x).toBeGreaterThan(made.spark);
    // On its way from the firing colour to the locked one.
    expect(hex(older.bar.material.color)).not.toBe(TEST_INTERCEPTOR.look.firing);

    drawWith(squad, {});
    expect(zaps().map(({ visible }) => visible)).toEqual([false]);
    dispose();
  });

  it('uses the same zap for the next stop, and makes another only for two at once', () => {
    const { drawWith, zaps, dispose } = stage([TEST_DRONE, TEST_INTERCEPTOR]);

    drawWith(squad, { interceptions: [stop(0, 1)] });
    drawWith(squad, {});
    drawWith(squad, { interceptions: [stop(0, 2)] });
    expect(zaps().map(({ visible }) => visible)).toEqual([true]);

    drawWith(squad, { interceptions: [stop(0.1, 2), stop(0, 3)] });
    expect(zaps().map(({ visible }) => visible)).toEqual([true, true]);
    drawWith(squad, { interceptions: [stop(0, 3)] });
    expect(zaps().map(({ visible }) => visible)).toEqual([true, false]);
    dispose();
  });

  it('starts where the drone was then, once that drone has left the squad', () => {
    const { drawWith, zaps, dispose } = stage([TEST_DRONE, TEST_INTERCEPTOR]);
    const from = { x: -4, y: 2, z: 1 };

    drawWith([sentinel], { interceptions: [{ ...stop(), from }] });

    const [zap] = zaps();
    expect(zap.bar.position.distanceTo(placeOf(from).lerp(placeOf(AT), 0.5))).toBeLessThan(1e-9);
    dispose();
  });

  it('flares the lights of the drone that made it, and of no other, for as long as a shot', () => {
    const { drawWith, lights, dispose } = stage([TEST_DRONE, TEST_INTERCEPTOR]);
    const lit = (age: number) => {
      drawWith(squad, { interceptions: [stop(age)] });

      return lights();
    };

    expect(lit(0)).toEqual({ 0: TEST_DRONE.look.idle, 1: TEST_INTERCEPTOR.look.firing });
    expect(lit(FLASH / 2)[1]).not.toBe(TEST_INTERCEPTOR.look.firing);
    expect(lit(FLASH / 2)[1]).not.toBe(TEST_INTERCEPTOR.look.idle);
    expect(lit(FLASH)[1]).toBe(TEST_INTERCEPTOR.look.idle);
    // Of two stops of its own, the newer one counts.
    drawWith(squad, { interceptions: [stop(FLASH, 1), stop(0, 2)] });
    expect(lights()[1]).toBe(TEST_INTERCEPTOR.look.firing);
    dispose();
  });

  it('takes its zaps out of the scene when disposed', () => {
    const { scene, drawWith, dispose } = stage([TEST_DRONE, TEST_INTERCEPTOR]);

    drawWith(squad, { interceptions: [stop(0, 1), stop(0, 2)] });
    dispose();
    expect(scene.children).toHaveLength(0);
  });
});

describe('a drone out of ammo', () => {
  const [sentinel, interceptor] = createDrones({ x: 0, y: 0, z: 0 }, 0, {
    types: [TEST_DRONE.id, TEST_INTERCEPTOR.id],
    kinds: MEDIC_KINDS,
  });
  const { bulletAmmo, projectileAmmo } = TEST_INTERCEPTOR.tuning;
  /** The test Interceptor having spent `bullets` and `projectiles` of its ammo. */
  const spent = (bullets: number, projectiles: number): Drone => ({
    ...interceptor,
    ammo: {
      bullets: { spent: bullets, recharged: 0 },
      projectiles: { spent: projectiles, recharged: 0 },
    },
  });

  it('goes dark with every interceptor empty, and lights again as one comes back', () => {
    const { draw, lights, dispose } = stage([TEST_DRONE, TEST_INTERCEPTOR]);

    draw([sentinel, spent(bulletAmmo, projectileAmmo)]);
    expect(lights()).toEqual({ 0: TEST_DRONE.look.idle, 1: TEST_INTERCEPTOR.look.off });

    // One kind empty and the other not: it still stops something.
    draw([sentinel, spent(bulletAmmo, 0)]);
    expect(lights()[1]).toBe(TEST_INTERCEPTOR.look.idle);
    draw([sentinel, spent(bulletAmmo - 1, projectileAmmo)]);
    expect(lights()[1]).toBe(TEST_INTERCEPTOR.look.idle);
    dispose();
  });

  it('never darkens a drone with no interceptor, whatever its ammo says', () => {
    const { draw, lights, dispose } = stage([TEST_DRONE, TEST_INTERCEPTOR]);

    draw([{ ...sentinel, ammo: spent(99, 99).ammo }, interceptor]);
    expect(lights()).toEqual({ 0: TEST_DRONE.look.idle, 1: TEST_INTERCEPTOR.look.idle });
    dispose();
  });
});
