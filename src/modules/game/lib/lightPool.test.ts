import { describe, expect, it } from 'vitest';
import {
  type LightBudget,
  type LightKind,
  type LightSource,
  pickLights,
  shownFrom,
} from '@/modules/game/lib/lightPool';

/** The medium tier's lights as they always were: her beam's, one flame's, two blasts'. */
const AS_EVER: LightBudget = { size: 4, beams: 1, flames: 1, blasts: 2 };
/** A pool any kind may fill. */
const SHARED: LightBudget = { size: 4, beams: 4, flames: 4, blasts: 4 };
const EYE = { x: 0, y: 1.6, z: 0 };

interface SourceParams {
  kind: LightKind;
  age?: number;
  intensity?: number;
  /** Metres in front of the eye. */
  ahead?: number;
  reach?: number;
}

function source({
  kind,
  age = 0,
  intensity = 10,
  ahead = 2,
  reach = 6,
}: SourceParams): LightSource {
  return { kind, at: { x: EYE.x, y: EYE.y, z: EYE.z - ahead }, intensity, reach, age };
}

describe('shownFrom', () => {
  it('is the strength of a light within its own reach, wherever it is there', () => {
    expect(shownFrom(source({ kind: 'blast', intensity: 80, ahead: 0, reach: 12 }), EYE)).toBe(80);
    expect(shownFrom(source({ kind: 'blast', intensity: 80, ahead: 12, reach: 12 }), EYE)).toBe(80);
  });

  it('falls off by the square of the distance past its reach', () => {
    const near = shownFrom(source({ kind: 'flame', intensity: 30, ahead: 7, reach: 7 }), EYE);
    const far = shownFrom(source({ kind: 'flame', intensity: 30, ahead: 14, reach: 7 }), EYE);

    expect(far).toBeCloseTo(near / 4);
  });

  it('is nothing for a light of no strength, and never divides by a reach of 0', () => {
    expect(shownFrom(source({ kind: 'beam', intensity: 0 }), EYE)).toBe(0);
    expect(Number.isFinite(shownFrom(source({ kind: 'beam', reach: 0 }), EYE))).toBe(true);
  });
});

describe('pickLights', () => {
  it('lights nothing when nothing throws light', () => {
    expect(pickLights([], { budget: AS_EVER, eye: EYE })).toEqual([]);
    expect(
      pickLights([source({ kind: 'blast', intensity: 0 })], { budget: AS_EVER, eye: EYE }),
    ).toEqual([]);
  });

  it('lights beams, then flames, then blasts, whatever order they come in', () => {
    const sources = [
      source({ kind: 'blast' }),
      source({ kind: 'flame' }),
      source({ kind: 'beam' }),
    ];

    expect(pickLights(sources, { budget: AS_EVER, eye: EYE })).toEqual([2, 1, 0]);
  });

  it('gives each kind its own lights, the newest first: two blasts, one flame, one beam', () => {
    const sources = [
      source({ kind: 'blast', age: 0.3 }),
      source({ kind: 'blast', age: 0.1 }),
      source({ kind: 'blast', age: 0.2 }),
      source({ kind: 'flame', age: 9 }),
      source({ kind: 'flame', age: 4 }),
      source({ kind: 'beam' }),
      source({ kind: 'beam' }),
    ];

    expect(pickLights(sources, { budget: AS_EVER, eye: EYE })).toEqual([5, 4, 1, 2]);
  });

  it('keeps two of one age in the order they were given', () => {
    const sources = [
      source({ kind: 'blast', age: 0.2 }),
      source({ kind: 'blast', age: 0.2 }),
      source({ kind: 'blast', age: 0.2 }),
    ];

    expect(pickLights(sources, { budget: AS_EVER, eye: EYE })).toEqual([0, 1]);
  });

  it('a kind with no share throws no light: a low tier lights her beam alone', () => {
    const low: LightBudget = { size: 1, beams: 1, flames: 0, blasts: 0 };
    const sources = [
      source({ kind: 'blast' }),
      source({ kind: 'flame' }),
      source({ kind: 'beam' }),
    ];

    expect(pickLights(sources, { budget: low, eye: EYE })).toEqual([2]);
    expect(pickLights(sources, { budget: { ...low, size: 0, beams: 0 }, eye: EYE })).toEqual([]);
  });

  it('never leaves a kind out for another where the shares add up to the pool', () => {
    // Four blasts far brighter than the flame and the beam: each kind still has its own.
    const sources = [
      ...[0.1, 0.2, 0.3, 0.4].map((age) => source({ kind: 'blast', age, intensity: 80 })),
      source({ kind: 'flame', intensity: 1, ahead: 40 }),
      source({ kind: 'beam', intensity: 1, ahead: 40 }),
    ];

    expect(pickLights(sources, { budget: AS_EVER, eye: EYE })).toEqual([5, 4, 0, 1]);
  });

  describe('with more sources than the pool has lights', () => {
    it('leaves out what shows least from the eye, and keeps the order of the rest', () => {
      const sources = [
        source({ kind: 'blast', age: 0.1, intensity: 80, ahead: 50 }),
        source({ kind: 'blast', age: 0.2, intensity: 80, ahead: 3 }),
        source({ kind: 'flame', intensity: 30, ahead: 2 }),
        source({ kind: 'beam', intensity: 9, ahead: 2 }),
        source({ kind: 'beam', intensity: 9, ahead: 4 }),
      ];

      // The blast across the yard shows least: 80 a long way past its reach.
      expect(pickLights(sources, { budget: SHARED, eye: EYE })).toEqual([3, 4, 2, 1]);
    });

    it('of two that show alike leaves out the later', () => {
      const sources = [0, 1, 2, 3, 4].map(() => source({ kind: 'beam' }));

      expect(pickLights(sources, { budget: SHARED, eye: EYE })).toEqual([0, 1, 2, 3]);
    });

    it('lights no more than the pool has, and no more of a kind than its share', () => {
      const sources = Array.from({ length: 40 }, (_, n) =>
        source({ kind: (['beam', 'flame', 'blast'] as const)[n % 3], age: n, ahead: 1 + n }),
      );
      const budget: LightBudget = { size: 16, beams: 16, flames: 3, blasts: 16 };
      const lit = pickLights(sources, { budget, eye: EYE });

      expect(lit).toHaveLength(16);
      expect(new Set(lit).size).toBe(16);
      expect(lit.filter((index) => sources[index].kind === 'flame').length).toBeLessThanOrEqual(3);
    });
  });

  it('does not change what it is given', () => {
    const sources = [source({ kind: 'blast', age: 2 }), source({ kind: 'blast', age: 1 })];
    const before = JSON.stringify(sources);
    pickLights(sources, { budget: SHARED, eye: EYE });

    expect(JSON.stringify(sources)).toBe(before);
  });
});
