import type { Vec3 } from '@/modules/game/lib/level';
import { add, cross, dot, length, sub, unit } from '@/modules/game/lib/vec3';

/**
 * An arm as two rigid lengths: shoulder to elbow, elbow to wrist. Where the elbow goes for the
 * hand to be somewhere is plain geometry (two-bone inverse kinematics), so it is worked out here,
 * on plain points, and the engine turns the bones to match (`engine/hold.ts`).
 */

/** The three bones of an arm, shoulder outward. */
export type ArmBone = 'upper' | 'fore' | 'hand';

export const ARM_BONES: readonly ArmBone[] = ['upper', 'fore', 'hand'];

/** How each is recognised: as Mixamo and Meshy.ai name them (`mixamorig:RightForeArm`). */
export const ARM_BONE_NAMES: Record<ArmBone, string> = {
  upper: 'Arm',
  fore: 'ForeArm',
  hand: 'Hand',
};

/** Whether `name` is that bone of that side's arm. */
export function isArmBone(name: string, bone: ArmBone, side: 'Left' | 'Right'): boolean {
  return new RegExp(`${side}${ARM_BONE_NAMES[bone]}$`, 'i').test(name);
}

/** An arm to bend: its shoulder, where its wrist should be, and how long its two parts are. */
export interface Reach {
  shoulder: Vec3;
  wrist: Vec3;
  /** Shoulder to elbow, and elbow to wrist. */
  upper: number;
  lower: number;
  /**
   * The way the elbow should point, roughly: of all the places it could be (a circle round the
   * line from shoulder to wrist), the one furthest that way.
   */
  pole: Vec3;
}

/** How nearly straight an arm may be pulled (a share of its full length): never locked. */
const STRAIGHT = 0.999;

/** Any direction square to `axis` (length 1). */
function squareTo(axis: Vec3): Vec3 {
  const across = Math.abs(axis.y) < 0.9 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };

  return unit(cross(axis, across)) ?? { x: 1, y: 0, z: 0 };
}

/** A bent arm: where its elbow goes, and where its wrist ends up. */
export interface BentArm {
  elbow: Vec3;
  wrist: Vec3;
}

/**
 * Bend an arm so its wrist is where it should be: where its elbow goes. A wrist too far to reach
 * is reached toward, the arm all but straight, and one too close (nearer than the two parts
 * differ in length) is as close as the arm folds; `wrist` is where it ends up, the same point
 * when it could be reached.
 */
export function bendArm({ shoulder, wrist, upper, lower, pole }: Reach): BentArm {
  const toWrist = sub(wrist, shoulder);
  const along = unit(toWrist) ?? unit(pole) ?? { x: 0, y: 0, z: 1 };
  const nearest = Math.abs(upper - lower) + 1e-4;
  const furthest = (upper + lower) * STRAIGHT;
  const distance = Math.max(nearest, Math.min(furthest, length(toWrist)));

  // The triangle shoulder, elbow, wrist: how far along the line the elbow is, and how far off it.
  const cos = Math.max(
    -1,
    Math.min(1, (upper * upper + distance * distance - lower * lower) / (2 * upper * distance)),
  );
  const off = upper * Math.sqrt(1 - cos * cos);
  const side = unit(pole) ?? { x: 0, y: -1, z: 0 };
  const outward = unit(add(side, along, -dot(side, along))) ?? squareTo(along);

  return {
    elbow: add(add(shoulder, along, upper * cos), outward, off),
    wrist: add(shoulder, along, distance),
  };
}
