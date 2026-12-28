import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { CopiesParams } from '@/modules/game/engine/copies';
import { createCrowd, CROWD_NAME } from '@/modules/game/engine/crowd';
import { sceneCounts } from '@/modules/game/engine/frameStats';

const camera = new THREE.PerspectiveCamera();
const WHITE = new THREE.Color('#ffffff');
const HERE = new THREE.Matrix4();

/** How some copies of a box are made. */
const boxes = (): CopiesParams => ({
  geometry: new THREE.BoxGeometry(1, 1, 1),
  material: new THREE.MeshBasicMaterial(),
  capacity: 8,
});

describe('createCrowd', () => {
  it('makes the copies of a name once, for the first to ask: every view after draws with them', () => {
    const crowd = createCrowd(new THREE.Scene());
    const make = vi.fn<() => CopiesParams>(boxes);

    const first = crowd.copies('bars', make);
    const second = crowd.copies('bars', make);
    const other = crowd.copies('balls', make);

    expect(second).toBe(first);
    expect(other).not.toBe(first);
    expect(make).toHaveBeenCalledTimes(2);
    expect([...crowd.all().keys()]).toEqual(['bars', 'balls']);
  });

  it('draws what every view added in one mesh, and begins the next frame’s with none', () => {
    const crowd = createCrowd(new THREE.Scene());
    // Two players' views, each with the game's bars.
    const hers = crowd.copies('bars', boxes);
    const his = crowd.copies('bars', boxes);

    hers.add({ place: HERE, color: WHITE });
    his.add({ place: HERE, color: WHITE });
    his.add({ place: HERE, color: WHITE });
    crowd.show(camera);
    expect(hers.mesh.count).toBe(3);

    crowd.show(camera);
    expect(hers.mesh.count).toBe(0);
  });

  it('keeps them under one group: a copy is no particle to what counts a frame’s', () => {
    const scene = new THREE.Scene();
    const crowd = createCrowd(scene);
    const bars = crowd.copies('bars', boxes);

    bars.add({ place: HERE, color: WHITE });
    crowd.show(camera);

    expect(scene.children.map((child) => child.name)).toEqual([CROWD_NAME]);
    expect(scene.children[0].children).toEqual([bars.mesh]);
    expect(sceneCounts(scene).particles).toBe(0);
  });

  it('lets go of every one it made and leaves the scene, and may be told to twice', () => {
    const scene = new THREE.Scene();
    const crowd = createCrowd(scene);
    const gone = vi.fn<() => void>();
    for (const name of ['bars', 'balls']) {
      const { mesh } = crowd.copies(name, boxes);
      mesh.addEventListener('dispose', gone);
      mesh.geometry.addEventListener('dispose', gone);
      (mesh.material as THREE.Material).addEventListener('dispose', gone);
    }

    crowd.dispose();
    crowd.dispose();

    expect(gone).toHaveBeenCalledTimes(6);
    expect(scene.children).toEqual([]);
    expect(crowd.all().size).toBe(0);
  });
});
