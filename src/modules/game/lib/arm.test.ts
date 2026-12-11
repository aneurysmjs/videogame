import { describe, expect, it } from 'vitest';
import { bendArm } from '@/modules/game/lib/arm';
import { length, sub } from '@/modules/game/lib/vec3';

const shoulder = { x: 0.2, y: 1.4, z: 0 };
const arm = { shoulder, upper: 0.25, lower: 0.2, pole: { x: 0, y: -1, z: 0 } };

describe('bendArm', () => {
  it('puts the wrist where it is asked, both parts of the arm their own length', () => {
    const wrist = { x: 0.1, y: 1.3, z: 0.3 };
    const bent = bendArm({ ...arm, wrist });

    expect(length(sub(bent.elbow, shoulder))).toBeCloseTo(0.25);
    expect(length(sub(bent.wrist, bent.elbow))).toBeCloseTo(0.2);
    expect(bent.wrist.x).toBeCloseTo(wrist.x);
    expect(bent.wrist.y).toBeCloseTo(wrist.y);
    expect(bent.wrist.z).toBeCloseTo(wrist.z);
  });

  it('points the elbow the way it is told', () => {
    const wrist = { x: 0.2, y: 1.4, z: 0.3 };

    expect(bendArm({ ...arm, wrist }).elbow.y).toBeLessThan(1.4);
    expect(bendArm({ ...arm, wrist, pole: { x: 0, y: 1, z: 0 } }).elbow.y).toBeGreaterThan(1.4);
    expect(bendArm({ ...arm, wrist, pole: { x: 1, y: 0, z: 0 } }).elbow.x).toBeGreaterThan(0.2);
  });

  it('reaches toward a wrist too far away, all but straight', () => {
    const bent = bendArm({ ...arm, wrist: { x: 0.2, y: 1.4, z: 3 } });

    expect(bent.wrist.z).toBeCloseTo(0.45, 2);
    expect(bent.wrist.z).toBeLessThan(0.45);
    expect(length(sub(bent.elbow, shoulder))).toBeCloseTo(0.25);
    expect(length(sub(bent.wrist, bent.elbow))).toBeCloseTo(0.2);
  });

  it('folds as far as it can for a wrist too close, or right on the shoulder', () => {
    for (const wrist of [{ x: 0.2, y: 1.4, z: 0.01 }, shoulder]) {
      const bent = bendArm({ ...arm, wrist });

      expect(length(sub(bent.wrist, shoulder))).toBeCloseTo(0.05, 2);
      expect(length(sub(bent.elbow, shoulder))).toBeCloseTo(0.25);
      expect(length(sub(bent.wrist, bent.elbow))).toBeCloseTo(0.2);
    }
  });

  it('still bends when the elbow is told to point along the arm', () => {
    const bent = bendArm({ ...arm, wrist: { x: 0.2, y: 1.4, z: 0.3 }, pole: { x: 0, y: 0, z: 1 } });

    expect(length(sub(bent.elbow, shoulder))).toBeCloseTo(0.25);
    expect(length(sub(bent.wrist, bent.elbow))).toBeCloseTo(0.2);
  });
});
