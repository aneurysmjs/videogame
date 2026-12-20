import { EXPLOSION } from '@/modules/game/lib/explosions';
import { chance } from '@/modules/game/lib/hash';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { add, cross, dot, length, scale, unit } from '@/modules/game/lib/vec3';

/**
 * How a blast looks, as pure functions of its id and its age: where each of its flames,
 * sparks and puffs of smoke is, how big and how solid, so the view only draws them and a test
 * replays them. Nothing here is random: what differs between two blasts is rolled from their ids
 * (`chance`).
 *
 * It goes off in a white flash, its fire spreading out and up as it cools from white through its
 * weapon's colours, sparks flying out and falling, and a shockwave running over the ground out to
 * the blast's radius, so it shows how far it reached. By `BLAST_LOOK.fire` (1 s) all of that is
 * over, the light under it too; its smoke rises, spreads and thins until `BLAST_LOOK.lingers`.
 * A rocket's blast looks the same, at its own radius and in its own weapon's colours.
 *
 * It opens away from what it went off against (`facingAt`): up off the floor, out from a wall's
 * face, so none of it is lost inside the wall. Its smoke still rises, and its sparks still fall.
 */

/** A range a number is rolled in. */
export interface Span {
  min: number;
  max: number;
}

export const BLAST_LOOK = {
  /** Seconds its flash, fire, sparks, shockwave and light are over by. */
  fire: 1,
  /** Seconds its smoke is gone by: no longer than an explosion is kept (`EXPLOSION.shown`). */
  lingers: EXPLOSION.shown,
  /** How far its fire reaches from where it burst, of the blast's radius. */
  fireball: 0.35,
  /** A white flash as it goes off, swelling across from `from` to `to` of the fire's reach. */
  flash: { lasts: 0.12, from: 1.4, to: 2.6 },
  /** Its fire: puffs that spread out in `spread` seconds, rise, and cool as they go. */
  flames: {
    count: 16,
    spread: 0.3,
    /** How far each goes, of the fire's reach. */
    out: { min: 0.2, max: 0.85 },
    lasts: { min: 0.5, max: 0.92 },
    /** Across, of the fire's reach, once spread. */
    size: { min: 0.9, max: 1.5 },
    /** Metres a second it rises: hot air goes up. */
    rise: 1,
    /** How solid it is at most. */
    opacity: 0.9,
    /** The share of its life it takes to cool from white to as cold as it gets. */
    cools: 0.75,
  },
  /** Sparks: flung out and up, slowed by the air, falling, gone where they reach the ground. */
  sparks: {
    count: 20,
    speed: { min: 7, max: 16 },
    lasts: { min: 0.35, max: 0.8 },
    /** Metres a second a second they fall, and how quickly the air slows them (per second). */
    gravity: 12,
    drag: 1.6,
    /** Across. */
    size: 0.08,
    /** Seconds of its flight drawn behind each, as a streak. */
    streak: 0.045,
  },
  /** Its smoke: born from the fire, it spreads, rises, swells and thins. */
  smoke: {
    count: 12,
    /** Seconds after the blast each puff appears. */
    after: { min: 0.08, max: 0.3 },
    /** How much sooner than `lingers` each is gone. */
    early: { min: 0, max: 0.5 },
    /** How far out it spreads, of the fire's reach, in `spreads` seconds. */
    out: { min: 0.3, max: 0.9 },
    spreads: 0.7,
    /** How far it rises over its life, of the fire's reach. */
    rise: 0.7,
    /** Across, of the fire's reach, when it is gone. */
    size: { min: 1.1, max: 1.6 },
    /** How solid it is at most, and how warm (lit by the fire) as it appears. */
    opacity: 0.85,
    warm: 0.4,
  },
  /** A ring on the ground running out to the blast's radius, its hole `hollow` of it across. */
  shockwave: { lasts: 0.35, from: 0.15, hollow: 0.82 },
  /** The light it throws, and the glow on the ground under it: across, of the fire's reach. */
  glow: { lasts: 0.45, size: 3.2 },
  /** How far over the ground what lies on it is drawn: on it, it fights the floor for pixels. */
  lift: 0.03,
  /** Metres from a surface within which a blast went off against it, and opens away from it. */
  against: 0.5,
} as const;

