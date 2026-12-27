import type * as THREE from 'three';

/**
 * What is drawn is the world, or the interface laid over it: an enemy's health bar and the
 * marker over its head, the aim's aids (the salvo's circle and its arc), the studio's physics
 * debug lines. The interface is on a layer of its own (three.js's `Object3D.layers`), so the
 * pipeline (`engine/pipeline.ts`) can leave it out of the world it blooms, shades and grades,
 * and draw it after, onto the canvas, as it is drawn without a pipeline.
 *
 * Without a pipeline nothing changes: the game's cameras see both layers (`seesInterface`), and
 * a frame is one draw of everything, as it always was.
 *
 * three.js's layers are each object's own, not its children's: a group's says nothing of the
 * meshes in it, so `asInterface` is given the meshes.
 */
export const INTERFACE_LAYER = 1;

/** A scene that tells whoever asked of the interface it gains (`expectInterface`). */
interface Expecting {
  userData: { freshInterface?: THREE.Object3D[] };
}

/** Have `camera` see the interface as well as the world: every camera the game is drawn from. */
export function seesInterface(camera: THREE.Camera): void {
  camera.layers.enable(INTERFACE_LAYER);
}

/**
 * `objects`, each drawn in `scene` (now or once added to it), are interface, not world. Where a
 * pipeline draws the scene it is told of them, to have made what draws them before they first
 * show (`expectInterface`).
 */
export function asInterface(scene: THREE.Scene, ...objects: THREE.Object3D[]): void {
  for (const object of objects) {
    object.layers.set(INTERFACE_LAYER);
  }
  (scene as Expecting).userData.freshInterface?.push(...objects);
}

/** The interface a scene gained since it was last asked. */
export interface FreshInterface {
  /** What came in since the last call: each is given once. */
  take(): THREE.Object3D[];
}

/**
 * From now on `scene` keeps what it is given as interface (`asInterface`) until it is taken.
 * Asked once a scene, by what draws its interface apart (the pipeline): no one else keeps any.
 */
export function expectInterface(scene: THREE.Scene): FreshInterface {
  const expecting = scene as Expecting;
  expecting.userData.freshInterface = [];

  return {
    take() {
      const fresh = expecting.userData.freshInterface ?? [];
      if (fresh.length === 0) {
        return fresh;
      }
      expecting.userData.freshInterface = [];

      return fresh;
    },
  };
}
