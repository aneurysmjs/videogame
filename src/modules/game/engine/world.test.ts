import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createWorld } from '@/modules/game/engine/world';
import { TEST_LEVEL } from '@/modules/game/lib/fixtures';
import { SHADOWS_AS_EVER } from '@/modules/game/lib/quality';
import { fitSun } from '@/modules/game/lib/sunFit';

/** Each corner of the level's slab, floor and `height` above it. */
const cornersOf = (halfExtent: number, height: number) =>
  [-halfExtent, halfExtent].flatMap((x) =>
    [-halfExtent, halfExtent].flatMap((z) => [0, height].map((y) => new THREE.Vector3(x, y, z))),
  );

/** `point` as the sun's shadow camera sees it, each side of its box from -1 to 1. */
function seenBy(sun: THREE.DirectionalLight, point: THREE.Vector3): THREE.Vector3 {
  sun.updateMatrixWorld();
  sun.target.updateMatrixWorld();
  // As three.js does when it makes the map, with the first frame.
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.updateMatrices(sun);

  return point.clone().project(sun.shadow.camera);
}

describe('createWorld, the sun’s shadows', () => {
  it('draws them as a game always did unless told: 2048 px over the level’s square, upright', () => {
    const world = createWorld(TEST_LEVEL);
    const { sun } = world.lights;
    const { camera, mapSize, bias } = sun.shadow;

    expect(sun.castShadow).toBe(true);
    expect(mapSize.toArray()).toEqual([2048, 2048]);
    expect([camera.left, camera.right, camera.bottom, camera.top]).toEqual([
      -TEST_LEVEL.halfExtent,
      TEST_LEVEL.halfExtent,
      -TEST_LEVEL.halfExtent,
      TEST_LEVEL.halfExtent,
    ]);
    expect([camera.near, camera.far]).toEqual([1, 80]);
    expect(camera.up.toArray()).toEqual([0, 1, 0]);
    expect(bias).toBe(-0.0005);
    world.dispose();
  });

  it('is the same given the shadows a game always had', () => {
    const asEver = createWorld(TEST_LEVEL, { sun: SHADOWS_AS_EVER });
    const plain = createWorld(TEST_LEVEL);

    const { camera, mapSize, bias } = asEver.lights.sun.shadow;
    const was = plain.lights.sun.shadow;

    expect(mapSize).toEqual(was.mapSize);
    expect(bias).toBe(was.bias);
    expect(camera.up).toEqual(was.camera.up);
    expect([camera.left, camera.right, camera.bottom, camera.top, camera.near, camera.far]).toEqual(
      [
        was.camera.left,
        was.camera.right,
        was.camera.bottom,
        was.camera.top,
        was.camera.near,
        was.camera.far,
      ],
    );
    asEver.dispose();
    plain.dispose();
  });

  it('takes a larger map over the same square', () => {
    const world = createWorld(TEST_LEVEL, { sun: { mapSize: 4096, fitted: false } });
    const { camera, mapSize } = world.lights.sun.shadow;

    expect(mapSize.toArray()).toEqual([4096, 4096]);
    expect(camera.right).toBe(TEST_LEVEL.halfExtent);
    world.dispose();
  });

  it('fitted, holds the whole level in its map: every corner, and what stands tall on it', () => {
    const world = createWorld(TEST_LEVEL, { sun: { mapSize: 4096, fitted: true } });
    const { sun } = world.lights;
    const tallest = Math.max(...TEST_LEVEL.blocks.map((block) => block.max.y));

    for (const corner of cornersOf(TEST_LEVEL.halfExtent, tallest + 6)) {
      const seen = seenBy(sun, corner);

      expect(Math.abs(seen.x), `x of ${corner.toArray()}`).toBeLessThanOrEqual(1);
      expect(Math.abs(seen.y), `y of ${corner.toArray()}`).toBeLessThanOrEqual(1);
      expect(Math.abs(seen.z), `depth of ${corner.toArray()}`).toBeLessThanOrEqual(1);
    }
    world.dispose();
  });

  it('fitted, is the box the rule gives: turned so a side of the floor runs along the map', () => {
    const world = createWorld(TEST_LEVEL, { sun: { mapSize: 4096, fitted: true } });
    const { sun } = world.lights;
    const { camera } = sun.shadow;
    const tallest = Math.max(...TEST_LEVEL.blocks.map((block) => block.max.y));
    const box = fitSun({
      sun: sun.position,
      halfExtent: TEST_LEVEL.halfExtent,
      height: tallest + 6,
    });

    expect(camera.up.toArray()).toEqual([box.up.x, box.up.y, box.up.z]);
    expect([camera.left, camera.right, camera.bottom, camera.top, camera.near, camera.far]).toEqual(
      [box.left, box.right, box.bottom, box.top, box.near, box.far],
    );
    // As deep into the map before a surface is lit as it always was, in metres.
    expect(sun.shadow.bias * (box.far - box.near)).toBeCloseTo(-0.0005 * 79, 9);
    world.dispose();
  });

  it('upright, leaves a corner of the floor out of the map; fitted, holds it', () => {
    const corner = new THREE.Vector3(TEST_LEVEL.halfExtent, 0, -TEST_LEVEL.halfExtent);
    const asEver = createWorld(TEST_LEVEL);
    const fitted = createWorld(TEST_LEVEL, { sun: { mapSize: 2048, fitted: true } });

    const outside = seenBy(asEver.lights.sun, corner);
    const inside = seenBy(fitted.lights.sun, corner);

    expect(Math.max(Math.abs(outside.x), Math.abs(outside.y))).toBeGreaterThan(1);
    expect(Math.max(Math.abs(inside.x), Math.abs(inside.y))).toBeLessThanOrEqual(1);
    asEver.dispose();
    fitted.dispose();
  });

  it('lets go of the sun’s shadow map with the world, and may be told to twice', () => {
    const world = createWorld(TEST_LEVEL, { sun: { mapSize: 4096, fitted: true } });
    const { sun } = world.lights;
    const map = new THREE.WebGLRenderTarget(4, 4);
    const released = { map: 0 };
    map.addEventListener('dispose', () => {
      released.map += 1;
    });
    // As the renderer leaves it once it has drawn a frame.
    sun.shadow.map = map;

    world.dispose();
    world.dispose();

    expect(released.map).toBeGreaterThanOrEqual(1);
  });
});
