import type { Target } from '@/modules/game/lib/enemies';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { MOVEMENT } from '@/modules/game/lib/physics';
import { clearLine } from '@/modules/game/lib/ray';
import { length, scale, sub, unit } from '@/modules/game/lib/vec3';

/**
 * Explosions, as plain data plus pure functions: what a blast does, whatever set it off. A
 * rocket's and a grenade's are the same blast, and so will be whatever bursts next: what bursts
 * says where and how hard (`Burst`, `BlastTuning`), and this decides the rest.
 *
 * A blast hurts the people in its radius, the one who set it off included, less the further they
 * are from it and as much of them as it can see (`exposureOf`: a barricade shields the legs, not
 * the head), and throws them away from it (`blastWounds`). It pushes what moves freely, the
 * pieces of what was cut and the grenades in the physics engine's world, with an impulse
 * (`blastShoves`): a light thing flies further than a heavy one. It is kept a moment, to be drawn
 * (`Explosions`).
 */

/**
 * How a blast's damage falls from its inner radius to its edge: `linear`, evenly; `quadratic`,
 * slowly at first and fast near the edge, so more of it is left on the way.
 */
export type BlastFalloff = 'linear' | 'quadratic';

export const BLAST_FALLOFFS: readonly BlastFalloff[] = ['linear', 'quadratic'];

/**
 * What a blast does: how far it reaches, what it takes off those in it, and how hard it pushes
 * what moves freely and throws the people.
 */
export interface BlastTuning {
  /** Metres from the burst the blast reaches. */
  blastRadius: number;
  /**
   * Metres from the burst within which the blast is at its full, 0 when it has none. At the
   * blast's radius or past it, all of the blast is, out to that radius. The editor changes it only
   * for a weapon whose file has it and a `falloff` (`blastShapeOf`).
   */
  innerRadius?: number;
  /**
   * How it falls from there to its edge: `linear` when it has none. The editor changes it as it
   * does `innerRadius`.
   */
  falloff?: BlastFalloff;
  /**
   * Points of health the blast takes at its centre, off her (of her 100) and an enemy alike
   * (`lib/damage.ts`).
   */
  blastDamage: number;
  /** The share of it left at the blast's edge: it falls to that from `innerRadius`, by `falloff`. */
  edgeDamage: number;
  /**
   * The impulse it gives what moves freely at its centre, newton-seconds, falling off as its
   * damage does: the pieces of what was cut and the grenades. A thing twice as heavy goes half
   * as fast, and none faster than `EXPLOSION.maxThrow`.
   */
  blastPush: number;
  /**
   * How fast the blast throws the people at its centre, metres a second, whatever they weigh:
   * away from it over the floor, falling off to the edge as its damage does. 0: it throws
   * nobody.
   */
  knockback: number;
}

/** The shape of a blast that has one of its own: what the editor changes of it (`Tuning.blasts`). */
export type BlastShape = Required<Pick<BlastTuning, 'innerRadius' | 'falloff'>>;

/** The shape of every blast that has one, by its weapon's id. */
export type BlastShapeTunings = Record<string, BlastShape>;

/**
 * The shape of `blast`, when its file gives it whole; `null` for one without: the editor has no row
 * for it, so nothing it saves gives that file a part it did not have.
 */
export function blastShapeOf({ innerRadius, falloff }: BlastTuning): BlastShape | null {
  return innerRadius === undefined || falloff === undefined ? null : { innerRadius, falloff };
}

export const EXPLOSION = {
  /**
   * How long an explosion is kept, to be drawn, seconds: as long as any is drawn (a grenade's
   * smoke, `BLAST_LOOK.lingers`). Nothing in the rules reads it.
   */
  shown: 2.5,
  /**
   * Where a blast looks for each one it can reach, as shares of their height up the middle of
   * their box: their legs, middle and head. It takes as much of its damage off them as it sees
   * of these.
   */
  sightLines: [1 / 6, 1 / 2, 5 / 6],
  /**
   * The fastest a blast sends anything it pushes, at its centre, metres a second, however light:
   * a crumb or a grenade beside it is not shot off at hundreds. Further out, less, as its damage.
   */
  maxThrow: 20,
} as const;

/** Who set off a blast: a player's id (`playerId`), or an enemy's. */
export type Shooter = number;

/**
 * Something that burst this step, a rocket or a grenade: where, whose (the weapon that fired it
 * says what its blast does), and who it hit square, if anyone.
 */
