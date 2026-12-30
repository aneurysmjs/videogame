import { describe, expect, it } from 'vitest';
import { type Look, LOOK_BEFORE, LOOK_FIELDS } from '@/modules/game/lib/look';
import {
  BAKED_FROM,
  bakedAlike,
  PROBE_HEADROOM,
  probeBytes,
  probeCount,
  probeLayout,
} from '@/modules/game/lib/probes';

/** A look with something in each of the numbers a grid is baked from. */
const LOOK: Look = {
  ...LOOK_BEFORE,
  curve: 'soft',
  environment: 0.4,
  sky: 0.4,
  sun: 2.2,
  bounce: 0.3,
};

describe('probeLayout', () => {
  it('covers the whole floor, from the floor up to the headroom over the tallest block', () => {
    const layout = probeLayout({ halfExtent: 30, tallest: 4, grid: { spacing: 2, rise: 2 } });

    expect(layout).toEqual({
      center: { x: 0, y: (4 + PROBE_HEADROOM) / 2, z: 0 },
      size: { x: 60, y: 4 + PROBE_HEADROOM, z: 60 },
      counts: { x: 30, y: 5, z: 30 },
    });
    // The box stands on the floor.
    expect(layout.center.y - layout.size.y / 2).toBe(0);
  });

  it('cuts it into as many cells as come nearest the spacing, along the floor and upward', () => {
    expect(
      probeLayout({ halfExtent: 30, tallest: 4, grid: { spacing: 3, rise: 3 } }).counts,
    ).toEqual({ x: 20, y: 3, z: 20 });
    // 28 m at 3 m a cell is 9.3 cells: nine of 3.1 m.
    expect(
      probeLayout({ halfExtent: 14, tallest: 3, grid: { spacing: 3, rise: 4 } }).counts,
    ).toEqual({ x: 9, y: 2, z: 9 });
  });

  it('has a probe each way at the least, however far apart the tier asks for them', () => {
    expect(
      probeLayout({ halfExtent: 1, tallest: 0, grid: { spacing: 50, rise: 50 } }).counts,
    ).toEqual({ x: 1, y: 1, z: 1 });
  });
});

describe('probeCount', () => {
  it('is the probes each way multiplied', () => {
    expect(probeCount({ x: 30, y: 5, z: 30 })).toBe(4500);
    expect(probeCount({ x: 1, y: 1, z: 1 })).toBe(1);
  });
});

describe('probeBytes', () => {
  it('is seven volumes of four floats a probe, each with a slice more at either end', () => {
    // The yard's grid at 2 m: 30 x 5 probes, 7 x 32 slices deep, as three.js's addon makes it.
    expect(probeBytes({ x: 30, y: 5, z: 30 })).toBe(30 * 5 * 224 * 16);
    expect(probeBytes({ x: 30, y: 5, z: 30 })).toBe(537_600);
    expect(probeBytes({ x: 1, y: 1, z: 1 })).toBe(7 * 3 * 16);
  });
});

describe('bakedAlike', () => {
  it('holds while the light a grid of probes is baked from stays: the two lights, the surroundings, the share', () => {
    expect(BAKED_FROM).toEqual(['sun', 'sky', 'environment', 'bounce']);
    expect(bakedAlike(LOOK, { ...LOOK })).toBe(true);
    // A slider's arithmetic noise is the same number.
    expect(bakedAlike(LOOK, { ...LOOK, sun: 0.1 + 0.2 + 1.9 })).toBe(true);
    for (const key of BAKED_FROM) {
      expect(bakedAlike(LOOK, { ...LOOK, [key]: LOOK[key] + 0.05 }), key).toBe(false);
    }
  });

  it('holds whatever the curve, the exposure and the passes do: the grid never sees them', () => {
    const laidOnAfter = LOOK_FIELDS.map(({ key }) => key).filter(
      (key) => !(BAKED_FROM as readonly string[]).includes(key),
    );

    expect(laidOnAfter).toHaveLength(LOOK_FIELDS.length - BAKED_FROM.length);
    expect(bakedAlike(LOOK, { ...LOOK, curve: 'aces' })).toBe(true);
    for (const key of laidOnAfter) {
      expect(bakedAlike(LOOK, { ...LOOK, [key]: LOOK[key] + 0.05 }), key).toBe(true);
    }
  });
});
