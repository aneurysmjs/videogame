import { describe, expect, it } from 'vitest';
import {
  type Aim,
  applyControls,
  CONTROLS,
  type ControlIntent,
  isMoving,
} from '@/modules/game/lib/controls';
import { cameraYawBehind, wrapAngle } from '@/modules/game/lib/orbit';

const DT = 1 / 60;
const none: ControlIntent = { forward: 0, turn: 0, strafe: 0, jump: false };

/** The spawn: the camera on +z, the character facing -z, away from it. */
const START: Aim = { cameraYaw: 0, heading: Math.PI };

describe('applyControls', () => {
  it('walks forward where the camera looks', () => {
    const { move, heading } = applyControls({ ...none, forward: 1 }, START, DT);

    expect(move.x).toBeCloseTo(0);
    expect(move.z).toBeCloseTo(-1);
    expect(heading).toBeCloseTo(Math.PI);
  });

  it('turns the character to face the camera once it moves', () => {
    // The mouse has turned the camera a quarter turn; the character still faces the old way.
    const aim: Aim = { cameraYaw: Math.PI / 2, heading: Math.PI };

    const standing = applyControls(none, aim, DT);
    expect(standing.heading).toBe(Math.PI);

    const walking = applyControls({ ...none, forward: 1 }, aim, DT);
    expect(cameraYawBehind(walking.heading)).toBeCloseTo(Math.PI / 2);
    // Camera on +x looks toward -x: that is where the character walks.
    expect(walking.move.x).toBeCloseTo(-1);
    expect(walking.move.z).toBeCloseTo(0);
  });

  it('walks backward slower, still facing forward', () => {
    const { move } = applyControls({ ...none, forward: -1 }, START, DT);

    expect(move.z).toBeCloseTo(CONTROLS.backwardScale);
    expect(move.facing).toBeCloseTo(Math.PI);
  });

  it('turns the camera right with the turn keys, and the character with it', () => {
    let aim = START;
    for (let i = 0; i < 30; i++) {
      const result = applyControls({ ...none, turn: 1 }, aim, DT);
      aim = result;
      expect(result.move.x).toBeCloseTo(0);
      expect(result.move.z).toBeCloseTo(0);
    }

    // Half a second at turnSpeed, clockwise seen from above (like moving the mouse right).
    expect(wrapAngle(aim.cameraYaw - START.cameraYaw)).toBeCloseTo(-CONTROLS.turnSpeed * 0.5);
    expect(cameraYawBehind(aim.heading)).toBeCloseTo(aim.cameraYaw);

    // Facing -z, turning right swings the walk toward +x.
    expect(applyControls({ ...none, forward: 1 }, aim, DT).move.x).toBeGreaterThan(0);
  });

  it('strafes to the right of the camera', () => {
    const { move } = applyControls({ ...none, strafe: 1 }, START, DT);

    // Looking down -z, right is +x.
    expect(move.x).toBeCloseTo(1);
    expect(move.z).toBeCloseTo(0);
  });

  it('passes the jump through without turning the character', () => {
    const aim: Aim = { cameraYaw: 1, heading: Math.PI };
    const result = applyControls({ ...none, jump: true }, aim, DT);

    expect(result.move.jump).toBe(true);
    expect(result.heading).toBe(Math.PI);
  });
});

describe('isMoving', () => {
  it('is true for any held movement key, not for a jump alone', () => {
    expect(isMoving(none)).toBe(false);
    expect(isMoving({ ...none, jump: true })).toBe(false);
    expect(isMoving({ ...none, turn: -1 })).toBe(true);
  });
});