export interface Burst {
  /** Its own, among those of its kind (`ProjectileInFlight.id`): what its shrapnel is turned by. */
  id: number;
  at: Vec3;
  weapon: string;
  by: Shooter;
  /** The target it hit (a player's id or an enemy's), or `null`: a block, the floor, its range. */
  struck: number | null;
}

/** A blast going off, kept a moment to be drawn. */
export interface Explosion {
  id: number;
  at: Vec3;
  radius: number;
  /** The weapon whose blast it is: how it looks. */
  weapon: string;
  /** Seconds since it went off. */
  age: number;
  /**
   * Everyone it could reach as it went off, as the boxes it saw them as: what its sight lines
   * ran to (`sightLinesOf`). Nothing in the rules reads it: it is kept for the admin's physics
   * debug view, which draws those lines as the blast saw them. The step's own list, not a copy.
   */
  among: readonly Target[];
  /**
   * Where each piece of its shrapnel ended (`lib/shrapnel.ts`), from `at`, kept to be drawn: no
   * rule reads it. Not there for a burst that throws none.
   */
  shrapnel?: readonly Vec3[];
}

/** The explosions going off, everyone's. */
export interface Explosions {
  going: readonly Explosion[];
  nextId: number;
}

export const NO_EXPLOSIONS: Explosions = { going: [], nextId: 1 };

export interface AddExplosionParams {
  at: Vec3;
  radius: number;
  /** The weapon whose blast it is: how it looks. */
  weapon: string;
  /** Everyone it could reach as it went off (`Explosion.among`): none by default. */
  among?: readonly Target[];
  /** Where each piece of its shrapnel ended: none by default. */
  shrapnel?: readonly Vec3[];
}

/** An explosion going off at `at` now, to be drawn. */
export function addExplosion(
  state: Explosions,
  { at, radius, weapon, among = [], shrapnel }: AddExplosionParams,
): Explosions {
  const explosion: Explosion = { id: state.nextId, at, radius, weapon, age: 0, among };

  return {
    going: [...state.going, shrapnel ? { ...explosion, shrapnel } : explosion],
    nextId: state.nextId + 1,
  };
}

/** The explosions a step older, those shown for `EXPLOSION.shown` let go. */
export function ageExplosions(state: Explosions, dt: number): Explosions {
  return {
    ...state,
    going: state.going
      .map((explosion) => ({ ...explosion, age: explosion.age + dt }))
      .filter(({ age }) => age < EXPLOSION.shown),
  };
}

/**
 * How much of a blast reaches `distance` from its centre: all of it within its inner radius,
 * falling along its curve (`falloff`) to `edgeDamage` of it at its radius, and nothing past it. An
 * inner radius at the radius or past it is all of it out to the radius, and a radius of 0 reaches
 * only its centre.
 */
export function blastShare(distance: number, blast: BlastTuning): number {
  const { blastRadius, innerRadius = 0, falloff = 'linear', edgeDamage } = blast;

  if (distance > blastRadius) {
    return 0;
  }
  if (distance <= innerRadius) {
    return 1;
  }
  // Past the inner radius and within the radius: the one is under the other, so never over 0.
  const out = (distance - innerRadius) / (blastRadius - innerRadius);

  return 1 - (1 - edgeDamage) * (falloff === 'quadratic' ? out * out : out);
}

/** The point of `box` nearest `point`. */
export function nearestIn({ min, max }: Box, point: Vec3): Vec3 {
  return {
    x: Math.min(max.x, Math.max(min.x, point.x)),
    y: Math.min(max.y, Math.max(min.y, point.y)),
    z: Math.min(max.z, Math.max(min.z, point.z)),
  };
}

/** The middle of `box`. */
function middleOf({ min, max }: Box): Vec3 {
  return { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2 };
}

export interface ExposureParams {
  /** Where the blast is. */
  at: Vec3;
  /** Who it may reach. */
  box: Box;
  /** What shields them. */
  blocks: readonly Box[];
}

/** One of a blast's sight lines: from the burst to a point up someone, and whether a block cut it. */
export interface SightLine {
  from: Vec3;
  to: Vec3;
  /** No block between. */
  clear: boolean;
}

/**
 * A blast's sight lines to `box`, from `at`: one to each of `EXPLOSION.sightLines` up its middle
 * (legs, middle, head), each clear or cut by a block. What `exposureOf` counts, and what the
 * admin's physics debug view draws.
 */
export function sightLinesOf({ at, box, blocks }: ExposureParams): SightLine[] {
  const middle = middleOf(box);
  const height = box.max.y - box.min.y;

  return EXPLOSION.sightLines.map((share) => {
    const to = { ...middle, y: box.min.y + height * share };

    return { from: at, to, clear: clearLine(at, to, blocks) };
  });
}