const UP: Vec3 = { x: 0, y: 1, z: 0 };

/** A flame, the flash or a puff of smoke: a soft blob facing the camera. */
export interface BlastPuff {
  at: Vec3;
  /** Across, metres. */
  size: number;
  /** 0 (not seen) to 1. */
  opacity: number;
  /** How hot it is drawn: 1 white, cooling through its weapon's colours, 0 as cold as it gets. */
  heat: number;
}

/** A spark, drawn as a streak. */
export interface BlastSpark {
  at: Vec3;
  size: number;
  opacity: number;
  /** From the spark back to its streak's tail, metres. */
  streak: Vec3;
}

/** The shockwave: a ring lying on the ground. */
export interface BlastRing {
  at: Vec3;
  /** Its outer edge, metres from its middle. */
  radius: number;
  /** Its hole, of it across. */
  hollow: number;
  opacity: number;
}

/** A blast at one moment, as it is drawn. */
export interface BlastLook {
  flash: BlastPuff | null;
  flames: BlastPuff[];
  sparks: BlastSpark[];
  smoke: BlastPuff[];
  shockwave: BlastRing | null;
  /**
   * How bright its light is, 1 as it goes off to 0, and on the ground the glow under it
   * (`glowAt`, across `glowSize`, as solid as `ground` is near).
   */
  light: number;
  glowAt: Vec3;
  glowSize: number;
  /** How solid what lies on the ground is: less the higher over it the blast went off. */
  onGround: number;
}

export interface BlastLookParams {
  /** The explosion's id: what is rolled for it. */
  id: number;
  /** Seconds since it went off. */
  age: number;
  /** Where it went off. */
  at: Vec3;
  /** The blast's radius. */
  radius: number;
  /** How high the ground under it is (`groundBelow`). */
  ground: number;
  /** Which way it opens (`facingAt`): up, unless given. */
  facing?: Vec3;
}

/** Which roll a number is: each part of a blast rolls its own. */
const ROLL = {
  flameUp: 1,
  flameRound: 2,
  flameOut: 3,
  flameLasts: 4,
  flameSize: 5,
  sparkUp: 6,
  sparkRound: 7,
  sparkSpeed: 8,
  sparkLasts: 9,
  smokeUp: 10,
  smokeRound: 11,
  smokeOut: 12,
  smokeAfter: 13,
  smokeEarly: 14,
  smokeSize: 15,
} as const;

/** A number in `span`, `roll` of the way. */
function within({ min, max }: Span, roll: number): number {
  return min + (max - min) * roll;
}

/** Fast at first, slowing to a stop at 1: how what is flung out spreads. */
function easeOut(t: number): number {
  const left = 1 - Math.min(1, Math.max(0, t));

  return 1 - left * left;
}

/** A way out and up from where it burst: `up` from flat out (0) to straight up (1). */
function outAndUp(up: number, round: number): Vec3 {
  const y = up;
  const flat = Math.sqrt(1 - y * y);
  const angle = 2 * Math.PI * round;

  return { x: flat * Math.cos(angle), y, z: flat * Math.sin(angle) };
}

/**
 * `way`, a way out and up, turned so that up is `facing`: out and away from a wall's face, say.
 * Turned about the level axis square to both, by the angle between them.
 */
function opened(way: Vec3, facing: Vec3): Vec3 {
  const cos = facing.y;
  if (cos > 1 - 1e-9) {
    return way;
  }

  const axis = unit({ x: facing.z, y: 0, z: -facing.x }) ?? { x: 1, y: 0, z: 0 };
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));

  return add(add(scale(way, cos), cross(axis, way), sin), axis, dot(axis, way) * (1 - cos));
}

/** `at` moved by `by` times `along`. */
function moved(at: Vec3, along: Vec3, by: number): Vec3 {
  return { x: at.x + along.x * by, y: at.y + along.y * by, z: at.z + along.z * by };
}

