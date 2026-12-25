import { describe, expect, it } from 'vitest';
import { TEST_CAMERA, TEST_SCOPE } from '@/modules/game/lib/fixtures';
import { spreadPixels } from '@/modules/game/lib/handling';
import type { Vec3 } from '@/modules/game/lib/level';
import { look, type Orbit, orbitOffset } from '@/modules/game/lib/orbit';
import {
  lensAt,
  lensFieldOfView,
  moveProgress,
  NO_TURN,
  raisedAt,
  SCOPE,
  scopedAimSpeed,
  scopeShare,
  sightPivot,
  sightPlace,
  turnToward,
  zoomAt,
  zoomedFieldOfView,
} from '@/modules/game/lib/scope';
import { cross, length, sub } from '@/modules/game/lib/vec3';

const FRAME = 1 / 60;

describe('scopeShare', () => {
  it('comes up all the way in its time while she looks through it, and no further', () => {
    let share = 0;
    const frames = Math.round(TEST_SCOPE.time / FRAME);

    for (let n = 0; n < frames - 1; n++) {
      share = scopeShare(share, { wanted: true, real: FRAME, time: TEST_SCOPE.time });
    }
    expect(share).toBeLessThan(1);
    share = scopeShare(share, { wanted: true, real: FRAME, time: TEST_SCOPE.time });
    expect(share).toBeCloseTo(1);
    expect(scopeShare(1, { wanted: true, real: FRAME, time: TEST_SCOPE.time })).toBe(1);
  });

  it('goes back down as fast once let go of, and no further than none', () => {
    const half = scopeShare(1, { wanted: false, real: TEST_SCOPE.time / 2, time: TEST_SCOPE.time });

    expect(half).toBeCloseTo(0.5);
    expect(scopeShare(half, { wanted: false, real: 1, time: TEST_SCOPE.time })).toBe(0);
  });

  it('turns back from wherever it is: let go of halfway up, it comes down from there', () => {
    const up = scopeShare(0, { wanted: true, real: 0.4 * TEST_SCOPE.time, time: TEST_SCOPE.time });

    expect(up).toBeCloseTo(0.4);
    expect(
      scopeShare(up, { wanted: false, real: 0.1 * TEST_SCOPE.time, time: TEST_SCOPE.time }),
    ).toBeCloseTo(0.3);
  });

  it('is there at once with no time', () => {
    expect(scopeShare(0, { wanted: true, real: FRAME, time: 0 })).toBe(1);
    expect(scopeShare(1, { wanted: false, real: FRAME, time: 0 })).toBe(0);
  });

  it('stays where it is in a frame of no time (a hidden tab coming back)', () => {
    expect(scopeShare(0.3, { wanted: true, real: 0, time: TEST_SCOPE.time })).toBe(0.3);
  });
});

describe('raisedAt and lensAt', () => {
  it('raises the weapon over the whole way, easing in and out', () => {
    expect(raisedAt(0)).toBe(0);
    expect(raisedAt(0.5)).toBeCloseTo(0.5);
    expect(raisedAt(1)).toBe(1);
    expect(raisedAt(0.1)).toBeLessThan(0.1);
  });

  it('shows the lens only once the weapon is up to her eye', () => {
    expect(lensAt(SCOPE.lensFrom)).toBe(0);
    expect(lensAt(SCOPE.lensFrom / 2)).toBe(0);
    expect(lensAt((SCOPE.lensFrom + 1) / 2)).toBeCloseTo(0.5);
    expect(lensAt(1)).toBe(1);
  });
});

describe('zoomAt', () => {
  it('zooms from none to all of the scope as the lens shows', () => {
    expect(zoomAt(TEST_SCOPE.zoom, 0)).toBe(1);
    expect(zoomAt(TEST_SCOPE.zoom, SCOPE.lensFrom)).toBe(1);
    expect(zoomAt(TEST_SCOPE.zoom, 1)).toBe(TEST_SCOPE.zoom);
    expect(zoomAt(TEST_SCOPE.zoom, (SCOPE.lensFrom + 1) / 2)).toBeCloseTo(
      (1 + TEST_SCOPE.zoom) / 2,
    );
  });
});

