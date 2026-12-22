import { describe, expect, it } from 'vitest';
import { CAMERA_FIELDS, type CameraSettings } from '@/modules/game/lib/camera';
import { TEST_CAMERA, TEST_CONTENT } from '@/modules/game/lib/fixtures';
import { CAMERA_GROUPS, shownView, withCamera } from '@/modules/studio/lib/camera';

/** The test camera with one setting changed. */
function changed(change: Partial<CameraSettings>): CameraSettings {
  return { ...TEST_CAMERA, ...change };
}

const NORMAL = { tilt: TEST_CAMERA.tilt, distance: TEST_CAMERA.distance };

describe('CAMERA_GROUPS', () => {
  it('holds every setting of the camera once', () => {
    const shown = CAMERA_GROUPS.flatMap(({ fields }) => fields.map(({ key }) => key));

    expect([...shown].sort()).toEqual(CAMERA_FIELDS.map(({ key }) => key).sort());
  });

  it('gives each setting its own row', () => {
    for (const { fields } of CAMERA_GROUPS) {
      for (const field of fields) {
        expect(CAMERA_FIELDS).toContain(field);
      }
    }
  });
});

describe('withCamera', () => {
  it('sets the camera up, and keeps its notes and everything else', () => {
    const settings = changed({ distance: 5 });
    const content = withCamera(TEST_CONTENT, settings);

    expect(content.camera).toEqual({ ...TEST_CONTENT.camera, settings });
    expect(content.characters).toBe(TEST_CONTENT.characters);
    expect(content.levels).toBe(TEST_CONTENT.levels);
    expect(TEST_CONTENT.camera.settings).toBe(TEST_CAMERA);
  });
});

describe('shownView', () => {
  it('shows the normal view when its distance or its tilt changes', () => {
    expect(shownView(TEST_CAMERA, changed({ distance: 5 }))).toEqual({ ...NORMAL, distance: 5 });
    expect(shownView(TEST_CAMERA, changed({ tilt: 40 }))).toEqual({ ...NORMAL, tilt: 40 });
  });

  it('goes to how far up, or down, the mouse may tilt it to show it', () => {
    expect(shownView(TEST_CAMERA, changed({ tiltAtTop: 10 }))).toEqual({ ...NORMAL, tilt: 10 });
    expect(shownView(TEST_CAMERA, changed({ tiltAtBottom: 70 }))).toEqual({ ...NORMAL, tilt: 70 });
  });

  it('leaves the camera where it is for what is seen from anywhere', () => {
    expect(shownView(TEST_CAMERA, changed({ lookHeight: 1.2 }))).toBeNull();
    expect(shownView(TEST_CAMERA, changed({ shoulder: 1 }))).toBeNull();
    expect(shownView(TEST_CAMERA, changed({ fieldOfView: 75 }))).toBeNull();
    expect(shownView(TEST_CAMERA, changed({ trail: 0.3 }))).toBeNull();
    expect(shownView(TEST_CAMERA, changed({ trailUp: 0.6 }))).toBeNull();
    expect(shownView(TEST_CAMERA, changed({ droneFadeStart: 5 }))).toBeNull();
    expect(shownView(TEST_CAMERA, changed({ droneFadeEnd: 1 }))).toBeNull();
  });

  it('does nothing when nothing changed', () => {
    expect(shownView(TEST_CAMERA, { ...TEST_CAMERA })).toBeNull();
  });

  it('shows the normal view when several changed at once, as a reset does', () => {
    expect(shownView(TEST_CAMERA, changed({ tiltAtBottom: 70, tiltAtTop: 10 }))).toEqual(NORMAL);
    expect(shownView(TEST_CAMERA, changed({ trail: 0.3, distance: 6 }))).toEqual({
      ...NORMAL,
      distance: 6,
    });
  });
});
