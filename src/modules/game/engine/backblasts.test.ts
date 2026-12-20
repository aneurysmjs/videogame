import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createBackblastView } from '@/modules/game/engine/backblasts';
import { type Backblast, BACKBLAST, type Backblasts } from '@/modules/game/lib/backblast';
import { BACKBLAST_LOOK } from '@/modules/game/lib/backblastLook';

/** A backblast behind a tube 1.5 m up, going back along +z, 4 m and 60° wide. */
const BEHIND: Backblast = {
  id: 2,
  from: { x: 0, y: 1.5, z: 0 },
  way: { x: 0, y: 0, z: 1 },
  weapon: 'launcher',
  by: 0,
  reach: 4,
  angle: 60,
  age: 0.2,
};

const going = (...backblasts: Backblast[]): Backblasts => ({ going: backblasts, nextId: 9 });

/** How many each layer of particles in the scene draws: its flashes, then its puffs. */
const layersIn = (scene: THREE.Scene) =>
  scene.children.map((object) =>
    object instanceof THREE.Mesh && object.visible
      ? (object.geometry as THREE.InstancedBufferGeometry).instanceCount
      : 0,
  );

describe('createBackblastView', () => {
  const camera = new THREE.PerspectiveCamera();

  it('draws each backblast going off as its puffs, and its flash while it flashes', () => {
    const scene = new THREE.Scene();
    const view = createBackblastView(scene);

    view.sync({ backblasts: going({ ...BEHIND, age: 0 }), ahead: 0.02, camera });
    expect(layersIn(scene)).toEqual([1, BACKBLAST_LOOK.count]);

    view.sync({ backblasts: going(BEHIND, { ...BEHIND, id: 3 }), ahead: 0, camera });
    expect(layersIn(scene)).toEqual([0, 2 * BACKBLAST_LOOK.count]);
    expect(view.puffs()).toBe(2 * BACKBLAST_LOOK.count);
  });

  it('draws nothing once they are let go, or faded by the frame', () => {
    const scene = new THREE.Scene();
    const view = createBackblastView(scene);

    view.sync({ backblasts: going({ ...BEHIND, age: BACKBLAST.shown }), ahead: 0, camera });
    expect(view.puffs()).toBe(0);
    view.sync({ backblasts: going(), ahead: 0, camera });
    expect(layersIn(scene)).toEqual([0, 0]);
  });

  it('takes its two layers out of the scene as it is let go of', () => {
    const scene = new THREE.Scene();
    const view = createBackblastView(scene);
    view.sync({ backblasts: going(BEHIND), ahead: 0, camera });

    view.dispose();

    expect(scene.children).toEqual([]);
  });
});
