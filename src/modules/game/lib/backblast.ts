import type { Target } from '@/modules/game/lib/enemies';
import { blastWounds, nearestIn, type Shooter, type Wound } from '@/modules/game/lib/explosions';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import type { LauncherTuning } from '@/modules/game/lib/rockets';
import type { Shot } from '@/modules/game/lib/shooting';
import { add, dot, length, scale, sub, unit } from '@/modules/game/lib/vec3';

/**
 * A launcher's backblast, as plain data plus pure functions: as a rocket leaves the tube, the
 * motor's gas comes out of its back, a cone of fire and dust behind whoever fires it. It hurts
 * and throws whoever is in it (never the one who fired: it goes past them), the nearer the more,
 * as a blast does (`blastWounds`), and a block between shields them. Rocketeers hold their fire
 * while an ally is in it (`lib/enemies.ts`). Each is kept for a moment after, to be drawn: a puff
 * of smoke and dust behind the tube (`engine/backblasts.ts`).
 */

/** What a launcher's backblast is: how far it reaches, how wide, what it takes and throws. */
export type BackblastTuning = Pick<
  LauncherTuning,
  'backblastLength' | 'backblastAngle' | 'backblastDamage' | 'backblastThrow'
>;

export const BACKBLAST = {
  /** How long one is kept, to be drawn, seconds. Nothing in the rules reads it. */
  shown: 1.2,
} as const;

/** Where a backblast comes out, and which way it goes: what it reaches, whoever fired it. */
export interface BackblastCone {
  /** The back of the tube: where the launcher turns, over the shoulder of whoever holds it. */
  from: Vec3;
  /** Which way it goes, back along the tube: a unit vector. */
  way: Vec3;
}

/** A backblast that went off, kept to be drawn. */
export interface Backblast extends BackblastCone {
  id: number;
  /** The launcher whose it is, and who fired it. */
  weapon: string;
  by: Shooter;
  /** Metres it reaches, and degrees it opens: how far and how wide its puff spreads. */
  reach: number;
  angle: number;
  /** Seconds since it went off. */
  age: number;
}

/** The backblasts still drawn, and the id the next one gets. */
export interface Backblasts {
  going: readonly Backblast[];
  nextId: number;
}

export const NO_BACKBLASTS: Backblasts = { going: [], nextId: 1 };

export interface BackblastOfParams {
  /** The rocket's shot: from the muzzle along the tube. */
  shot: Shot;
  /** How far behind the muzzle the launcher turns: its hold's `length`. */
  back: number;
}

/** The cone of a rocket's backblast: out of the back of the tube `shot` leaves, back along it. */
export function backblastOf({ shot, back }: BackblastOfParams): BackblastCone | null {
  const along = unit(sub(shot.target, shot.origin));

  return along && { from: add(shot.origin, along, -back), way: scale(along, -1) };
}

/** Whether a launcher's backblast reaches anyone at all: it takes or throws something. */
export function backblastHurts(tuning: BackblastTuning): boolean {
  return tuning.backblastLength > 0 && (tuning.backblastDamage > 0 || tuning.backblastThrow > 0);
}

export interface InBackblastParams {
  cone: BackblastCone;
  tuning: BackblastTuning;
}

/**
 * Whether any of `box` is in the backblast: the nearest of it to where it comes out, or its
 * middle, no further than it reaches and within its angle of the way it goes. One right at the
 * back of the tube is in it.
 */
export function inBackblast(box: Box, { cone, tuning }: InBackblastParams): boolean {
  const { from, way } = cone;
  const opens = Math.cos(((tuning.backblastAngle / 2) * Math.PI) / 180);
  const middle = scale(add(box.min, box.max), 0.5);

  return [nearestIn(box, from), middle].some((point) => {
    const off = sub(point, from);
    const distance = length(off);

    return (
      distance < 1e-6 || (distance <= tuning.backblastLength && dot(off, way) >= opens * distance)
    );
  });
}

export interface BackblastWoundsParams {
  cone: BackblastCone;
  tuning: BackblastTuning;
  /** Who fired it: it goes past them. */
  by: Shooter;
  /** Everyone there is to hurt, as targets. */
  targets: readonly Target[];
  /** What shields them from it. */
  blocks: readonly Box[];
}

/**
 * What a backblast does to each target in it but the one who fired it: a blast where it comes
 * out (`blastWounds`) as far as it reaches, taking `backblastDamage` there and nothing at its end,
 * throwing them back at `backblastThrow` there, less as it hurts them less, shielded by blocks.
 */
export function backblastWounds({
  cone,
  tuning,
  by,
  targets,
  blocks,
}: BackblastWoundsParams): Wound[] {
  if (!backblastHurts(tuning)) {
    return [];
  }

  const within = targets.filter(
    (target) => target.id !== by && inBackblast(target, { cone, tuning }),
  );

  return blastWounds({
    at: cone.from,
    blast: {
      blastRadius: tuning.backblastLength,
      blastDamage: tuning.backblastDamage,
      edgeDamage: 0,
      blastPush: 0,
      knockback: tuning.backblastThrow,
    },
    targets: within,
    blocks,
  });
}

export interface AddBackblastParams {
  cone: BackblastCone;
  weapon: string;
  by: Shooter;
  reach: number;
  angle: number;
}

/** A backblast going off now, to be drawn. */
export function addBackblast(
  state: Backblasts,
  { cone, weapon, by, reach, angle }: AddBackblastParams,
): Backblasts {
  return {
    going: [...state.going, { id: state.nextId, ...cone, weapon, by, reach, angle, age: 0 }],
    nextId: state.nextId + 1,
  };
}

/** The backblasts a step older, those shown for `BACKBLAST.shown` let go. */
export function ageBackblasts(state: Backblasts, dt: number): Backblasts {
  return {
    ...state,
    going: state.going
      .map((backblast) => ({ ...backblast, age: backblast.age + dt }))
      .filter(({ age }) => age < BACKBLAST.shown),
  };
}