/** `at`, `rise` higher. */
function raised(at: Vec3, rise: number): Vec3 {
  return { ...at, y: at.y + rise };
}

/**
 * How high the ground is under `at`: the top of the highest block it is over that is no higher
 * than it, else the floor (0).
 */
export function groundBelow(at: Vec3, blocks: readonly Box[]): number {
  const skin = 0.05;
  let ground = 0;

  for (const { min, max } of blocks) {
    const over = at.x >= min.x && at.x <= max.x && at.z >= min.z && at.z <= max.z;

    if (over && max.y <= at.y + skin && max.y > ground) {
      ground = max.y;
    }
  }

  return ground;
}

/** How far `value` is outside `low`..`high`, signed: 0 within. */
function outside(value: number, low: number, high: number): number {
  return value < low ? value - low : value > high ? value - high : 0;
}

/**
 * Which way a blast at `at` opens: away from the floor, a block's top and the faces of blocks it
 * went off within `BLAST_LOOK.against` of, all of them at once (in a corner, out of it). Up, when
 * it went off against nothing (in the air, on someone).
 */
export function facingAt(at: Vec3, blocks: readonly Box[]): Vec3 {
  const { against } = BLAST_LOOK;
  // The floor is at 0; a block's top is one of the faces the loop finds.
  let away = at.y <= against ? UP : { x: 0, y: 0, z: 0 };

  for (const { min, max } of blocks) {
    const off = {
      x: outside(at.x, min.x, max.x),
      y: outside(at.y, min.y, max.y),
      z: outside(at.z, min.z, max.z),
    };
    const out = unit(off);
    if (out && length(off) <= against) {
      away = add(away, out);
    }
  }

  return unit(away) ?? UP;
}

interface PartParams extends BlastLookParams {
  /** How far its fire reaches. */
  reach: number;
  facing: Vec3;
}

function flashOf({ age, at, reach, facing }: PartParams): BlastPuff | null {
  const { lasts, from, to } = BLAST_LOOK.flash;

  if (age >= lasts) {
    return null;
  }

  const t = age / lasts;

  return {
    at: moved(at, facing, reach * 0.2),
    size: reach * (from + (to - from) * t),
    opacity: (1 - t) ** 2,
    heat: 1,
  };
}

function flamesOf({ id, age, at, reach, facing }: PartParams): BlastPuff[] {
  const { count, spread, out, lasts, size, rise } = BLAST_LOOK.flames;
  const flames: BlastPuff[] = [];

  for (let n = 0; n < count; n++) {
    const life = within(lasts, chance([id, n, ROLL.flameLasts]));
    if (age >= life) {
      continue;
    }

    const way = opened(
      outAndUp(0.15 + 0.85 * chance([id, n, ROLL.flameUp]), chance([id, n, ROLL.flameRound])),
      facing,
    );
    const spreading = easeOut(age / spread);
    const t = age / life;
    flames.push({
      at: raised(
        moved(at, way, reach * within(out, chance([id, n, ROLL.flameOut])) * spreading),
        rise * age,
      ),
      size: reach * within(size, chance([id, n, ROLL.flameSize])) * (0.55 + 0.45 * spreading),
      // In at once, out as it cools.
      opacity: BLAST_LOOK.flames.opacity * Math.min(1, age / 0.03) * (1 - t) ** 1.2,
      heat: Math.max(0, 1 - t / BLAST_LOOK.flames.cools),
    });
  }

  return flames;
}

