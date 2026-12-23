import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDroneView } from '@/modules/game/engine/drones';
import type { DroneDefinition } from '@/modules/game/lib/content';
import { createDrones, DRONE, type Drone } from '@/modules/game/lib/drones';
import { TEST_DRONE, TEST_SQUAD } from '@/modules/game/lib/fixtures';

const FRAME = 1 / 60;
/** Far enough off that no drone fades, and one that would not fade one anyway. */
const FADE = { droneFadeStart: 3, droneFadeEnd: 1.6 };

interface Stage {
  scene: THREE.Scene;
  /** Draw `frames` frames of the drones as they are in `current`. */
  draw(current: readonly Drone[], frames?: number, powered?: boolean): void;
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

  return {
    scene,
    draw(current, frames = 1, powered = true) {
      for (let frame = 0; frame < frames; frame++) {
        view.sync({
          previous: current,
          current,
          alpha: 1,
          frameTime: FRAME,
          camera,
          fade: FADE,
          powered,
        });
      }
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

  it('takes its meshes out of the scene when disposed', () => {
    const { scene, draw, dispose } = stage();

    draw(lifting, 2);
    expect(scene.children.length).toBe(drones.length);
    dispose();
    expect(scene.children).toHaveLength(0);
  });
});
