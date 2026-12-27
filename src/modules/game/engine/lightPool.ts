import * as THREE from 'three';
import type { Vec3 } from '@/modules/game/lib/level';
import { type LightBudget, type LightSource, pickLights } from '@/modules/game/lib/lightPool';

/** A source of light as a view offers it: where it is and how strong, and its colour. */
export interface LightOffer extends LightSource {
  /** Read as the lights are lit, in the frame it was offered in: never kept. */
  color: THREE.Color;
}

/**
 * The lights a game throws on what is round them: a laser's beam where it lands, a rocket's
 * flame, a blast. All of them are made with the game and stand dark until used: adding or
 * removing a light makes every lit material's program again, in the middle of a fight. How many
 * there are is the tier's (`Quality.lights`), and every one is worked out for every pixel of
 * every lit surface, dark or lit: three.js's programs have no way round a light of no strength.
 *
 * The views offer what would throw light as they draw a frame (`offer`); once all have, `light`
 * asks the rule which are lit (`pickLights`, `lib/lightPool.ts`) and lights them.
 */
export interface LightPool {
  /** Something that would throw a light this frame. */
  offer(source: LightOffer): void;
  /**
   * Once a frame, after every view has drawn: the sources the rule picks are lit, seen from
   * `eye`, the rest of the pool stands dark, and the next frame's offers begin again.
   */
  light(eye: Vec3): void;
  /** Every light of the pool, lit or dark. */
  lights(): readonly THREE.PointLight[];
  dispose(): void;
}

/** A pool of `budget.size` lights in `scene`, all dark. */
export function createLightPool(scene: THREE.Scene, budget: LightBudget): LightPool {
  const pool = Array.from({ length: Math.max(0, budget.size) }, () => {
    const light = new THREE.PointLight('#ffffff', 0, 0, 2);
    scene.add(light);

    return light;
  });
  const offered: LightOffer[] = [];

  return {
    offer(source) {
      offered.push(source);
    },

    light(eye) {
      const lit = pickLights(offered, { budget, eye });
      pool.forEach((light, n) => {
        const source = n < lit.length ? offered[lit[n]] : undefined;
        if (!source) {
          light.intensity = 0;
          return;
        }

        light.position.set(source.at.x, source.at.y, source.at.z);
        light.color.copy(source.color);
        light.distance = source.reach;
        light.intensity = source.intensity;
      });
      offered.length = 0;
    },

    lights: () => pool,

    dispose() {
      for (const light of pool) {
        scene.remove(light);
        light.dispose();
      }
      pool.length = 0;
      offered.length = 0;
    },
  };
}
