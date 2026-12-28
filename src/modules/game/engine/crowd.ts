import * as THREE from 'three';
import { type Copies, type CopiesParams, createCopies } from '@/modules/game/engine/copies';

/**
 * What a game draws in copies (`engine/copies.ts`), shared by every view of it: one for a game,
 * as its lights are one pool (`engine/lightPool.ts`). A game with several players' views in one
 * scene (the benchmark's eight) draws all their drones with the meshes one player's are drawn
 * with, and all their shots with one: the draw calls no longer grow with the players.
 *
 * A view asks for the copies it draws with by name (`copies`), and says how they are made. The
 * first to ask makes them, which is the game's own views as the game is made: so they are there
 * from the first frame, where their programs are made, whoever comes to draw with them later.
 * Each frame the views add what they draw; once all have, the game shows the lot (`show`).
 *
 * They are kept under one group, not straight in the scene: what counts a frame's particles
 * (`sceneCounts`, `engine/frameStats.ts`) looks at the scene's own children, and a drone is no
 * particle.
 */
export interface Crowd {
  /**
   * The copies called `name`: made as `make` says by the first view to ask for them, and the
   * same ones for every view that asks after.
   */
  copies(name: string, make: () => CopiesParams): Copies;
  /**
   * Once a frame, after every view has drawn: what they added is drawn, seen from `camera`, and
   * the next frame's begin.
   */
  show(camera: THREE.Camera): void;
  /** How many copies the last frame shown draws, of every shape together. */
  count(): number;
  /** Every one made, by its name: for tests, and for what reports them. */
  all(): ReadonlyMap<string, Copies>;
  dispose(): void;
}

/** What the group of them all is called, for whoever looks for it in the scene. */
export const CROWD_NAME = 'crowd';

/** A game's copies, in `scene`: none until a view asks for some. */
export function createCrowd(scene: THREE.Scene): Crowd {
  const group = new THREE.Group();
  group.name = CROWD_NAME;
  scene.add(group);
  const made = new Map<string, Copies>();
  let drawn = 0;

  return {
    copies(name, make) {
      let copies = made.get(name);
      if (!copies) {
        copies = createCopies(group, make());
        made.set(name, copies);
      }

      return copies;
    },

    show(camera) {
      drawn = 0;
      for (const copies of made.values()) {
        copies.show(camera);
        drawn += copies.count();
      }
    },

    count: () => drawn,

    all: () => made,

    dispose() {
      for (const copies of made.values()) {
        copies.dispose();
      }
      made.clear();
      scene.remove(group);
    },
  };
}
