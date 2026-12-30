import { describe, expect, it } from 'vitest';
import {
  type Look,
  LOOK_BEFORE,
  LOOK_FIELDS,
  sameLook,
  TONE_CURVES,
} from '@/modules/game/lib/look';

const LOOK: Look = {
  curve: 'soft',
  exposure: 1,
  environment: 0.4,
  sky: 0.4,
  sun: 2.2,
  bounce: 0.3,
  bloom: 0.5,
  bloomRadius: 0.4,
  bloomThreshold: 1.2,
  occlusion: 0.6,
  contrast: 1.1,
  saturation: 0.9,
};

describe('the look before it had a curve', () => {
  it('clips, reflects nothing, and has the two lights as strong as they were', () => {
    expect(LOOK_BEFORE).toMatchObject({
      curve: 'none',
      exposure: 1,
      environment: 0,
      sky: 1.2,
      sun: 2,
    });
  });

  it('has nothing done to the frame after: no bloom, no occlusion, the colours as they are', () => {
    expect(LOOK_BEFORE).toMatchObject({ bloom: 0, occlusion: 0, contrast: 1, saturation: 1 });
  });

  it('keeps none of a grid of light probes’ light: the shade lit as it was', () => {
    expect(LOOK_BEFORE.bounce).toBe(0);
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

    expect([...keys].sort()).toEqual([
      'bloom',
      'bloomRadius',
      'bloomThreshold',
      'bounce',
      'contrast',
      'environment',
      'exposure',
      'occlusion',
      'saturation',
      'sky',
      'sun',
    ]);
  });

  it('lets each pass of the pipeline be turned off: the bloom and the occlusion go down to 0', () => {
    const min = Object.fromEntries(LOOK_FIELDS.map((field) => [field.key, field.min]));

    expect(min).toMatchObject({ bloom: 0, occlusion: 0 });
  });

  it('can leave the colours as they are: a contrast and a saturation of 1 are on their sliders', () => {
    for (const key of ['contrast', 'saturation'] as const) {
      const field = LOOK_FIELDS.find((each) => each.key === key);

      expect(field?.min).toBeLessThan(1);
      expect(field?.max).toBeGreaterThan(1);
      expect((1 - (field?.min ?? 0)) / (field?.step ?? 1)).toBeCloseTo(
        Math.round((1 - (field?.min ?? 0)) / (field?.step ?? 1)),
      );
    }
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
      sameLook(LOOK, {
        saturation: 0.9,
        contrast: 1.1,
        occlusion: 0.6,
        bloomThreshold: 1.2,
        bloomRadius: 0.4,
        bloom: 0.5,
        bounce: 0.3,
        sun: 2.2,
        sky: 0.4,
        environment: 0.4,
        exposure: 1,
        curve: 'soft',
      }),
    ).toBe(true);
  });
});
