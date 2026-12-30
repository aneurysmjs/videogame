import { describe, expect, it } from 'vitest';
import {
  defaultQualityTier,
  isLightingAsAsked,
  isShippedQuality,
  LIGHTS_AS_EVER,
  lightingOf,
  MAX_PIXEL_RATIO,
  parseQualityTier,
  parseRenderScale,
  pixelRatioOf,
  QUALITIES,
  QUALITY_TIERS,
  qualityOf,
  RENDER_SCALE,
  SHADOWS_AS_EVER,
} from '@/modules/game/lib/quality';

describe('the tiers', () => {
  it('are three, from the least of the picture to the most', () => {
    expect(QUALITY_TIERS).toEqual(['low', 'medium', 'high']);
  });

  it('each names itself, and is drawn at the pixel ratio a game always drew at', () => {
    for (const tier of QUALITY_TIERS) {
      expect(QUALITIES[tier].tier).toBe(tier);
      expect(QUALITIES[tier].renderScale).toBe(1);
    }
  });

  it('low is what a phone was given: no shadows, her beam’s light alone, today’s renderer, no pipeline', () => {
    expect(QUALITIES.low).toEqual({
      tier: 'low',
      renderScale: 1,
      shadows: false,
      sun: SHADOWS_AS_EVER,
      lights: { size: 1, beams: 1, flames: 0, blasts: 0 },
      probes: null,
      classicOnly: true,
      passes: null,
    });
  });

  it('medium is the picture a game always had: its shadows, its four lights, no grid, no pipeline', () => {
    expect(QUALITIES.medium).toEqual({
      tier: 'medium',
      renderScale: 1,
      shadows: true,
      sun: { mapSize: 2048, fitted: false },
      lights: { size: 4, beams: 1, flames: 1, blasts: 2 },
      probes: null,
      classicOnly: false,
      passes: null,
    });
    expect(QUALITIES.medium.sun).toBe(SHADOWS_AS_EVER);
    expect(QUALITIES.medium.lights).toBe(LIGHTS_AS_EVER);
  });

  it('high alone has the pipeline, with everything medium draws', () => {
    const { passes, sun, lights, probes, ...rest } = QUALITIES.high;
    const { sun: _sun, lights: _lights, probes: _probes, ...medium } = QUALITIES.medium;

    expect(rest).toEqual({ ...medium, tier: 'high', passes: undefined });
    expect(passes).not.toBeNull();
    expect(QUALITY_TIERS.filter((tier) => QUALITIES[tier].passes !== null)).toEqual(['high']);
    // Its shadows from a map half as fine again a side, fitted to the level; medium's four lights.
    expect(sun).toEqual({ mapSize: 3072, fitted: true });
    expect(lights).toBe(LIGHTS_AS_EVER);
    expect(probes).not.toBeNull();
  });

  it('high alone has a grid of light probes, 3 m apart across and up', () => {
    expect(QUALITIES.high.probes).toEqual({ spacing: 3, rise: 3 });
    expect(QUALITY_TIERS.filter((tier) => QUALITIES[tier].probes !== null)).toEqual(['high']);
  });

  it('never asks for more lights of a kind than its pool has', () => {
    for (const tier of QUALITY_TIERS) {
      const { size, beams, flames, blasts } = QUALITIES[tier].lights;

      expect(Math.max(beams, flames, blasts), tier).toBeLessThanOrEqual(size);
    }
  });

  it('high blooms, smooths its edges and grades; its ambient occlusion is left out', () => {
    expect(QUALITIES.high.passes).toEqual({
      bloom: true,
      occlusion: false,
      antialiasing: true,
      grading: true,
    });
  });
});

describe('defaultQualityTier', () => {
  it('is low where the main pointer is a finger, medium everywhere else: never high', () => {
    expect(defaultQualityTier(true)).toBe('low');
    expect(defaultQualityTier(false)).toBe('medium');
  });
});