function sparksOf({ id, age, at, ground, facing }: PartParams): BlastSpark[] {
  const { count, speed, lasts, gravity, drag, size, streak } = BLAST_LOOK.sparks;
  const sparks: BlastSpark[] = [];
  // Where gravity and the air leave it: v(t) = (v₀ + g/k ŷ)·e^(−kt) − g/k ŷ.
  const settles = gravity / drag;
  const slowed = Math.exp(-drag * age);

  for (let n = 0; n < count; n++) {
    const life = within(lasts, chance([id, n, ROLL.sparkLasts]));
    if (age >= life) {
      continue;
    }

    const way = opened(
      outAndUp(0.25 + 0.75 * chance([id, n, ROLL.sparkUp]), chance([id, n, ROLL.sparkRound])),
      facing,
    );
    const flung = within(speed, chance([id, n, ROLL.sparkSpeed]));
    const start = { x: way.x * flung, y: way.y * flung + settles, z: way.z * flung };
    const gone = (1 - slowed) / drag;
    const place = {
      x: at.x + start.x * gone,
      y: at.y + start.y * gone - settles * age,
      z: at.z + start.z * gone,
    };
    if (place.y < ground) {
      continue;
    }

    const velocity = { x: start.x * slowed, y: start.y * slowed - settles, z: start.z * slowed };
    const t = age / life;
    sparks.push({
      at: place,
      size,
      opacity: 1 - t * t,
      streak: { x: -velocity.x * streak, y: -velocity.y * streak, z: -velocity.z * streak },
    });
  }

  return sparks;
}

function smokeOf({ id, age, at, reach, facing }: PartParams): BlastPuff[] {
  const { count, after, early, out, spreads, rise, size, opacity, warm } = BLAST_LOOK.smoke;
  const puffs: BlastPuff[] = [];

  for (let n = 0; n < count; n++) {
    const born = within(after, chance([id, n, ROLL.smokeAfter]));
    const own = age - born;
    const life = BLAST_LOOK.lingers - born - within(early, chance([id, n, ROLL.smokeEarly]));
    if (own <= 0 || own >= life) {
      continue;
    }

    const way = opened(
      outAndUp(0.1 + 0.6 * chance([id, n, ROLL.smokeUp]), chance([id, n, ROLL.smokeRound])),
      facing,
    );
    const t = own / life;
    puffs.push({
      at: raised(
        moved(
          at,
          way,
          reach * within(out, chance([id, n, ROLL.smokeOut])) * easeOut(own / spreads),
        ),
        reach * rise * easeOut(t),
      ),
      size: reach * within(size, chance([id, n, ROLL.smokeSize])) * (0.45 + 0.55 * easeOut(t)),
      opacity: opacity * Math.min(1, own / 0.15) * (1 - t) ** 0.9,
      heat: warm * Math.max(0, 1 - own / 0.5),
    });
  }

  return puffs;
}

function shockwaveOf({ age, at, radius, ground }: PartParams, onGround: number): BlastRing | null {
  const { lasts, from, hollow } = BLAST_LOOK.shockwave;

  if (age >= lasts || onGround === 0) {
    return null;
  }

  const t = age / lasts;

  return {
    at: { x: at.x, y: ground + BLAST_LOOK.lift, z: at.z },
    radius: radius * (from + (1 - from) * easeOut(t)),
    hollow,
    opacity: (1 - t) ** 1.5 * onGround,
  };
}

/**
 * A blast `age` seconds after it went off at `at`: its flash, flames, sparks, smoke,
 * shockwave, and how bright its light is. Each part is there while it lasts and gone after:
 * everything but the smoke by `BLAST_LOOK.fire`, the smoke by `BLAST_LOOK.lingers`.
 */
export function blastLook(params: BlastLookParams): BlastLook {
  const { age, at, radius, ground, facing = UP } = params;
  const reach = radius * BLAST_LOOK.fireball;
  const part: PartParams = { ...params, reach, facing };
  const onGround = radius > 0 ? Math.max(0, 1 - (at.y - ground) / radius) : 0;
  const { glow } = BLAST_LOOK;
  const fading = Math.max(0, 1 - age / glow.lasts);

  return {
    flash: flashOf(part),
    flames: flamesOf(part),
    sparks: sparksOf(part),
    smoke: smokeOf(part),
    shockwave: shockwaveOf(part, onGround),
    light: fading * fading,
    glowAt: { x: at.x, y: ground + BLAST_LOOK.lift, z: at.z },
    glowSize: reach * glow.size,
    onGround,
  };
}
