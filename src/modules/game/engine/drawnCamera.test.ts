import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDrawnCamera } from '@/modules/game/engine/drawnCamera';
import { TEST_RECOIL } from '@/modules/game/lib/fixtures';
import { viewKickOf } from '@/modules/game/lib/recoil';
import { SHAKE } from '@/modules/game/lib/shake';

const FRAME = 1 / 60;
const degrees = (radians: number) => (radians * 180) / Math.PI;

/** The game's camera: 1.6 m up, looking level down -z. */
function gameCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.1, 200);
  camera.position.set(2, 1.6, 5);
  camera.updateMatrixWorld();

  return camera;
}

/** Degrees `camera` looks above level, and to the right of straight down -z. */
function lookOf(camera: THREE.Camera) {
  const toward = camera.getWorldDirection(new THREE.Vector3());

  return {
    up: degrees(Math.asin(toward.y)),
    right: degrees(Math.atan2(toward.x, -toward.z)),
  };
}

describe('createDrawnCamera', () => {
  it("draws from a copy of the game's camera, as it is while nothing shows", () => {
    const camera = gameCamera();
    camera.rotation.set(0.1, 0.4, 0);
    camera.updateMatrixWorld();
    const drawn = createDrawnCamera();

    const seen = drawn.turn({ camera, real: FRAME, alpha: 1, strength: 1 });

    expect(seen).not.toBe(camera);
    expect(seen.position.toArray()).toEqual(camera.position.toArray());
    expect(seen.quaternion.angleTo(camera.quaternion)).toBeCloseTo(0);
    expect(seen.fov).toBe(55);
    expect(seen.projectionMatrix.elements).toEqual(camera.projectionMatrix.elements);
    expect(seen.matrixWorld.elements).toEqual(camera.matrixWorld.elements);
  });

  it("turns the view up and right by her aim's turn, drawn between the last two steps", () => {
    const camera = gameCamera();
    const drawn = createDrawnCamera();

    drawn.aimed({ up: 2, right: 0 }, { up: 4, right: 0 });
    const between = lookOf(drawn.turn({ camera, real: FRAME, alpha: 0.5, strength: 0 }));
    expect(between.up).toBeCloseTo(3);
    expect(between.right).toBeCloseTo(0);
    const arrived = lookOf(drawn.turn({ camera, real: FRAME, alpha: 1, strength: 0 }));
    expect(arrived.up).toBeCloseTo(4);

    // From no turn at all to 6° to the right.
    drawn.aimed(null, { up: 0, right: 6 });
    const halfway = lookOf(drawn.turn({ camera, real: FRAME, alpha: 0.5, strength: 0 }));
    expect(halfway.right).toBeCloseTo(3);
    expect(halfway.up).toBeCloseTo(0);

    // A weapon that turns her aim none: the view is the camera's again.
    drawn.aimed({ up: 0, right: 6 }, null);
    const back = lookOf(drawn.turn({ camera, real: FRAME, alpha: 1, strength: 0 }));
    expect(back.up).toBeCloseTo(0);
    expect(back.right).toBeCloseTo(0);
  });

  it("tips the view up as her shot's recoil says, on real time, until it has settled", () => {
    const camera = gameCamera();
    const drawn = createDrawnCamera();

    drawn.kick(TEST_RECOIL);
    const kicked = lookOf(drawn.turn({ camera, real: FRAME, alpha: 1, strength: 0 }));
    expect(kicked.up).toBeGreaterThan(0);
    expect(kicked.up).toBeCloseTo(degrees(viewKickOf(TEST_RECOIL, FRAME)));

    const later = lookOf(drawn.turn({ camera, real: FRAME, alpha: 1, strength: 0 }));
    expect(later.up).toBeCloseTo(degrees(viewKickOf(TEST_RECOIL, 2 * FRAME)));

    const settled = drawn.turn({ camera, real: TEST_RECOIL.settle, alpha: 1, strength: 0 });
    expect(lookOf(settled).up).toBeCloseTo(0);

    // The next shot kicks from the start again.
    drawn.kick(TEST_RECOIL);
    const again = lookOf(drawn.turn({ camera, real: FRAME, alpha: 1, strength: 0 }));
    expect(again.up).toBeCloseTo(kicked.up);
  });

  it('shakes the view after a blast nearby, as far as the camera lets it, until it dies away', () => {
    const camera = gameCamera();
    const before = camera.quaternion.clone();
    const drawn = createDrawnCamera();
    const blast = { at: { x: 0, y: 0, z: 0 }, radius: 4, from: { x: 0, y: 0, z: 1 } };

    drawn.jolt(blast);
    // A few frames in, wherever its noise is, it has turned the view.
    const turns = Array.from({ length: 6 }, () =>
      drawn.turn({ camera, real: FRAME, alpha: 1, strength: 2 }).quaternion.angleTo(before),
    );
    expect(Math.max(...turns)).toBeGreaterThan(0.001);
    expect(degrees(Math.max(...turns))).toBeLessThan(2 * 2);

    const still = drawn.turn({ camera, real: SHAKE.settles, alpha: 1, strength: 2 });
    expect(still.quaternion.angleTo(before)).toBeCloseTo(0);

    // A camera that takes no shake is never turned by one.
    drawn.jolt(blast);
    const unshaken = drawn.turn({ camera, real: FRAME, alpha: 1, strength: 0 });
    expect(unshaken.quaternion.angleTo(before)).toBeCloseTo(0);
  });

  it('never turns the camera the game aims through', () => {
    const camera = gameCamera();
    const before = camera.matrixWorld.clone();
    const drawn = createDrawnCamera();

    drawn.jolt({ at: { x: 0, y: 0, z: 0 }, radius: 4, from: { x: 0, y: 0, z: 1 } });
    drawn.kick(TEST_RECOIL);
    drawn.aimed({ up: 3, right: 2 }, { up: 5, right: 4 });
    const seen = drawn.turn({ camera, real: FRAME, alpha: 0.5, strength: 2 });

    expect(seen.quaternion.angleTo(camera.quaternion)).toBeGreaterThan(0.01);
    camera.updateMatrixWorld();
    expect(camera.matrixWorld.elements).toEqual(before.elements);
    expect(camera.rotation.toArray().slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('feels a blast far off not at all', () => {
    const camera = gameCamera();
    const drawn = createDrawnCamera();

    drawn.jolt({
      at: { x: 0, y: 0, z: 0 },
      radius: 2,
      from: { x: 0, y: 0, z: 2 * SHAKE.reach + 1 },
    });
    const seen = drawn.turn({ camera, real: FRAME, alpha: 1, strength: 2 });

    expect(seen.quaternion.angleTo(camera.quaternion)).toBeCloseTo(0);
  });
});
