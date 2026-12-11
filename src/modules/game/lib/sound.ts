import type { Vec3 } from '@/modules/game/lib/level';

/**
 * What the game sounds like, as plain data plus a pure function. No Web Audio here: the engine
 * asks `hear` what a sound made somewhere in the level is like for the player, and plays the
 * answer (`engine/sound.ts`).
 */

export type SoundName =
  | 'playerShot'
  | 'droneShot'
  | 'enemyShot'
  | 'enemyDown'
  | 'playerDown'
  | 'jump'
  | 'laserOn'
  | 'laserOff'
  | 'laserCut';

/** A sound that goes on for as long as what makes it does, rather than play once. */
export type LoopName = 'laserHum';

/** One sound to play now. */
export interface SoundCue {
  name: SoundName;
  /** How loud: 0 silent, 1 the recording as it is. */
  volume: number;
  /** Where between the ears: -1 left, 0 the middle, 1 right. */
  pan: number;
}

/** How a loop sounds from now on, until it is told otherwise. */
export interface LoopTone {
  /** How loud: 0 silent, 1 the recording as it is. */
  volume: number;
  /** How fast it is played, and so how high it sounds: 1 is the recording as it is. */
  rate: number;
}

/** Who is listening: the player, hearing left and right as the camera sees them. */
export interface Listener {
  position: Vec3;
  /** The camera's yaw (`Orbit.yaw`). */
  yaw: number;
}

export const SOUND = {
  /** Overall loudness, applied to everything. */
  master: 0.7,
  /** Closer than this a sound is as loud as it gets, and (nearly) in the middle. */
  near: 3,
  /** This far away, and further, a sound can't be heard: most of the way across the map. */
  earshot: 40,
  /** How far to one side a sound straight to the left or right is placed. */
  maxPan: 0.8,
} as const;

/**
 * Each sound's loudness up close, and how much its pitch varies from one play to the next (a
 * fraction of the pitch), so a weapon fired over and over doesn't sound like a stuck record.
 * The recordings all peak at the same level, so these numbers alone set the balance.
 */
export const SOUNDS: Record<SoundName, { volume: number; variation: number }> = {
  // A real rifle shot, eight a second while the button is held: keep it well down.
  playerShot: { volume: 0.35, variation: 0.04 },
  // A silenced shot: meant to sit under everything else.
  droneShot: { volume: 0.3, variation: 0.05 },
  // A shotgun heard from a distance: the loudest of the three weapons, it is the one to react to.
  enemyShot: { volume: 0.55, variation: 0.05 },
  enemyDown: { volume: 0.45, variation: 0.08 },
  // Mostly bass, and it plays once: let it land.
  playerDown: { volume: 0.8, variation: 0 },
  jump: { volume: 0.25, variation: 0.06 },
  // The laser coming on and going off: each hands over to, or takes over from, the hum.
  laserOn: { volume: 0.5, variation: 0.03 },
  laserOff: { volume: 0.45, variation: 0.03 },
  // A snap and a sizzle. Holding the beam on a pile makes several a second: vary them well.
  laserCut: { volume: 0.5, variation: 0.12 },
};

/** The laser's hum, and what swinging the beam does to it. */
export const HUM = {
  /** With the beam held still: low, because it goes on for as long as the laser is on. */
  volume: 0.25,
  /** A beam swinging this fast (radians a second), or faster, hums as loud and as high as it gets. */
  fullSwing: 3,
  /** At full swing: this much louder, and this much higher (a fraction of its pitch). */
  swingVolume: 0.3,
  swingPitch: 0.35,
} as const;

/**
 * The hum of the player's laser while its beam swings at `swing` radians a second: the faster
 * the swing, the louder and the higher, which is the sweep you hear when it is waved about.
 */
export function hum(swing: number): LoopTone {
  const effort = Math.min(1, Math.max(0, swing) / HUM.fullSwing);

  return {
    volume: HUM.volume + HUM.swingVolume * effort,
    rate: 1 + HUM.swingPitch * effort,
  };
}

/** How loud and on which side a sound is heard. */
export interface Heard {
  /** How loud: 0 silent, 1 the recording as it is. */
  volume: number;
  /** Where between the ears: -1 left, 0 the middle, 1 right. */
  pan: number;
}

/**
 * What `listener` hears of a sound `volume` loud up close, made at `at`: quieter the further away
 * it is, and off to the side it comes from. With no place (`null`) it is the player's own sound:
 * full volume, in the middle. Returns `null` for a sound too far away to hear.
 */
export function hearFrom(volume: number, at: Vec3 | null, listener: Listener): Heard | null {
  if (!at) {
    return { volume, pan: 0 };
  }

  const dx = at.x - listener.position.x;
  const dy = at.y - listener.position.y;
  const dz = at.z - listener.position.z;
  const distance = Math.hypot(dx, dy, dz);

  if (distance >= SOUND.earshot) {
    return null;
  }

  // Full volume up close, falling away faster at first, like a real sound does.
  const closeness = 1 - Math.max(0, distance - SOUND.near) / (SOUND.earshot - SOUND.near);
  // The camera looks along (-sin yaw, -cos yaw), so its right is (cos yaw, -sin yaw).
  const toTheRight = dx * Math.cos(listener.yaw) - dz * Math.sin(listener.yaw);
  const pan = (toTheRight / Math.max(Math.hypot(dx, dz), SOUND.near)) * SOUND.maxPan;

  return { volume: volume * closeness * closeness, pan };
}

/** What `listener` hears of the sound `name` made at `at` (see `hearFrom`), at its own volume. */
export function hear(name: SoundName, at: Vec3 | null, listener: Listener): SoundCue | null {
  const heard = hearFrom(SOUNDS[name].volume, at, listener);

  return heard && { name, ...heard };
}