describe('zoomedFieldOfView', () => {
  it('is the view itself at 1, and shows what is round the aim `zoom` times as large', () => {
    expect(zoomedFieldOfView(60, 1)).toBeCloseTo(60);

    const zoomed = zoomedFieldOfView(60, TEST_SCOPE.zoom);
    const before = spreadPixels({ cone: 2, fieldOfView: 60, height: 800 });
    const after = spreadPixels({ cone: 2, fieldOfView: zoomed, height: 800 });

    expect(after / before).toBeCloseTo(TEST_SCOPE.zoom);
  });
});

describe('lensFieldOfView', () => {
  it('cuts the zoomed view to the lens: its edge is where the zoomed view has the angle there', () => {
    const height = 800;
    const zoomed = zoomedFieldOfView(60, TEST_SCOPE.zoom);
    const lens = lensFieldOfView(zoomed);
    // The angle at the lens's edge, seen through the lens camera (its edge at half its field)…
    const atEdge = lens / 2;
    // …is the angle that lands that many pixels out in the zoomed view.
    const pixels = SCOPE.lens * height;

    expect(spreadPixels({ cone: atEdge, fieldOfView: zoomed, height })).toBeCloseTo(pixels);
  });

  it('is narrower than the zoomed view, the lens being less than the view', () => {
    expect(lensFieldOfView(30)).toBeLessThan(30);
    expect(lensFieldOfView(30, 0.5)).toBeCloseTo(30);
  });
});

describe('scopedAimSpeed', () => {
  it('turns at the speed it would without a scope until the lens zooms, then that much slower', () => {
    expect(scopedAimSpeed(TEST_SCOPE.zoom, 0)).toBe(1);
    expect(scopedAimSpeed(TEST_SCOPE.zoom, SCOPE.lensFrom)).toBe(1);
    expect(scopedAimSpeed(TEST_SCOPE.zoom, 1)).toBeCloseTo(1 / TEST_SCOPE.zoom);
  });
});

describe('sightPlace', () => {
  const side = 0.2;

  it('is the camera over her shoulder at none, keeping all its distance', () => {
    expect(sightPlace(0, { lens: TEST_CAMERA, side })).toEqual({
      shoulder: TEST_CAMERA.shoulder,
      lookHeight: TEST_CAMERA.lookHeight,
      trail: TEST_CAMERA.trail,
      trailUp: TEST_CAMERA.trailUp,
      keep: 1,
    });
  });

  it('is her eye over the weapon at all of it: no distance, no trail, under the top of her head', () => {
    expect(sightPlace(1, { lens: TEST_CAMERA, side })).toEqual({
      shoulder: side,
      lookHeight: TEST_CAMERA.lookHeight - SCOPE.eyeBelow,
      trail: 0,
      trailUp: 0,
      keep: 0,
    });
  });

  it('comes in between, as the weapon comes up', () => {
    const half = sightPlace(0.5, { lens: TEST_CAMERA, side });

    expect(half.keep).toBeCloseTo(0.5);
    expect(half.shoulder).toBeCloseTo((TEST_CAMERA.shoulder + side) / 2);
    expect(half.trail).toBeCloseTo(TEST_CAMERA.trail / 2);
  });
});

describe('sightPivot', () => {
  const feet: Vec3 = { x: 2, y: 0, z: -3 };
  const side = 0.2;

  it('is over her right shoulder at none, the top of her head high, to the camera’s right', () => {
    // At yaw 0 the camera is on her +z side looking down -z: its right is +x.
    expect(sightPivot({ feet, yaw: 0, lens: TEST_CAMERA, side, share: 0 })).toEqual({
      x: feet.x + TEST_CAMERA.shoulder,
      y: TEST_CAMERA.lookHeight,
      z: feet.z,
    });
  });

  it('is her eye at all of it: over the weapon in her hand, under the top of her head', () => {
    const eye = sightPivot({ feet, yaw: Math.PI / 2, lens: TEST_CAMERA, side, share: 1 });

    // At yaw π/2 the camera is on her +x side looking down -x: its right is -z.
    expect(eye.x).toBeCloseTo(feet.x);
    expect(eye.y).toBeCloseTo(TEST_CAMERA.lookHeight - SCOPE.eyeBelow);
    expect(eye.z).toBeCloseTo(feet.z - side);
  });
});

