import { describe, expect, it } from 'vitest';
import {
  type Aim,
  applyControls,
  CONTROLS,
  type ControlIntent,
  headingToward,
  isMoving,
} from '@/modules/game/lib/controls';
import { cameraYawBehind, wrapAngle } from '@/modules/game/lib/orbit';

const DT = 1 / 60;
const none: ControlIntent = { forward: 0, turn: 0, strafe: 0, jump: false };

/** The spawn: the camera on +z, the character facing -z, away from it. */
const START: Aim = { cameraYaw: 0, heading: Math.PI };

describe('applyControls', () => {
  it('walks forward where the camera looks', () => {
    const { move, heading } = applyControls(
      { ...none, forward: 1 },
      { aim: START, pointing: null, dt: DT },
    );

    expect(move.x).toBeCloseTo(0);
    expect(move.z).toBeCloseTo(-1);
    expect(heading).toBeCloseTo(Math.PI);
  });

  it('turns the character to what the pointer is over, standing still', () => {
    // The pointer is over something on her right (-x, facing -z): she turns to it.
    const { heading, cameraYaw, move } = applyControls(none, {
      aim: START,
      pointing: -Math.PI / 2,
      dt: DT,
    });

    expect(heading).toBe(-Math.PI / 2);
    expect(move.facing).toBe(-Math.PI / 2);
    // The pointer turns her, not the camera, and she stays where she is.
    expect(cameraYaw).toBe(START.cameraYaw);
    expect(move.x).toBe(0);
    expect(move.z).toBe(0);
  });

  it('walks where the camera looks while facing the pointer', () => {
    const forward = applyControls({ ...none, forward: 1 }, { aim: START, pointing: 2, dt: DT });
    expect(forward.heading).toBe(2);
    expect(forward.move.facing).toBe(2);
    // The camera looks down -z: that is where W goes, whatever she faces.
    expect(forward.move.x).toBeCloseTo(0);
    expect(forward.move.z).toBeCloseTo(-1);

    const strafing = applyControls({ ...none, strafe: 1 }, { aim: START, pointing: 2, dt: DT });
    expect(strafing.move.x).toBeCloseTo(1);
    expect(strafing.move.z).toBeCloseTo(0);
  });

  it('without a pointer, turns the character to face the camera once it moves', () => {
    // The mouse has turned the camera a quarter turn; the character still faces the old way.
    const aim: Aim = { cameraYaw: Math.PI / 2, heading: Math.PI };

    const standing = applyControls(none, { aim, pointing: null, dt: DT });
    expect(standing.heading).toBe(Math.PI);

    const walking = applyControls({ ...none, forward: 1 }, { aim, pointing: null, dt: DT });
    expect(cameraYawBehind(walking.heading)).toBeCloseTo(Math.PI / 2);
    // Camera on +x looks toward -x: that is where the character walks.
    expect(walking.move.x).toBeCloseTo(-1);
    expect(walking.move.z).toBeCloseTo(0);
  });

  it('walks backward slower, still facing forward', () => {
    const { move } = applyControls(
      { ...none, forward: -1 },
      { aim: START, pointing: Math.PI, dt: DT },
    );

    expect(move.z).toBeCloseTo(CONTROLS.backwardScale);
    expect(move.facing).toBeCloseTo(Math.PI);
  });

  it('turns the camera right with the turn keys, and the character with it', () => {
    let aim = START;
    for (let i = 0; i < 30; i++) {
      const result = applyControls({ ...none, turn: 1 }, { aim, pointing: null, dt: DT });
      aim = result;
      expect(result.move.x).toBeCloseTo(0);
      expect(result.move.z).toBeCloseTo(0);
    }

    // Half a second at turnSpeed, clockwise seen from above (like moving the mouse right).
    expect(wrapAngle(aim.cameraYaw - START.cameraYaw)).toBeCloseTo(-CONTROLS.turnSpeed * 0.5);
    expect(cameraYawBehind(aim.heading)).toBeCloseTo(aim.cameraYaw);

    // Facing -z, turning right swings the walk toward +x.
    const walking = applyControls({ ...none, forward: 1 }, { aim, pointing: null, dt: DT });
    expect(walking.move.x).toBeGreaterThan(0);
  });

  it('strafes to the right of the camera', () => {
    const { move } = applyControls({ ...none, strafe: 1 }, { aim: START, pointing: null, dt: DT });

    // Looking down -z, right is +x.
    expect(move.x).toBeCloseTo(1);
    expect(move.z).toBeCloseTo(0);
  });

  it('passes the jump through without turning the character', () => {
    const aim: Aim = { cameraYaw: 1, heading: Math.PI };
    const result = applyControls({ ...none, jump: true }, { aim, pointing: null, dt: DT });

    expect(result.move.jump).toBe(true);
    expect(result.heading).toBe(Math.PI);
  });
});

describe('headingToward', () => {
  const her = { x: 2, y: 0, z: 3 };

  it.each([
    ['ahead (+z)', { x: 2, y: 0, z: 8 }, 0],
    ['to the left (+x)', { x: 7, y: 4, z: 3 }, Math.PI / 2],
    ['behind (-z)', { x: 2, y: -1, z: -5 }, Math.PI],
    ['to the right (-x)', { x: -9, y: 0, z: 3 }, -Math.PI / 2],
  ])('faces a point %s over the floor, whatever its height', (_, point, heading) => {
    expect(headingToward(her, point)).toBeCloseTo(heading);
  });

  it('gives no heading for a point almost straight above or below her', () => {
    const under = { x: her.x + CONTROLS.nearestPoint * 0.9, y: -20, z: her.z };
    const just = { x: her.x + CONTROLS.nearestPoint * 1.1, y: -20, z: her.z };

    expect(headingToward(her, under)).toBeNull();
    expect(headingToward(her, just)).toBeCloseTo(Math.PI / 2);
  });
});

describe('isMoving', () => {
  it('is true for any held movement key, not for a jump alone', () => {
    expect(isMoving(none)).toBe(false);
    expect(isMoving({ ...none, jump: true })).toBe(false);
    expect(isMoving({ ...none, turn: -1 })).toBe(true);
  });
});
