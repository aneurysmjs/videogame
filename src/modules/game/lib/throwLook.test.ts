import { describe, expect, it } from 'vitest';
import {
  NO_THROW_POSE,
  stepThrowPose,
  type StepThrowPoseParams,
  THROW_LOOK,
  type ThrowPose,
} from '@/modules/game/lib/throwLook';

const FRAME = 1 / 60;
const HELD: StepThrowPoseParams = {
  winding: true,
  thrown: false,
  stopped: false,
  frameTime: FRAME,
};
const LET_GO: StepThrowPoseParams = { ...HELD, winding: false, thrown: true };
const NOTHING: StepThrowPoseParams = { ...HELD, winding: false };

/** `pose` after `seconds` of `params`. */
function after(pose: ThrowPose, params: StepThrowPoseParams, seconds: number): ThrowPose {
  let now = pose;
  for (let frame = 0; frame < Math.round(seconds / FRAME); frame++) {
    now = stepThrowPose(now, params);
  }

  return now;
}

describe('stepThrowPose', () => {
  it('shows nothing of the clip until she holds one back', () => {
    expect(after(NO_THROW_POSE, NOTHING, 1)).toEqual(NO_THROW_POSE);
  });

  it('winds up while she holds it, and waits there however long', () => {
    const early = after(NO_THROW_POSE, HELD, 0.1);
    expect(early.time).toBeGreaterThan(THROW_LOOK.rise);
    expect(early.time).toBeLessThan(THROW_LOOK.wound);

    expect(after(early, HELD, 5)).toEqual({ phase: 'winding', time: THROW_LOOK.wound, weight: 1 });
  });

  it('swings as she lets go, then gives her back to how she moves', () => {
    const thrown = stepThrowPose(after(NO_THROW_POSE, HELD, 1), LET_GO);
    expect(thrown).toMatchObject({ phase: 'swinging', time: THROW_LOOK.swing, weight: 1 });

    const down = after(thrown, NOTHING, THROW_LOOK.end - THROW_LOOK.swing - 2 * FRAME);
    expect(down).toMatchObject({ phase: 'swinging', weight: 1 });
    expect(after(down, NOTHING, 2)).toEqual(NO_THROW_POSE);
  });

  it('swings within a few frames for one thrown with a tap, never wound up', () => {
    const thrown = after(stepThrowPose(NO_THROW_POSE, LET_GO), NOTHING, 0.1);

    expect(thrown.phase).toBe('swinging');
    expect(thrown.weight).toBeGreaterThan(0.95);
  });

  it('blends out from where it was when called off, with no swing', () => {
    const off = stepThrowPose(after(NO_THROW_POSE, HELD, 1), NOTHING);

    expect(off).toMatchObject({ phase: 'none', time: THROW_LOOK.wound });
    expect(off.weight).toBeLessThan(1);
    expect(after(off, NOTHING, 2)).toEqual(NO_THROW_POSE);
  });

  it('goes on through nothing once she is down or takes up another weapon', () => {
    const thrown = stepThrowPose(NO_THROW_POSE, LET_GO);

    for (const params of [NOTHING, HELD, LET_GO]) {
      expect(stepThrowPose(thrown, { ...params, stopped: true }).phase).toBe('none');
    }
  });
});
