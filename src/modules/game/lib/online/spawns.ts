import type { CameraSettings } from '@/modules/game/lib/camera';
import { clearDistance, clearShoulder } from '@/modules/game/lib/cameraCollision';
import { chance } from '@/modules/game/lib/hash';
import { keptForEach } from '@/modules/game/lib/kept';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import { orbitOffset } from '@/modules/game/lib/orbit';
import { EYES, overlaps, PLAYER_SIZE, playerBox } from '@/modules/game/lib/physics';
import { clearLine } from '@/modules/game/lib/ray';

/**
 * Where a player of a room starts, and where she comes back: a place on the floor, clear of blocks,
 * out of a living opponent's sight and far from her. Worked out from the level, not written into it:
 * a grid of places is kept for each level (`placesOf`), and one is picked as it is needed
 * (`pickPlace`), by a roll that is the same on every run of the same match. Pure.
 *
 * **Out of her sight** is from her eyes, and from the camera behind her too, which is higher and
 * sees over walls: at its usual tilt, turned to the place, since she may turn to it any moment.
 *
 * Single-player starts and comes back at the level's own spawn: none of this is asked.
 */
export const SPAWNS = {
  /** How far apart the places are, in metres, and how far the first is from the level's edge. */
  grid: 2,
  edge: 1,
  /** Metres kept clear between her and a block. */
  clear: 0.3,
  /** How far off is far: a share of the level's half width. */
  far: 0.75,
  /** The heights of her that must all be hidden, in metres: her shins, her chest, her head. */
  hidden: [0.3, 1.2, 1.7] as readonly number[],
} as const;

/** What places are worked out from: a level's floor and its blocks. */
export type SpawnLevel = Pick<Level, 'halfExtent' | 'blocks'>;

/** Whether `at` is clear of every block, and of its sides by `SPAWNS.clear`. */
function isClear(at: Vec3, { blocks }: SpawnLevel): boolean {
  const { min, max } = playerBox(at);
  const { clear } = SPAWNS;
  const wide = {
    min: { x: min.x - clear, y: min.y, z: min.z - clear },
    max: { x: max.x + clear, y: max.y, z: max.z + clear },
  };

  return blocks.every((block) => !overlaps(wide, block));
}

/** Every place on `level` a player may be put: in the same order every time, and kept for it. */
export const placesOf: (level: SpawnLevel) => readonly Vec3[] = keptForEach((level: SpawnLevel) => {
  const { grid, edge, clear } = SPAWNS;
  const limit = level.halfExtent - Math.max(edge, PLAYER_SIZE.width / 2 + clear);
  const places: Vec3[] = [];
  for (let x = -limit; x <= limit; x += grid) {
    for (let z = -limit; z <= limit; z += grid) {
      const at = { x, y: 0, z };
      if (isClear(at, level)) {
        places.push(at);
      }
    }
  }

  return places;
});

function raised(at: Vec3, by: number): Vec3 {
  return { x: at.x, y: at.y + by, z: at.z };
}

/** Half of what the camera sees, top to bottom, in radians. */
function halfView({ fieldOfView }: CameraSettings): number {
  return ((fieldOfView / 2) * Math.PI) / 180;
}

/** What someone could be seen by: where from, and, for a camera, how it is tilted. */
interface SightParams {
  level: SpawnLevel;
  lens: CameraSettings;
}

/** Where the camera of a player at `foe` is, turned to `place`, at its usual tilt. */
function cameraOf(foe: Vec3, place: Vec3, { level: { blocks }, lens }: SightParams): Vec3 {
  const yaw = Math.atan2(foe.x - place.x, foe.z - place.z);
  const focus = raised(foe, lens.lookHeight);
  const right = { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
  const shoulder = clearShoulder({
    focus,
    direction: right,
    wanted: lens.shoulder,
    boxes: blocks,
  });
  const pivot = {
    x: focus.x + right.x * shoulder,
    y: focus.y,
    z: focus.z + right.z * shoulder,
  };
  const direction = orbitOffset({ yaw, pitch: (lens.tilt * Math.PI) / 180, distance: 1 });
  const back = clearDistance({ focus: pivot, direction, wanted: lens.distance, boxes: blocks });

  return {
    x: pivot.x + direction.x * back,
    y: pivot.y + direction.y * back,
    z: pivot.z + direction.z * back,
  };
}

/** Whether any of a player put at `place` would be seen by one standing at `foe`. */
export function isSeen(place: Vec3, foe: Vec3, on: SightParams): boolean {
  const { level, lens } = on;
  const eyes = raised(foe, EYES);
  if (SPAWNS.hidden.some((height) => clearLine(eyes, raised(place, height), level.blocks))) {
    return true;
  }
  const camera = cameraOf(foe, place, on);
  const along = Math.hypot(camera.x - place.x, camera.z - place.z);
  const tilt = (lens.tilt * Math.PI) / 180;

  return SPAWNS.hidden.some((height) => {
    const part = raised(place, height);
    const below = Math.atan2(camera.y - part.y, along);

    return Math.abs(below - tilt) < halfView(lens) && clearLine(camera, part, level.blocks);
  });
}

/** How far `place` is from the nearest of `foes`, over the floor. */
function nearest(place: Vec3, foes: readonly Vec3[]): number {
  return Math.min(...foes.map((foe) => Math.hypot(foe.x - place.x, foe.z - place.z)));
}

/** The furthest of `places` from `foes`: the first of them, if several are. */
function furthest(places: readonly Vec3[], foes: readonly Vec3[]): Vec3 {
  return places.reduce((best, place) =>
    nearest(place, foes) > nearest(best, foes) ? place : best,
  );
}

export interface PickPlaceParams extends SightParams {
  /** Where every living opponent stands. */
  foes: readonly Vec3[];
  /** What the pick is rolled from: whole numbers, the same for the same pick of the same match. */
  roll: readonly number[];
}

/**
 * A place for a player to start or come back at: one of those hidden from every one of `foes` and
 * far from them all; any place, with no foes. With none such, the furthest hidden one; with none
 * hidden, the furthest. `null` on a level with no places at all.
 */
export function pickPlace({ level, lens, foes, roll }: PickPlaceParams): Vec3 | null {
  const places = placesOf(level);
  if (places.length === 0) {
    return null;
  }
  const rolled = (from: readonly Vec3[]): Vec3 => from[Math.floor(chance(roll) * from.length)];
  if (foes.length === 0) {
    return rolled(places);
  }
  const isHidden = (place: Vec3) => foes.every((foe) => !isSeen(place, foe, { level, lens }));
  // How far first: it is a hundredth of the cost of who sees whom.
  const far = places.filter((place) => nearest(place, foes) >= SPAWNS.far * level.halfExtent);
  const fit = far.filter(isHidden);
  if (fit.length > 0) {
    return rolled(fit);
  }
  const hidden = places.filter(isHidden);

  return furthest(hidden.length > 0 ? hidden : places, foes);
}
