import { describe, expect, it } from 'vitest';
import {
  CAMERA_FIELDS,
  cameraProblems,
  type CameraSettings,
  catchUp,
  droneOpacity,
  orbitOf,
  radians,
} from '@/modules/game/lib/camera';
import { CAMERA_COLLISION } from '@/modules/game/lib/cameraCollision';
import { TEST_CAMERA } from '@/modules/game/lib/fixtures';
import { ORBIT_LIMITS } from '@/modules/game/lib/orbit';
import { PLAYER_SIZE } from '@/modules/game/lib/physics';
import type { TuningField } from '@/modules/game/lib/tuning';

/** The camera's row for `key`. */
function rowOf(key: keyof CameraSettings): TuningField {
  const row = CAMERA_FIELDS.find((field) => field.key === key);
  if (!row) {
    throw new Error(`The camera has no row for "${key}"`);
  }
  return row;
}

/** The test camera with some settings changed. */
function camera(changes: Partial<CameraSettings>): CameraSettings {
  return { ...TEST_CAMERA, ...changes };
}

describe('CAMERA_FIELDS', () => {
  it('has a row for every setting, once', () => {
    expect(CAMERA_FIELDS.map(({ key }) => key).sort()).toEqual(Object.keys(TEST_CAMERA).sort());
  });

  it.each(CAMERA_FIELDS.map((row) => [row.key, row] as const))(
    '%s has room on its row for the camera as it is',
    (key, { min, max, step }) => {
      expect(TEST_CAMERA[key]).toBeGreaterThanOrEqual(min);
      expect(TEST_CAMERA[key]).toBeLessThanOrEqual(max);
      expect(step).toBeGreaterThan(0);
    },
  );

  it.each(['tilt', 'tiltAtTop', 'tiltAtBottom'] as const)(
    '%s is always one an orbit allows: never quite level, never straight down',
    (key) => {
      expect(radians(rowOf(key).min)).toBeGreaterThanOrEqual(ORBIT_LIMITS.minPitch);
      expect(radians(rowOf(key).max)).toBeLessThanOrEqual(ORBIT_LIMITS.maxPitch);
    },
  );

  it('never sits near enough to fade her: only a block brings the camera that near', () => {
    expect(rowOf('distance').min).toBeGreaterThanOrEqual(CAMERA_COLLISION.fadeStart);
  });

  it('has no setting for a zoom: the wheel does nothing', () => {
    expect(CAMERA_FIELDS.map(({ key }) => key)).not.toContain('nearest');
    expect(CAMERA_FIELDS.map(({ key }) => key)).not.toContain('furthest');
  });

  it('never looks at a point above her collider, which could be inside a block', () => {
    expect(rowOf('lookHeight').max).toBeLessThanOrEqual(PLAYER_SIZE.height);
  });
});

describe('orbitOf', () => {
  it('is the view as an orbit: its tilt in radians, its distance, facing ahead', () => {
    expect(orbitOf({ tilt: 90, distance: 4 })).toEqual({
      yaw: 0,
      pitch: Math.PI / 2,
      distance: 4,
    });
  });

  it('faces the way it is told', () => {
    expect(orbitOf({ tilt: 0, distance: 4 }, 1.2)).toEqual({ yaw: 1.2, pitch: 0, distance: 4 });
  });
});

describe('catchUp', () => {
  it('closes the whole gap at once with no trail', () => {
    expect(catchUp(0, 1 / 60)).toBe(1);
    expect(catchUp(-1, 1 / 60)).toBe(1);
  });

  it('closes all but 1/e of the gap in the time it trails by', () => {
    expect(catchUp(0.2, 0.2)).toBeCloseTo(1 - 1 / Math.E);
  });

  it('closes less of it the longer it trails', () => {
    expect(catchUp(0.4, 1 / 60)).toBeLessThan(catchUp(0.1, 1 / 60));
  });

  it('gets as far in two half frames as in one whole', () => {
    const half = catchUp(0.2, 1 / 120);

    expect(1 - (1 - half) ** 2).toBeCloseTo(catchUp(0.2, 1 / 60));
  });
});

describe('droneOpacity', () => {
  const fade = { droneFadeStart: 3, droneFadeEnd: 1 };

  it('is solid from where the fade starts, and gone where it ends and closer', () => {
    expect(droneOpacity(3, fade)).toBe(1);
    expect(droneOpacity(9, fade)).toBe(1);
    expect(droneOpacity(1, fade)).toBe(0);
    expect(droneOpacity(0.2, fade)).toBe(0);
  });

  it('fades evenly in between', () => {
    expect(droneOpacity(2, fade)).toBeCloseTo(0.5);
    expect(droneOpacity(2.5, fade)).toBeCloseTo(0.75);
  });

  it('is there or is not with nothing to fade through', () => {
    const none = { droneFadeStart: 2, droneFadeEnd: 2 };
    const backward = { droneFadeStart: 1, droneFadeEnd: 3 };

    expect(droneOpacity(2.01, none)).toBe(1);
    expect(droneOpacity(2, none)).toBe(0);
    expect(droneOpacity(3.5, backward)).toBe(1);
    expect(droneOpacity(2, backward)).toBe(0);
  });
});

describe('cameraProblems', () => {
  it('finds nothing wrong with a camera that holds together', () => {
    expect(cameraProblems(TEST_CAMERA)).toEqual([]);
  });

  it('wants the normal tilt between the cursor’s two', () => {
    expect(cameraProblems(camera({ tilt: TEST_CAMERA.tiltAtBottom + 5 }))).toEqual([
      expect.stringContaining('is not between its tilt with the cursor at the top'),
    ]);
    expect(cameraProblems(camera({ tiltAtTop: TEST_CAMERA.tilt + 5 }))).toEqual([
      expect.stringContaining('is not between its tilt with the cursor at the top'),
    ]);
    expect(cameraProblems(camera({ tiltAtTop: TEST_CAMERA.tilt }))).toEqual([]);
  });

  it('wants a drone to have something to fade through', () => {
    expect(cameraProblems(camera({ droneFadeStart: 1, droneFadeEnd: 1 }))).toEqual([
      expect.stringContaining('it fades between the two'),
    ]);
  });

  it('has nothing to say of the distance: its row is all there is to hold it to', () => {
    expect(cameraProblems(camera({ distance: rowOf('distance').min }))).toEqual([]);
    expect(cameraProblems(camera({ distance: rowOf('distance').max }))).toEqual([]);
  });

  it('says everything that is wrong at once', () => {
    expect(cameraProblems(camera({ tilt: 70, droneFadeStart: 0.5, droneFadeEnd: 2 }))).toHaveLength(
      2,
    );
  });
});