/**
 * How much of `box` a blast at `at` sees: the share of its sight lines (`sightLinesOf`, up the
 * middle of the box) with no block between. A wall hides all of someone behind it, a barricade
 * their legs and middle, nothing none of them.
 */
export function exposureOf(params: ExposureParams): number {
  const lines = sightLinesOf(params);

  return lines.filter(({ clear }) => clear).length / lines.length;
}

/** Someone a blast can reach, what it takes off them, and how it throws them. */
export interface Wound {
  /** The target's id: a player's (`playerId`), or an enemy's. */
  id: number;
  /** Health, of the player's 100. */
  damage: number;
  /**
   * Metres a second it adds to their velocity: away from the blast over the floor (none from one
   * right under or over them), and up off it by `MOVEMENT.knockLift`, both as much of it as
   * reaches them. The player is thrown (`knock`), an enemy over the floor only (`throwEnemies`).
   */
  knock: Vec3;
}

export interface BlastWoundsParams {
  at: Vec3;
  blast: BlastTuning;
  /** Everyone there is to hurt, as targets. */
  targets: readonly Target[];
  /** What shields them from it. */
  blocks: readonly Box[];
}

/**
 * What a blast at `at` does to each target within its radius: takes `blastDamage` at the centre,
 * less further out (`blastShare`) to `edgeDamage` of it at the edge, measured to the nearest of
 * their box, and throws them as hard as it hurts them (`knockback` at the centre). Both are as much
 * as it sees of them (`exposureOf`): a block that hides them all shields them from both.
 */
export function blastWounds({ at, blast, targets, blocks }: BlastWoundsParams): Wound[] {
  const { blastDamage, knockback } = blast;

  return targets.flatMap((target) => {
    const reached = blastShare(length(sub(nearestIn(target, at), at)), blast);
    const exposure = reached > 0 ? exposureOf({ at, box: target, blocks }) : 0;

    if (exposure === 0) {
      return [];
    }

    const share = reached * exposure;
    const middle = middleOf(target);
    const away = unit({ x: middle.x - at.x, y: 0, z: middle.z - at.z });
    const throws = knockback * share;
    const knock = {
      x: away ? away.x * throws : 0,
      y: knockback > 0 ? MOVEMENT.knockLift * share : 0,
      z: away ? away.z * throws : 0,
    };

    return [{ id: target.id, damage: blastDamage * share, knock }];
  });
}

/** Something a blast can push: where its middle is, and how heavy it is. */
export interface Heft {
  id: number;
  at: Vec3;
  /** Kilograms. */
  mass: number;
}

/** The push a blast gives a thing: the impulse it adds, newton-seconds. */
export interface Shove {
  id: number;
  impulse: Vec3;
}

export interface BlastShovesParams {
  at: Vec3;
  blast: BlastTuning;
  /** What there is to push. */
  things: readonly Heft[];
  /** What shields them from it. */
  blocks: readonly Box[];
}

/**
 * The pushes a blast at `at` gives each thing whose middle it sees within its radius: away from
 * it (straight up from one right at it), `blastPush` at its centre falling off as its damage does
 * (`blastShare`). What it adds to a thing's speed is the impulse over its mass, so a heavy piece
 * barely moves and a light one flies, but never more at the centre than `EXPLOSION.maxThrow`.
 */
export function blastShoves({ at, blast, things, blocks }: BlastShovesParams): Shove[] {
  if (blast.blastPush <= 0) {
    return [];
  }

  return things.flatMap(({ id, at: middle, mass }) => {
    const away = sub(middle, at);
    const share = blastShare(length(away), blast);

    if (share === 0 || !clearLine(at, middle, blocks)) {
      return [];
    }

    const direction = unit(away) ?? { x: 0, y: 1, z: 0 };
    const speed = share * Math.min(blast.blastPush / mass, EXPLOSION.maxThrow);

    return [{ id, impulse: scale(direction, speed * mass) }];
  });
}

export interface BlastSafeParams {
  /** Where the blast would be. */
  at: Vec3;
  launcher: BlastTuning;
  /** Who must not be in it: the shooter's own side, the shooter included. */
  friends: readonly Box[];
}

/** Whether a blast at `at` would leave every one of `friends` outside its radius. */
export function blastSafe({ at, launcher, friends }: BlastSafeParams): boolean {
  return friends.every((box) => length(sub(nearestIn(box, at), at)) > launcher.blastRadius);
}
