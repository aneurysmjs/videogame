import { blendToward } from '@/modules/game/lib/character';

/**
 * How a throw by hand is seen (drawing only), as pure functions: which moment of her throw clip
 * shows, and how much of it. The rules have the grenade leave as the trigger is let go of, so the
 * clip follows the trigger: held, she winds up and waits there; let go of, she swings from where
 * her hand passes in front of her, with the grenade already on its way.
 */

/** The clip's moments, in its own seconds (`throw.glb`, one motion for every character). */
export const THROW_LOOK = {
  /** Where the wind-up begins, and where it is held: her hand low behind her. */
  rise: 0.2,
  wound: 0.65,
  /** Her hand coming up in front of her: where the swing begins as she lets go. */
  swing: 0.8,
  /** Her arm down again: after it the clip only goes back to how it began. */
  end: 1.5,
  /** Seconds to blend into the wind-up, into the swing (a whip), and out to how she moves. */
  windIn: 0.1,
  swingIn: 0.03,
  out: 0.12,
} as const;

/** What her throw clip shows now. */
export interface ThrowPose {
  phase: 'none' | 'winding' | 'swinging';
  /** Seconds into the clip. */
  time: number;
  /** How much of it shows, 0 (none) to 1 (it alone). */
  weight: number;
}

export const NO_THROW_POSE: ThrowPose = { phase: 'none', time: THROW_LOOK.rise, weight: 0 };

export interface StepThrowPoseParams {
  /** She holds a grenade back, aiming it. */
  winding: boolean;
  /** One has just left her hand. */
  thrown: boolean;
  /** What a throw cannot go on through: she is down, or takes up another weapon. */
  stopped: boolean;
  frameTime: number;
}

/** Her throw a frame of `frameTime` seconds on. One called off blends out from where it was. */
export function stepThrowPose(
  before: ThrowPose,
  { winding, thrown, stopped, frameTime }: StepThrowPoseParams,
): ThrowPose {
  const show = (phase: ThrowPose['phase'], time: number, seconds: number): ThrowPose => ({
    phase,
    time,
    weight: blendToward({
      current: before.weight,
      target: phase === 'none' ? 0 : 1,
      frameTime,
      seconds,
    }),
  });

  if (!stopped && thrown) {
    return show('swinging', THROW_LOOK.swing, THROW_LOOK.swingIn);
  }
  if (!stopped && winding) {
    const from = before.phase === 'winding' ? before.time + frameTime : THROW_LOOK.rise;

    return show('winding', Math.min(THROW_LOOK.wound, from), THROW_LOOK.windIn);
  }
  const time = before.time + frameTime;
  if (!stopped && before.phase === 'swinging' && time < THROW_LOOK.end) {
    return show('swinging', time, THROW_LOOK.swingIn);
  }

  // A swing goes on moving as it blends out; a wind-up called off stays where it was.
  const faded = show('none', before.phase === 'winding' ? before.time : time, THROW_LOOK.out);

  return faded.weight === 0 ? NO_THROW_POSE : faded;
}