describe('parseQualityTier', () => {
  it('takes each tier as it is, whatever the fallback', () => {
    for (const tier of QUALITY_TIERS) {
      expect(parseQualityTier(tier, 'low')).toBe(tier);
      expect(parseQualityTier(tier, 'medium')).toBe(tier);
    }
  });

  it('gives the fallback for anything that is no tier', () => {
    for (const value of [null, undefined, '', 'ultra', 'HIGH', ' high', 2, true, {}, ['high']]) {
      expect({ value, tier: parseQualityTier(value, 'medium') }).toEqual({
        value,
        tier: 'medium',
      });
      expect(parseQualityTier(value, 'low')).toBe('low');
    }
  });
});

describe('pixelRatioOf', () => {
  it('is the device’s own up to 2 at a scale of 1: what a game always drew at', () => {
    expect(pixelRatioOf(1, 1)).toBe(1);
    expect(pixelRatioOf(1.5, 1)).toBe(1.5);
    expect(pixelRatioOf(2, 1)).toBe(2);
    expect(pixelRatioOf(3, 1)).toBe(MAX_PIXEL_RATIO);
  });

  it('multiplies it by the render scale', () => {
    expect(pixelRatioOf(2, 0.5)).toBe(1);
    expect(pixelRatioOf(2, 0.75)).toBe(1.5);
    expect(pixelRatioOf(1, 0.5)).toBe(0.5);
    expect(pixelRatioOf(1, 1.5)).toBe(1.5);
    // A phone's 3 is 2 before the scale, not after.
    expect(pixelRatioOf(3, 0.5)).toBe(1);
  });

  it('never gives more than 2, whatever the scale', () => {
    expect(pixelRatioOf(2, 1.5)).toBe(MAX_PIXEL_RATIO);
    expect(pixelRatioOf(1, RENDER_SCALE.max)).toBe(MAX_PIXEL_RATIO);
    expect(pixelRatioOf(1.5, RENDER_SCALE.max)).toBe(MAX_PIXEL_RATIO);
  });
});

describe('parseRenderScale', () => {
  it('takes a number an admin may set, as a number or as it was kept', () => {
    expect(parseRenderScale(0.75)).toBe(0.75);
    expect(parseRenderScale('0.75')).toBe(0.75);
    expect(parseRenderScale(' 1.25 ')).toBe(1.25);
    expect(parseRenderScale(RENDER_SCALE.min)).toBe(RENDER_SCALE.min);
    expect(parseRenderScale(RENDER_SCALE.max)).toBe(RENDER_SCALE.max);
  });

  it('gives none for anything else: nothing kept, no number, one out of range', () => {
    for (const value of [
      null,
      undefined,
      '',
      '   ',
      'half',
      Number.NaN,
      Number.POSITIVE_INFINITY,
      0,
      RENDER_SCALE.min - 0.01,
      RENDER_SCALE.max + 0.01,
      '-1',
      true,
      {},
    ]) {
      expect({ value, scale: parseRenderScale(value) }).toEqual({ value, scale: null });
    }
  });
});

describe('qualityOf', () => {
  it('is the tier as it ships with no scale set, or its own: the very object', () => {
    for (const tier of QUALITY_TIERS) {
      expect(qualityOf(tier)).toBe(QUALITIES[tier]);
      expect(qualityOf(tier, null)).toBe(QUALITIES[tier]);
      expect(qualityOf(tier, 1)).toBe(QUALITIES[tier]);
    }
  });

  it('is the tier at the scale an admin set, nothing else of it changed', () => {
    expect(qualityOf('high', 0.75)).toEqual({ ...QUALITIES.high, renderScale: 0.75 });
    expect(qualityOf('low', 0.5)).toEqual({ ...QUALITIES.low, renderScale: 0.5 });
    // The tier as it ships is left as it was.
    expect(QUALITIES.high.renderScale).toBe(1);
  });
});

