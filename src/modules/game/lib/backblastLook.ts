import { BACKBLAST } from '@/modules/game/lib/backblast';
import type { BlastPuff } from '@/modules/game/lib/explosionLook';
import { chance } from '@/modules/game/lib/hash';
import type { Vec3 } from '@/modules/game/lib/level';
import { add, cross, scale, unit } from '@/modules/game/lib/vec3';

/**
 * How a backblast is drawn, as pure functions of its id and age: a flash at the back of the tube,
 * and puffs of fire, smoke and dust thrown back along its cone, fast, then lingering, rising and
 * thinning out. What is drawn is worked out every frame from the state (`lib/backblast.ts`), so
 * two frames of the same moment draw the same puffs.
 */
export const BACKBLAST_LOOK = {
  /** Puffs a backblast throws back. */
  count: 12,
  /** How far each goes, of its reach, and how far off its middle, of the half of its angle. */
  out: { min: 0.3, max: 1 },
  off: 0.85,
  /** Seconds a puff takes to be thrown out as far as it goes: the gas leaves fast. */
  spreads: 0.3,
  /** Up to how many seconds sooner than its backblast is let go (`BACKBLAST.shown`) one is gone. */
  early: 0.45,
  /** Across, of its reach: as it leaves the tube, of what it grows to, and what it grows to. */
  start: 0.3,
  size: { min: 0.3, max: 0.5 },
  /** How solid each is at most, and how much it rises as it lingers, of its reach. */
  opacity: 0.55,
  rise: 0.2,
  /** Seconds a puff is drawn as fire, cooling to smoke. */
  hot: 0.2,
  /** The flash at the back of the tube: seconds, across of its reach, and how far back. */
  flash: { lasts: 0.1, size: 0.6, back: 0.15 },
} as const;

/** A backblast at one moment, as it is drawn. */
export interface BackblastLook {
  flash: BlastPuff | null;
  puffs: BlastPuff[];
}

export interface BackblastLookParams {
  /** The backblast's id: what is rolled for it. */
  id: number;
  /** Seconds since it went off. */
  age: number;
  /** Where it comes out, and which way it goes (a unit vector). */
  from: Vec3;
  way: Vec3;
  /** Metres it reaches, and degrees it opens. */
  reach: number;
  angle: number;
  /** How high the ground is under it: no puff is drawn into it. */
  ground: number;
}

/** Which roll a number is: each part of a puff rolls its own. */
const ROLL = { off: 1, round: 2, out: 3, early: 4, size: 5 } as const;

/** Fast at first, slowing to a stop at 1. */
function easeOut(t: number): number {
  const left = 1 - Math.min(1, Math.max(0, t));

  return 1 - left * left;
}

/** Two ways square to `way` and to each other: what a puff is spread across. */
function across(way: Vec3): [Vec3, Vec3] {
  const side =
    unit(cross(way, { x: 0, y: 1, z: 0 })) ?? unit(cross(way, { x: 1, y: 0, z: 0 })) ?? way;

  return [side, cross(side, way)];
}

/** Each puff's way: within its share of the cone's half angle, round its middle as rolled. */
function puffWays({ id, way, angle }: BackblastLookParams): Vec3[] {
  const [side, top] = across(way);
  const half = ((angle / 2) * Math.PI) / 180;

  return Array.from({ length: BACKBLAST_LOOK.count }, (_, n) => {
    const off = half * BACKBLAST_LOOK.off * Math.sqrt(chance([id, n, ROLL.off]));
    const round = 2 * Math.PI * chance([id, n, ROLL.round]);
    const sideways = add(scale(side, Math.cos(round)), top, Math.sin(round));

    return add(scale(way, Math.cos(off)), sideways, Math.sin(off));
  });
}

/** The backblast `params` is at its age: nothing once it has faded, nor if it reaches nowhere. */
export function backblastLook(params: BackblastLookParams): BackblastLook {
  const { id, age, from, way, reach, ground } = params;
  const look = BACKBLAST_LOOK;
  if (reach <= 0 || age < 0) {
    return { flash: null, puffs: [] };
  }

  const flash: BlastPuff | null =
    age < look.flash.lasts
      ? {
          at: add(from, way, reach * look.flash.back),
          size: reach * look.flash.size * (0.6 + (0.4 * age) / look.flash.lasts),
          opacity: 1 - age / look.flash.lasts,
          heat: 1,
        }
      : null;

  const puffs: BlastPuff[] = [];
  puffWays(params).forEach((goes, n) => {
    const life = BACKBLAST.shown - look.early * chance([id, n, ROLL.early]);
    if (age >= life) {
      return;
    }

    const t = age / life;
    const out = look.out.min + (look.out.max - look.out.min) * chance([id, n, ROLL.out]);
    const grown = look.size.min + (look.size.max - look.size.min) * chance([id, n, ROLL.size]);
    const size = reach * grown * (look.start + (1 - look.start) * easeOut(t));
    const at = add(from, goes, reach * out * easeOut(age / look.spreads));
    puffs.push({
      at: { ...at, y: Math.max(ground + size / 4, at.y + reach * look.rise * easeOut(t)) },
      size,
      opacity: look.opacity * Math.min(1, age / 0.04) * (1 - t) ** 1.2,
      heat: Math.max(0, 1 - age / look.hot),
    });
  });

  return { flash, puffs };
}
