import { PHYSICS } from '@/modules/game/lib/bodies';
import type { Target } from '@/modules/game/lib/enemies';
import type { GrenadeDefinition } from '@/modules/game/lib/grenades';
import type { Vec3 } from '@/modules/game/lib/level';
import type { PlayerState } from '@/modules/game/lib/physics';
import type { Targeting } from '@/modules/game/lib/salvo';
import type { Trigger } from '@/modules/game/lib/shooting';
import type { StepScene } from '@/modules/game/lib/step/parts/scene';
import {
  cookedShare,
  landingOf,
  lofted,
  stepThrow,
  throwFrom,
  type ThrowTuning,
  throwVelocity,
} from '@/modules/game/lib/throw';
import type { Hold } from '@/modules/game/lib/weapon';

/**
 * The grenade she throws by hand, in a step (`lib/step/parts/weapon.ts`, part 4): what the trigger
 * makes of it (`lib/throw.ts`), and the throw she would make now, worked out anew each step she
 * aims, so it follows her as she moves and turns.
 */

export interface StepHerThrowParams {
  scene: StepScene;
  /** Her, as the step has moved her. */
  player: PlayerState;
  /** How she throws it, what it is, and how she holds it. */
  tuning: ThrowTuning;
  grenade: GrenadeDefinition;
  hold: Hold;
  /** Seconds she had held it as the step began (`WeaponState.charge`). */
  held: number | null;
  /** Released while she is down. */
  trigger: Trigger;
  /** Her weapon may fire now (`canFire`). */
  able: boolean;
  /** The enemies up, as they stand now: what its arc may meet. */
  targets: readonly Target[];
}

/** A grenade leaving her hand. */
export interface Thrown {
  from: Vec3;
  velocity: Vec3;
  /** Seconds left on its fuse. */
  fuse: number;
}

/** Her throw after a step. */
export interface HerThrow {
  /** Seconds she has held it, aiming; `null`: she aims none. */
  held: number | null;
  /** The grenade that leaves her hand in this step. */
  thrown: Thrown | null;
  /** Where it burst in her hand in this step, cooked too long. */
  burst: Vec3 | null;
  /** The arc of the throw she would make now, while she aims. */
  targeting: Targeting | null;
  /** What her hand is held toward, while she aims and as she throws. */
  aim: Vec3 | null;
}

/** She aims none, and throws none. */
const NOTHING: HerThrow = { held: null, thrown: null, burst: null, targeting: null, aim: null };

/** Her throw in a step: none before the physics engine is in, which flies the grenade. */
export function stepHerThrow({
  scene,
  player,
  tuning,
  grenade: { weapon, speed, grenade },
  hold,
  held,
  trigger,
  able,
  targets,
}: StepHerThrowParams): HerThrow {
  const { setup, input, dt, bodies } = scene;
  const { level } = setup;
  const { fuse, radius, inherit } = grenade;
  const { cook, loft } = tuning;
  const step = stepThrow(held, { cook, fuse, trigger, able: able && !!bodies, dt });
  if (step.held === null && step.thrown === null && !step.bursts) {
    return NOTHING;
  }

  const direction = lofted(input.aim.direction, loft);
  const { from, aim } = throwFrom({
    feet: player.position,
    hold,
    direction,
    radius,
    blocks: level.blocks,
  });
  const velocity = throwVelocity({ direction, speed, going: player.velocity, inherit });
  if (step.thrown !== null) {
    return { ...NOTHING, thrown: { from, velocity, fuse: step.thrown }, aim };
  }
  if (step.held === null) {
    return { ...NOTHING, burst: from };
  }

  const gravity = PHYSICS.gravity * grenade.gravityScale;
  const { points, seconds } = landingOf({
    from,
    velocity,
    gravity,
    radius,
    seconds: cook ? fuse - step.held : fuse,
    level,
    targets,
  });

  return {
    ...NOTHING,
    held: step.held,
    aim,
    targeting: {
      weapon,
      // Where it first lands, and no circle there: it is thrown at no more than that point.
      center: points[points.length - 1],
      radius: 0,
      charge: cookedShare(step.held, { cook, fuse }),
      lob: { from, velocity, gravity, seconds },
    },
  };
}
