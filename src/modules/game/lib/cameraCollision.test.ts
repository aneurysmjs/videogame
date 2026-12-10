import { describe, expect, it } from 'vitest';
import {
  approachDistance,
  CAMERA_COLLISION,
  characterOpacity,
  clearDistance,
} from '@/modules/game/lib/cameraCollision';
import type { Box } from '@/modules/game/lib/level';

const origin = { x: 0, y: 1, z: 0 };
const towardPlusZ = { x: 0, y: 0, z: 1 };
const wall: Box = { min: { x: -2, y: 0, z: 4 }, max: { x: 2, y: 3, z: 5 } };

describe('clearDistance', () => {
  it('keeps the wanted distance when nothing is in the way', () => {
    expect(clearDistance({ focus: origin, direction: towardPlusZ, wanted: 9, boxes: [] })).toBe(9);
    expect(clearDistance({ focus: origin, direction: towardPlusZ, wanted: 3, boxes: [wall] })).toBe(
      3,
    );
  });

  it('stops in front of a block between the character and the camera', () => {
    expect(
      clearDistance({ focus: origin, direction: towardPlusZ, wanted: 9, boxes: [wall] }),
    ).toBeCloseTo(4 - CAMERA_COLLISION.padding);
  });

  it('never comes closer than the minimum', () => {
    const close: Box = { min: { x: -2, y: 0, z: 0.5 }, max: { x: 2, y: 3, z: 1 } };

    expect(
      clearDistance({ focus: origin, direction: towardPlusZ, wanted: 9, boxes: [close] }),
    ).toBe(CAMERA_COLLISION.minDistance);
  });

  it('uses the nearest of several blocks', () => {
    const nearer: Box = { min: { x: -2, y: 0, z: 2 }, max: { x: 2, y: 3, z: 2.5 } };

    expect(
      clearDistance({ focus: origin, direction: towardPlusZ, wanted: 9, boxes: [wall, nearer] }),
    ).toBeCloseTo(2 - CAMERA_COLLISION.padding);
  });
});

describe('approachDistance', () => {
  it('pulls in at once', () => {
    expect(approachDistance(9, 3, 1 / 60)).toBe(3);
  });

  it('eases back out without overshooting', () => {
    const next = approachDistance(3, 9, 1 / 60);

    expect(next).toBeGreaterThan(3);
    expect(next).toBeLessThan(9);

    let distance = 3;
    for (let i = 0; i < 300; i++) {
      distance = approachDistance(distance, 9, 1 / 60);
    }
    expect(distance).toBeCloseTo(9);
  });
});

describe('characterOpacity', () => {
  it('is solid at normal range and fades out as the camera closes in', () => {
    expect(characterOpacity(9)).toBe(1);
    expect(characterOpacity(CAMERA_COLLISION.fadeStart)).toBe(1);
    expect(
      characterOpacity((CAMERA_COLLISION.fadeStart + CAMERA_COLLISION.fadeEnd) / 2),
    ).toBeCloseTo(0.5);
    expect(characterOpacity(CAMERA_COLLISION.fadeEnd)).toBe(0);
    expect(characterOpacity(CAMERA_COLLISION.minDistance)).toBe(0);
  });
});
