import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createTracerView } from '@/modules/game/engine/tracers';
import { TEST_GUN } from '@/modules/game/lib/fixtures';
import type { Tracer } from '@/modules/game/lib/shooting';
import { TRACER_LOOK } from '@/modules/game/lib/tracerLook';

/** A shot 30 m down -z, from 1.3 m up. */
const SHOT: Tracer = { id: 3, from: { x: 0, y: 1.3, z: 0 }, to: { x: 0, y: 1.3, z: -30 }, age: 0 };

/** The meshes in `scene`. */
const meshesIn = (scene: THREE.Scene) =>
  scene.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);

describe('createTracerView', () => {
  it('draws a streak along the shot’s line, in its weapon’s colour, as far as it has run', () => {
    const scene = new THREE.Scene();
    const view = createTracerView(scene, TEST_GUN.shot);

    view.sync([SHOT], TRACER_LOOK.run / 2);
    const [streak] = meshesIn(scene);

    // Half its run: its head at 15 m, its tail a third of the way behind.
    expect(streak.position.z).toBeCloseTo(-10);
    expect(streak.position.y).toBeCloseTo(1.3);
    expect(streak.scale.z).toBeCloseTo(10);
    expect((streak.material as THREE.MeshBasicMaterial).color.getHexString()).toBe(
      TEST_GUN.shot.color.slice(1),
    );
  });

  it('draws nothing of a tracer gone into what it hit, or no longer kept', () => {
    const scene = new THREE.Scene();
    const view = createTracerView(scene, TEST_GUN.shot);

    view.sync([SHOT], TRACER_LOOK.run / 2);
    view.sync([{ ...SHOT, age: TRACER_LOOK.run * 2 }], 0);
    expect(meshesIn(scene)).toEqual([]);

    view.sync([SHOT], TRACER_LOOK.run / 2);
    view.sync([], 0);
    expect(meshesIn(scene)).toEqual([]);
  });

  it('takes everything it drew out of the scene as it is disposed of', () => {
    const scene = new THREE.Scene();
    const view = createTracerView(scene, TEST_GUN.shot);

    view.sync([SHOT, { ...SHOT, id: 4 }], TRACER_LOOK.run / 2);
    expect(meshesIn(scene)).toHaveLength(2);
    view.dispose();
    expect(meshesIn(scene)).toEqual([]);
  });
});
