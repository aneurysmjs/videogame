import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDroneView } from '@/modules/game/engine/drones';
import type { DroneDefinition } from '@/modules/game/lib/content';
import {
  createDrones,
  DRONE,
  type Drone,
  type DroneKinds,
  type Patient,
} from '@/modules/game/lib/drones';
import { TEST_DRONE, TEST_MEDIC, TEST_SQUAD } from '@/modules/game/lib/fixtures';

const FRAME = 1 / 60;
/** Far enough off that no drone fades, and one that would not fade one anyway. */
const FADE = { droneFadeStart: 3, droneFadeEnd: 1.6 };

/** The test Medic as the rules take it: no weapon, its own numbers. */
const MEDIC_KINDS: DroneKinds = {
  ...TEST_SQUAD.kinds,
  [TEST_MEDIC.id]: {
    id: TEST_MEDIC.id,
    tuning: TEST_MEDIC.tuning,
    movement: TEST_MEDIC.movement,
    targeting: TEST_MEDIC.targeting,
    abilities: TEST_MEDIC.abilities,
    weapon: null,
  },
};

/** Their owner at the middle, unhurt: nobody repairs her. */
const UNHURT: Patient = {
  position: { x: 0, y: 0, z: 0 },
  health: 100,
  maxHealth: 100,
  alive: true,
};

/** What a frame is drawn with besides the drones: power, and their owner as the state has her. */
interface DrawWith {
  powered?: boolean;
  patient?: Patient;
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
  dispose(): void;
}

function stage(definitions: readonly DroneDefinition[] = [TEST_DRONE]): Stage {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, 20);
  const view = createDroneView(scene, { definitions });
  const sync = (current: readonly Drone[], { powered = true, patient = UNHURT }: DrawWith) =>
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
      // Each drone's group in the scene, in the order they were made: their ids, here.
      for (const [id, root] of scene.children.entries()) {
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

  it('takes its meshes out of the scene when disposed', () => {
    const { scene, draw, dispose } = stage();

    draw(lifting, 2);
    expect(scene.children.length).toBe(drones.length);
    dispose();
    expect(scene.children).toHaveLength(0);
  });
});