describe('isShippedQuality', () => {
  it('holds for each tier as it ships, in whatever object', () => {
    for (const tier of QUALITY_TIERS) {
      expect(isShippedQuality(QUALITIES[tier])).toBe(true);
      expect(isShippedQuality(structuredClone(QUALITIES[tier]))).toBe(true);
    }
  });

  it('fails for a tier anything was changed of: its scale, a pass, its shadows', () => {
    const { passes } = QUALITIES.high;

    expect(isShippedQuality(qualityOf('medium', 0.75))).toBe(false);
    expect(
      isShippedQuality({ ...QUALITIES.high, passes: passes && { ...passes, bloom: false } }),
    ).toBe(false);
    expect(isShippedQuality({ ...QUALITIES.high, passes: null })).toBe(false);
    expect(isShippedQuality({ ...QUALITIES.medium, shadows: false })).toBe(false);
    expect(isShippedQuality({ ...QUALITIES.low, lights: LIGHTS_AS_EVER })).toBe(false);
    expect(
      isShippedQuality({ ...QUALITIES.medium, sun: { ...SHADOWS_AS_EVER, mapSize: 4096 } }),
    ).toBe(false);
    // The same asked for in other objects is still the tier.
    expect(
      isShippedQuality({
        ...QUALITIES.medium,
        sun: { ...SHADOWS_AS_EVER },
        lights: { ...LIGHTS_AS_EVER },
      }),
    ).toBe(true);
    expect(isShippedQuality({ ...QUALITIES.low, classicOnly: false })).toBe(false);
    expect(isShippedQuality({ ...QUALITIES.high, probes: null })).toBe(false);
    expect(isShippedQuality({ ...QUALITIES.high, probes: { spacing: 2, rise: 3 } })).toBe(false);
    expect(isShippedQuality({ ...QUALITIES.high, probes: { spacing: 3, rise: 3 } })).toBe(true);
  });
});

describe('lightingOf', () => {
  /** A tier that asks for more of both than a game always had. */
  const more = {
    ...QUALITIES.medium,
    sun: { mapSize: 4096, fitted: true },
    lights: { size: 16, beams: 2, flames: 6, blasts: 8 },
  };

  it('is what the tier asks for on today’s renderer', () => {
    expect(lightingOf(QUALITIES.medium, false)).toEqual({
      sun: SHADOWS_AS_EVER,
      lights: LIGHTS_AS_EVER,
      probes: null,
    });
    expect(lightingOf(more, false)).toEqual({ sun: more.sun, lights: more.lights, probes: null });
    expect(lightingOf(QUALITIES.high, false).probes).toBe(QUALITIES.high.probes);
  });

  it('has no shadows where the tier draws none, and still its lights', () => {
    expect(lightingOf(QUALITIES.low, false)).toEqual({
      sun: null,
      lights: QUALITIES.low.lights,
      probes: null,
    });
  });

  it('keeps the shadows and the lights a game always had on three.js’s new renderer', () => {
    expect(lightingOf(more, true)).toEqual({
      sun: SHADOWS_AS_EVER,
      lights: LIGHTS_AS_EVER,
      probes: null,
    });
    expect(lightingOf(QUALITIES.medium, true)).toEqual(lightingOf(QUALITIES.medium, false));
    // Nor a grid of light probes: it was built for today's renderer alone.
    expect(lightingOf(QUALITIES.high, true).probes).toBeNull();
    // Never more of a kind than the tier asks for.
    expect(lightingOf({ ...more, lights: QUALITIES.low.lights }, true).lights).toEqual(
      QUALITIES.low.lights,
    );
  });
});

describe('isLightingAsAsked', () => {
  const more = { ...QUALITIES.medium, sun: { mapSize: 4096, fitted: true } };

  it('holds wherever the tier’s own is drawn', () => {
    for (const tier of QUALITY_TIERS) {
      expect(isLightingAsAsked(QUALITIES[tier], lightingOf(QUALITIES[tier], false)), tier).toBe(
        true,
      );
    }
    expect(isLightingAsAsked(QUALITIES.medium, lightingOf(QUALITIES.medium, true))).toBe(true);
  });

  it('fails where the renderer kept what a game always had in place of the tier’s', () => {
    expect(isLightingAsAsked(more, lightingOf(more, true))).toBe(false);
    expect(isLightingAsAsked(QUALITIES.high, lightingOf(QUALITIES.high, true))).toBe(false);
  });

  it('fails where the device could not hold the tier’s grid of light probes', () => {
    const lighting = lightingOf(QUALITIES.high, false);

    expect(isLightingAsAsked(QUALITIES.high, { ...lighting, probes: null })).toBe(false);
  });
});
