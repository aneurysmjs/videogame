import { CAMERA_FIELDS, type CameraSettings, type CameraView } from '@/modules/game/lib/camera';
import type { Content } from '@/modules/game/lib/content';
import type { TuningField } from '@/modules/game/lib/tuning';

/**
 * The workbench's Camera tab, as pure functions: its settings in groups, the definitions with a
 * camera fitted, and where to put the camera so a change to a setting is seen.
 */

/** The parts of the Camera tab's form, in the order they are shown. */
export const CAMERA_GROUP_IDS = ['view', 'mouse', 'follow', 'drones', 'shake'] as const;

export type CameraGroupId = (typeof CAMERA_GROUP_IDS)[number];

type CameraKey = keyof CameraSettings;

/** Which settings each part holds: every setting is in one of them (a test checks). */
const GROUP_KEYS: Record<CameraGroupId, readonly CameraKey[]> = {
  view: ['distance', 'tilt', 'lookHeight', 'shoulder', 'fieldOfView'],
  mouse: ['mouseSpeed', 'tiltAtTop', 'tiltAtBottom'],
  follow: ['trail', 'trailUp'],
  drones: ['droneFadeStart', 'droneFadeEnd'],
  shake: ['shake'],
};

/** A part of the form: its settings' rows (`CAMERA_FIELDS`), in the order they are shown. */
export interface CameraGroup {
  id: CameraGroupId;
  fields: TuningField<CameraKey>[];
}

function rowOf(key: CameraKey): TuningField<CameraKey>[] {
  return CAMERA_FIELDS.filter((field) => field.key === key);
}

/** The camera's settings, part by part. */
export const CAMERA_GROUPS: CameraGroup[] = CAMERA_GROUP_IDS.map((id) => ({
  id,
  fields: GROUP_KEYS[id].flatMap(rowOf),
}));

/** `content` with its camera set up as `settings`: what the workbench then has. */
export function withCamera(content: Content, settings: CameraSettings): Content {
  return { ...content, camera: { ...content.camera, settings } };
}

/**
 * Where to put the camera so that what changed from `before` to `after` is seen, or `null` when
 * the view it has shows it already (the height it looks at, how far over her shoulder, how wide
 * it sees, how fast the mouse turns it, how it follows, the drones' fade: none of them is a place
 * for the camera).
 *
 * A limit is shown by going to it: the tilt looking as far up, or as far down, as the mouse may
 * take it. The normal view's own settings, and several changed at once (a reset), show the
 * normal view.
 */
export function shownView(before: CameraSettings, after: CameraSettings): CameraView | null {
  const changed = CAMERA_FIELDS.filter(({ key }) => before[key] !== after[key]);
  const normal: CameraView = { tilt: after.tilt, distance: after.distance };

  if (changed.length !== 1) {
    return changed.length === 0 ? null : normal;
  }

  switch (changed[0].key) {
    case 'distance':
    case 'tilt':
      return normal;
    case 'tiltAtTop':
      return { ...normal, tilt: after.tiltAtTop };
    case 'tiltAtBottom':
      return { ...normal, tilt: after.tiltAtBottom };
    default:
      return null;
  }
}
