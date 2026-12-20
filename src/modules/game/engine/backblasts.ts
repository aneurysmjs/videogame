import * as THREE from 'three';
import { createParticles } from '@/modules/game/engine/particles';
import type { Backblasts } from '@/modules/game/lib/backblast';
import { BACKBLAST_LOOK, backblastLook } from '@/modules/game/lib/backblastLook';
import { groundBelow } from '@/modules/game/lib/explosionLook';
import type { Box } from '@/modules/game/lib/level';

/** How a backblast is drawn, beyond its look (`lib/backblastLook.ts`). */
const BACKBLAST_COLOURS = {
  /** Eight backblasts at once; past it, the oldest's puffs are what is not drawn. */
  backblasts: 8,
  /** The flash, the fire as it leaves the tube, and the smoke and dust it cools to. */
  flash: '#ffe2a8',
  fire: '#ff8a3c',
  dust: '#8a8174',
} as const;

export interface BackblastSyncParams {
  backblasts: Backblasts;
  /** Seconds since the last step: each is drawn that much older. */
  ahead: number;
  /** The camera it is seen from: the puffs are drawn back to front. */
  camera: THREE.Camera;
}

export interface BackblastView {
  /** Draw the backblasts going off. */
  sync(params: BackblastSyncParams): void;
  /** How many puffs are drawn, flashes left out. */
  puffs(): number;
  dispose(): void;
}

export interface BackblastViewParams {
  /** What its puffs lie on, behind a tube over one. */
  blocks?: readonly Box[];
}

/**
 * Draws the backblasts going off (`lib/backblast.ts`) as `backblastLook` says: their flashes in
 * one layer of particles added up, their fire, smoke and dust in one mixed in, drawn back to
 * front. Two draw calls, however many go off, and nothing made per backblast. The state is the
 * only truth: what is drawn is worked out from each one's id and age, every frame.
 */
export function createBackblastView(
  scene: THREE.Scene,
  { blocks = [] }: BackblastViewParams = {},
): BackblastView {
  const { backblasts: most } = BACKBLAST_COLOURS;
  const flashes = createParticles(scene, { capacity: most, blend: 'add', order: 2 });
  const clouds = createParticles(scene, {
    capacity: most * BACKBLAST_LOOK.count,
    blend: 'mix',
    order: 1,
  });
  const flash = new THREE.Color(BACKBLAST_COLOURS.flash);
  const fire = new THREE.Color(BACKBLAST_COLOURS.fire);
  const dust = new THREE.Color(BACKBLAST_COLOURS.dust);
  const colour = new THREE.Color();
  /** How high the ground is under each backblast going off, worked out once. */
  const grounds = new Map<number, number>();

  return {
    sync({ backblasts, ahead, camera }) {
      flashes.clear();
      clouds.clear();
      const live = new Set<number>();

      // The youngest first: past the room, what is not drawn is the oldest's smoke.
      const youngestFirst = [...backblasts.going].sort((a, b) => a.age - b.age);
      for (const backblast of youngestFirst) {
        const { id, from } = backblast;
        live.add(id);
        let ground = grounds.get(id);
        if (ground === undefined) {
          ground = groundBelow(from, blocks);
          grounds.set(id, ground);
        }

        const look = backblastLook({ ...backblast, age: backblast.age + ahead, ground });
        if (look.flash) {
          flashes.add({ ...look.flash, color: flash });
        }
        for (const puff of look.puffs) {
          clouds.add({ ...puff, color: colour.copy(dust).lerp(fire, puff.heat) });
        }
      }

      flashes.show(camera);
      clouds.show(camera);
      for (const id of grounds.keys()) {
        if (!live.has(id)) {
          grounds.delete(id);
        }
      }
    },

    puffs: () => clouds.count(),

    dispose() {
      flashes.dispose();
      clouds.dispose();
      grounds.clear();
    },
  };
}
