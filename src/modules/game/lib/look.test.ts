import { describe, expect, it } from 'vitest';
import {
  type Look,
  LOOK_BEFORE,
  LOOK_FIELDS,
  sameLook,
  TONE_CURVES,
} from '@/modules/game/lib/look';

const LOOK: Look = { curve: 'soft', exposure: 1, environment: 0.4, sky: 0.4, sun: 2.2 };

describe('the look before it had a curve', () => {
  it('clips, reflects nothing, and has the two lights as strong as they were', () => {
    expect(LOOK_BEFORE).toEqual({ curve: 'none', exposure: 1, environment: 0, sky: 1.2, sun: 2 });
  });

  it('is a look the editor could make: every number within its slider, on a step of it', () => {
    for (const { key, min, max, step } of LOOK_FIELDS) {
      expect(LOOK_BEFORE[key]).toBeGreaterThanOrEqual(min);
      expect(LOOK_BEFORE[key]).toBeLessThanOrEqual(max);
      const steps = LOOK_BEFORE[key] / step;
      expect(steps).toBeCloseTo(Math.round(steps));
    }
    expect(TONE_CURVES).toContain(LOOK_BEFORE.curve);
  });
});

describe('LOOK_FIELDS', () => {
  it('has a row for each of the look’s numbers, and none twice', () => {
    const keys = LOOK_FIELDS.map(({ key }) => key);

    expect([...keys].sort()).toEqual(['environment', 'exposure', 'sky', 'sun']);
  });

  it('lets the surroundings and each light be turned off, and never the exposure', () => {
    const min = Object.fromEntries(LOOK_FIELDS.map((field) => [field.key, field.min]));

    expect(min).toMatchObject({ environment: 0, sky: 0, sun: 0 });
    expect(min.exposure).toBeGreaterThan(0);
  });
});

describe('sameLook', () => {
  it('holds for two looks of the same curve and numbers, whatever objects they are', () => {
    expect(sameLook(LOOK, { ...LOOK })).toBe(true);
  });

  it('fails on another curve, and on any one number', () => {
    expect(sameLook(LOOK, { ...LOOK, curve: 'aces' })).toBe(false);
    for (const { key, step } of LOOK_FIELDS) {
      expect(sameLook(LOOK, { ...LOOK, [key]: LOOK[key] + step })).toBe(false);
    }
  });

  it('takes a slider’s arithmetic noise for the same number, and its keys in any order', () => {
    expect(sameLook(LOOK, { ...LOOK, sun: 0.1 + 0.2 + 1.9 })).toBe(true);
    expect(
      sameLook(LOOK, { sun: 2.2, sky: 0.4, environment: 0.4, exposure: 1, curve: 'soft' }),
    ).toBe(true);
  });
});
