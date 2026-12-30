import { describe, expect, it } from 'vitest';
import { GLOW, glowOf } from '@/modules/game/engine/glow';

describe('glowOf', () => {
  it('draws everything as it always was without a bloom: once as bright', () => {
    for (const kind of Object.keys(GLOW) as (keyof typeof GLOW)[]) {
      expect(glowOf(kind, false)).toBe(1);
    }
  });

  it('draws a beam and a drone’s eye past the screen’s white where a bloom spreads light', () => {
    expect(glowOf('beam', true)).toBe(GLOW.beam);
    expect(glowOf('eye', true)).toBe(GLOW.eye);
    expect(glowOf('lights', true)).toBe(GLOW.lights);
    for (const gain of Object.values(GLOW)) {
      expect(gain).toBeGreaterThan(1);
    }
  });
});