describe('turnToward', () => {
  /** Whether the aim of a camera turned as `orbit`, through `pivot`, passes through `point`. */
  function aimsThrough(orbit: Orbit, pivot: Vec3, point: Vec3): boolean {
    const behind = orbitOffset({ ...orbit, distance: 1 });
    const toPoint = sub(point, pivot);
    // On the line, and ahead of the camera: away from where it sits.
    const off = length(cross(toPoint, behind));
    const ahead = -(toPoint.x * behind.x + toPoint.y * behind.y + toPoint.z * behind.z);

    return off < 1e-6 * length(toPoint) && ahead > 0;
  }

  const orbit: Orbit = { yaw: 0.4, pitch: 0.3, distance: 3.2 };

  it('turns the camera so its aim from the pivot passes through the point', () => {
    const pivot = { x: 0.1, y: 1.6, z: 0 };
    const point = { x: -6, y: 0.4, z: -18 };
    const turn = turnToward({ point, pivot, orbit });
    const turned = look(orbit, -turn.yaw, turn.pitch);

    expect(aimsThrough(orbit, pivot, point)).toBe(false);
    expect(aimsThrough(turned, pivot, point)).toBe(true);
  });

  it('keeps what the crosshair is on under it from her eye: no turn left once it is there', () => {
    const shoulder = sightPivot({
      feet: { x: 0, y: 0, z: 0 },
      yaw: 0,
      lens: TEST_CAMERA,
      side: 0.2,
      share: 0,
    });
    const eye = sightPivot({
      feet: { x: 0, y: 0, z: 0 },
      yaw: 0,
      lens: TEST_CAMERA,
      side: 0.2,
      share: 1,
    });
    const level: Orbit = { yaw: 0, pitch: 0.1, distance: 3.2 };
    // What the crosshair is on over her shoulder, 12 m along its aim.
    const behind = orbitOffset({ ...level, distance: 1 });
    const point = {
      x: shoulder.x - 12 * behind.x,
      y: shoulder.y - 12 * behind.y,
      z: shoulder.z - 12 * behind.z,
    };
    const turn = turnToward({ point, pivot: eye, orbit: level });
    const turned = { ...level, yaw: level.yaw + turn.yaw, pitch: level.pitch + turn.pitch };

    // Her eye is left of and under her shoulder's pivot: the camera turns right and down a little.
    expect(Math.abs(turn.yaw)).toBeGreaterThan(0);
    expect(aimsThrough(turned, eye, point)).toBe(true);
    expect(turnToward({ point, pivot: eye, orbit: turned }).yaw).toBeCloseTo(0);
    expect(turnToward({ point, pivot: eye, orbit: turned }).pitch).toBeCloseTo(0);
  });

  it('goes the short way round, and is none for a point at the pivot', () => {
    const pivot = { x: 0, y: 1.6, z: 0 };
    const behindHer: Orbit = { yaw: Math.PI - 0.05, pitch: 0, distance: 3 };
    // Straight down -z… seen from a camera on the far side of the turn.
    const turn = turnToward({
      point: { x: 0, y: 1.6, z: -10 },
      pivot,
      orbit: { ...behindHer, yaw: -Math.PI + 0.05 },
    });

    expect(Math.abs(turn.yaw)).toBeLessThan(Math.PI);
    expect(turnToward({ point: pivot, pivot, orbit: behindHer })).toEqual(NO_TURN);
  });
});

describe('moveProgress', () => {
  it('runs from where the move began to where it goes, up or down', () => {
    expect(moveProgress(0.2, 1, 0.2)).toBe(0);
    expect(moveProgress(0.2, 1, 0.6)).toBeCloseTo(0.5);
    expect(moveProgress(0.2, 1, 1)).toBe(1);
    expect(moveProgress(0.8, 0, 0.4)).toBeCloseTo(0.5);
    expect(moveProgress(0.8, 0, 0)).toBe(1);
  });

  it('never runs back nor past its end, and is over for a move with nowhere to go', () => {
    expect(moveProgress(0.5, 1, 0.3)).toBe(0);
    expect(moveProgress(0.5, 1, 1.2)).toBe(1);
    expect(moveProgress(1, 1, 1)).toBe(1);
  });
});
