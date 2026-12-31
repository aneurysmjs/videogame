import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createThrowClip } from '@/modules/game/engine/throwClip';

const turned = (angle: number) =>
  new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), angle);

/** Hips with an arm and a leg on them, and a clip that turns both by a radian over a second. */
function build() {
  const bone = (name: string) => Object.assign(new THREE.Bone(), { name });
  const [hips, arm, leg] = ['Hips', 'RightArm', 'RightUpLeg'].map(bone);
  hips.add(arm, leg);
  const turning = (name: string) =>
    new THREE.QuaternionKeyframeTrack(
      `${name}.quaternion`,
      [0, 1],
      [...turned(0).toArray(), ...turned(1).toArray()],
    );
  const clip = new THREE.AnimationClip('throw', 1, [
    turning('RightArm'),
    turning('RightUpLeg'),
    new THREE.VectorKeyframeTrack('Hips.position', [0, 1], [0, 1, 0, 0, 0.5, 0]),
    // A bone this body has not: nothing to turn.
    turning('Tail'),
  ]);
  hips.position.set(0, 1, 0);

  return { hips, arm, leg, over: createThrowClip(clip, hips) };
}

describe('createThrowClip', () => {
  it('poses her whole body as the clip has it at that moment, when it shows alone', () => {
    const { hips, arm, leg, over } = build();
    over.sync({ time: 0.5, upper: 1, lower: 1 });

    expect(arm.quaternion.angleTo(turned(0.5))).toBeCloseTo(0, 3);
    expect(leg.quaternion.angleTo(turned(0.5))).toBeCloseTo(0, 3);
    expect(hips.position.y).toBeCloseTo(0.75);
  });

  it('leaves her hips and her legs to how she moves, thrown on the run', () => {
    const { hips, arm, leg, over } = build();
    over.sync({ time: 1, upper: 1, lower: 0 });

    expect(arm.quaternion.angleTo(turned(1))).toBeCloseTo(0, 3);
    expect(leg.quaternion.angleTo(turned(0))).toBeCloseTo(0, 3);
    expect(hips.position.y).toBe(1);
  });

  it('shows as much of it as it is given, over a bone held still too, and lets go of it', () => {
    const { arm, over } = build();
    // Nothing else writes the bone between frames, as the mixer does not for one that holds still.
    for (let frame = 0; frame < 5; frame++) {
      over.sync({ time: 1, upper: 0.5, lower: 0 });
      expect(arm.quaternion.angleTo(turned(0.5))).toBeCloseTo(0, 3);
    }

    over.sync({ time: 1, upper: 0, lower: 0 });
    expect(arm.quaternion.angleTo(turned(0))).toBeCloseTo(0, 3);
  });
});
