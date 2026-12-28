import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createCrowd, type Crowd } from '@/modules/game/engine/crowd';
import { barsOf, createShotView } from '@/modules/game/engine/shots';
import { type DrawnCopy, drawnCopies } from '@/modules/game/engine/testCopies';
import { createTracerView } from '@/modules/game/engine/tracers';
import { TEST_GUN, TEST_LASER } from '@/modules/game/lib/fixtures';
import { EMPTY_SHOTS, type Tracer } from '@/modules/game/lib/shooting';
import { TRACER_LOOK } from '@/modules/game/lib/tracerLook';

/** A shot 30 m down -z, from 1.3 m up. */
const SHOT: Tracer = { id: 3, from: { x: 0, y: 1.3, z: 0 }, to: { x: 0, y: 1.3, z: -30 }, age: 0 };

const camera = new THREE.PerspectiveCamera();

/** The bars a frame draws, once every view has added its own. */
function shown(crowd: Crowd): DrawnCopy[] {
  crowd.show(camera);

  return drawnCopies(barsOf(crowd));
}

describe('createTracerView', () => {
  it('draws a streak along the shot’s line, in its weapon’s colour, as far as it has run', () => {
    const crowd = createCrowd(new THREE.Scene());
    const view = createTracerView(crowd, TEST_GUN.shot);

    view.sync([SHOT], TRACER_LOOK.run / 2);
    const [streak] = shown(crowd);

    // Half its run: its head at 15 m, its tail a third of the way behind.
    expect(streak.position.z).toBeCloseTo(-10);
    expect(streak.position.y).toBeCloseTo(1.3);
    expect(streak.scale.z).toBeCloseTo(10);
    // As thick as its weapon's shot, both ways across.
    expect(streak.scale.x).toBeCloseTo(TEST_GUN.shot.width);
    expect(streak.scale.y).toBeCloseTo(TEST_GUN.shot.width);
    expect(streak.hex).toBe(TEST_GUN.shot.color);
  });

  it('draws nothing of a tracer gone into what it hit, or no longer kept', () => {
    const crowd = createCrowd(new THREE.Scene());
    const view = createTracerView(crowd, TEST_GUN.shot);

    view.sync([SHOT], TRACER_LOOK.run / 2);
    expect(shown(crowd)).toHaveLength(1);
    view.sync([{ ...SHOT, age: TRACER_LOOK.run * 2 }], 0);
    expect(shown(crowd)).toEqual([]);

    view.sync([SHOT], TRACER_LOOK.run / 2);
    expect(shown(crowd)).toHaveLength(1);
    view.sync([], 0);
    expect(shown(crowd)).toEqual([]);
  });

  it('draws every streak of every weapon, and the shots in flight, in the game’s one mesh', () => {
    const scene = new THREE.Scene();
    const crowd = createCrowd(scene);
    const hers = createTracerView(crowd, TEST_GUN.shot);
    const his = createTracerView(crowd, TEST_LASER.shot);
    const flying = createShotView(crowd, TEST_GUN.shot);

    hers.sync([SHOT, { ...SHOT, id: 4 }], TRACER_LOOK.run / 2);
    his.sync([{ ...SHOT, id: 5 }], TRACER_LOOK.run / 2);
    flying.sync(
      {
        ...EMPTY_SHOTS,
        projectiles: [
          { id: 1, position: { x: 2, y: 1, z: 0 }, velocity: { x: 0, y: 0, z: -40 }, age: 0 },
        ],
      },
      0,
    );
    const bars = shown(crowd);

    expect(bars.map(({ hex }) => hex)).toEqual([
      TEST_GUN.shot.color,
      TEST_GUN.shot.color,
      TEST_LASER.shot.color,
      TEST_GUN.shot.color,
    ]);
    expect(barsOf(crowd).mesh.count).toBe(4);
  });

  it('leaves nothing of its own behind: the bars are the game’s, and go with it', () => {
    const scene = new THREE.Scene();
    const crowd = createCrowd(scene);
    const view = createTracerView(crowd, TEST_GUN.shot);

    view.sync([SHOT, { ...SHOT, id: 4 }], TRACER_LOOK.run / 2);
    expect(shown(crowd)).toHaveLength(2);
    view.dispose();
    view.dispose();
    // Nothing is added again: the next frame draws none.
    expect(shown(crowd)).toEqual([]);

    crowd.dispose();
    expect(scene.children).toEqual([]);
  });
});
