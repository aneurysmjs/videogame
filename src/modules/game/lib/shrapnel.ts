import type { Explosion } from '@/modules/game/lib/explosions';
import { chance } from '@/modules/game/lib/hash';
import { castRay, type RayTarget } from '@/modules/game/lib/hitscan';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { SALVO } from '@/modules/game/lib/salvo';
import { SHOOTING, type Tracer } from '@/modules/game/lib/shooting';
import { add } from '@/modules/game/lib/vec3';

/**
 * What a burst throws out besides its blast, as pure functions: shrapnel, straight rays from where
 * it went off, each hurting the first person it meets. Not the pieces of what the laser cut, which
 * are the `Fragments` (`lib/fragments.ts`): shrapnel is no body and no mesh, and the physics engine
 * is never asked about it. It is the hitscan engine's (`castRay`), at once, in the burst's step.
 */

/** What makes a weapon's burst throw shrapnel, and what it does (`Tuning.shrapnels`). */
export interface ShrapnelTuning {
  /** Rays that go out, evenly every way. */
  count: number;
  /** Health one takes off whoever it meets first. */
  damage: number;
  /** Metres it goes at most. */
  range: number;
}

/** Every weapon's shrapnel, by its id: only the weapons whose burst throws some. */
export type ShrapnelTunings = Record<string, ShrapnelTuning>;

/** One piece of shrapnel: where it ended, and whom it met (`null`: a block, the floor, or no one). */
export interface ShrapnelRay {
  to: Vec3;
  target: number | null;
}

export interface SphereRaysParams {
  count: number;
  /** What the pattern's turn is rolled from: the same numbers, the same rays. */
  roll: readonly number[];
}

/**
 * `count` unit vectors spread evenly over a sphere: each a step down from the last and a golden
 * angle round (a sunflower's seeds, as a salvo's points are over their circle), the whole turned
 * about the upright by a roll, so two bursts are not the same and a game replays.
 */
export function sphereRays({ count, roll }: SphereRaysParams): Vec3[] {
  const turned = chance(roll) * 2 * Math.PI;

  return Array.from({ length: count }, (_, n): Vec3 => {
    const y = 1 - (2 * (n + 0.5)) / count;
    const out = Math.sqrt(1 - y * y);
    const angle = turned + n * SALVO.turn;

    return { x: Math.cos(angle) * out, y, z: Math.sin(angle) * out };
  });
}

export interface CastShrapnelParams {
  /** Where it went off. */
  at: Vec3;
  shrapnel: ShrapnelTuning;
  /** The game's seed, and the id of what burst. */
  roll: readonly number[];
  /** What stops it. */
  blocks: readonly Box[];
  /** Everyone it can hurt, who set it off too. */
  targets: readonly RayTarget[];
}

/** Every piece of shrapnel of a burst at `at`: out to its range, or to the first thing it meets. */
export function castShrapnel({
  at,
  shrapnel: { count, range },
  roll,
  blocks,
  targets,
}: CastShrapnelParams): ShrapnelRay[] {
  return sphereRays({ count, roll }).map((direction) => {
    const hit = castRay({ origin: at, direction, far: range, blocks, targets });

    return hit
      ? { to: hit.point, target: hit.target }
      : { to: add(at, direction, range), target: null };
  });
}

/** None to draw. */
const NO_TRACERS: readonly Tracer[] = Object.freeze([]);

/**
 * The shrapnel of `explosion` as tracers, for as long as a hitscan shot's are drawn: from where it
 * went off to where each piece ended. None from a burst without any, nor from one gone by.
 */
export function shrapnelTracers({ at, age, shrapnel }: Explosion): readonly Tracer[] {
  return shrapnel && age < SHOOTING.tracerLifetime
    ? shrapnel.map((to, id) => ({ id, from: at, to, age }))
    : NO_TRACERS;
}
