import type { Vec3 } from '@/modules/game/lib/level';

/**
 * What the game sounds like, as plain data plus a pure function. No Web Audio here: the engine
 * asks `hear` what a sound made somewhere in the level is like for the player, and plays the
 * answer (`engine/sound.ts`).
 */

/**
 * The sounds the game plays by name, once each time something happens. Which recording each is,
 * and how loud, is content (`content/sounds.json`); that they exist is code: each is played where
 * its event happens.
 */
export const SOUND_NAMES = [
  'playerShot',
  'droneShot',
  'droneIntercept',
  'enemyShot',
  'enemyDown',
  'playerDown',
  'jump',
  'laserOn',
  'laserOff',
  'laserCut',
  'laserOverheat',
  'rocketLaunch',
  'explosion',
  'clank',
  'grenadeLaunch',
  'grenadeBounce',
  'grenadePin',
  'grenadeThrow',
  'plant',
  'plantArmed',
  'plantRefused',
  'detonate',
  'reload',
  'reloaded',
  'dryFire',
  'chargedShot',
] as const;

export type SoundName = (typeof SOUND_NAMES)[number];

/** Sounds that go on for as long as what makes them does, rather than play once. */
export const LOOP_NAMES = ['laserHum', 'laserSizzle'] as const;

export type LoopName = (typeof LOOP_NAMES)[number];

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
 * How a named sound is played, from `content/sounds.json`: its recording (a file in
 * `assets/sounds/`), its loudness up close, and how much its pitch varies from one play to the next
 * (a fraction of the pitch), so a weapon fired over and over doesn't sound like a stuck record.
 * The recordings all peak at the same level, so the volumes alone set the balance.
 */
export interface NamedSound {
  file: string;
  volume: number;
  variation: number;
}

/** Every named sound, as `content/sounds.json` has it. */
export type NamedSounds = Record<SoundName, NamedSound>;

/** A loop's recording: a file in `assets/sounds/` whose end runs into its start. */
export interface LoopSound {
  file: string;
}

/** Every loop, as `content/sounds.json` has it. */
export type LoopSounds = Record<LoopName, LoopSound>;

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

/** The beam's sizzle where it lands: on a surface, and louder while it is cutting into something. */
export const SIZZLE = {
  /** On a block or the floor, and on something it is cutting into. */
  surface: 0.3,
  cutting: 0.7,
  /** Cutting, it is played this much higher (a fraction of its pitch). */
  cuttingPitch: 0.12,
} as const;

/** Where the beam is this step, for its sizzle. */
export interface BeamLanding {
  /** It lands on something: a block, the floor, or something it can cut. */
  striking: boolean;
  /** What it lands on is something it cuts into. */
  cutting: boolean;
}

/**
 * The sizzle of the beam where it lands (R6): none in thin air, low on a block or the floor, loud
 * and a little higher while it cuts into something.
 */
export function sizzle({ striking, cutting }: BeamLanding): LoopTone | null {
  if (!striking) {
    return null;
  }

  return cutting
    ? { volume: SIZZLE.cutting, rate: 1 + SIZZLE.cuttingPitch }
    : { volume: SIZZLE.surface, rate: 1 };
}

/** How the pieces' knocks are heard (R6): louder the harder, and only a few a second. */
export const CLATTER = {
  /** Metres a second into what it hits: this hard, or harder, a knock is as loud as it gets. */
  loud: 7,
  /** A piece this heavy (its volume in m³), or heavier, is heard in full; none lighter than `light` of that. */
  heavy: 0.02,
  light: 0.35,
  /** The most clanks heard a second, and the most at once (when a pile comes down together). */
  rate: 5,
  together: 3,
} as const;

/** How hard a knock was: how fast it came in, and the lighter piece's mass. */
export interface KnockSize {
  speed: number;
  mass: number;
}

/** How loud a knock is, against the clank's own volume: harder and heavier is louder. */
export function clankLoudness({ speed, mass }: KnockSize): number {
  const hard = Math.min(1, Math.max(0, speed) / CLATTER.loud);
  const heavy =
    CLATTER.light + (1 - CLATTER.light) * Math.min(1, Math.max(0, mass) / CLATTER.heavy);

  return hard * heavy;
}

export interface PaceClatterParams<K extends KnockSize> {
  /** The step's knocks. */
  knocks: readonly K[];
  dt: number;
}

/** The knocks heard this step, the loudest first, and how many may be heard from now on. */
export interface Clatter<K extends KnockSize> {
  heard: K[];
  room: number;
}

/**
 * Which of a step's knocks are heard (R6): `room` is how many may be, filling at `CLATTER.rate`
 * a second up to `CLATTER.together`, and each heard takes one, the loudest first. So a pile
 * coming down is a few clanks, not dozens, and one piece bouncing is heard at every bounce.
 */
export function paceClatter<K extends KnockSize>(
  room: number,
  { knocks, dt }: PaceClatterParams<K>,
): Clatter<K> {
  const left = Math.min(CLATTER.together, room + CLATTER.rate * dt);
  const heard = [...knocks]
    .sort((a, b) => clankLoudness(b) - clankLoudness(a))
    .slice(0, Math.floor(left));

  return { heard, room: left - heard.length };
}

/** `cue` played at `share` of its loudness. */
export function quieter(cue: SoundCue | null, share: number): SoundCue | null {
  return cue && { ...cue, volume: cue.volume * share };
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

/** Who hears a named sound, and how loud each is up close. */
export interface HearParams {
  listener: Listener;
  sounds: NamedSounds;
}

/** What `listener` hears of the sound `name` made at `at` (see `hearFrom`), at its own volume. */
export function hear(
  name: SoundName,
  at: Vec3 | null,
  { listener, sounds }: HearParams,
): SoundCue | null {
  const heard = hearFrom(sounds[name].volume, at, listener);

  return heard && { name, ...heard };
}
