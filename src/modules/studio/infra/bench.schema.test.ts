import { describe, expect, it } from 'vitest';
import { QUALITY_TIERS } from '@/modules/game/lib/quality';
import { SEED_MESSAGE } from '@/modules/studio/infra/arena.schema';
import {
  type BenchForm,
  benchSchema,
  RENDER_SCALE_MESSAGE,
} from '@/modules/studio/infra/bench.schema';
import { BENCH_CANVASES, BENCH_LENGTHS, BENCH_SCENES } from '@/modules/studio/lib/bench';

const FORM: BenchForm = {
  scene: 'solo',
  level: 'yard',
  canvas: '1920x1080',
  length: 'full',
  renderer: 'classic',
  tier: 'medium',
  renderScale: '',
  guestLights: false,
  viewTimes: false,
  seed: '7',
};

describe('benchSchema', () => {
  it('gives what a run is started with, the seed a number, no render scale but the tier’s own', () => {
    expect(benchSchema.parse(FORM)).toEqual({ ...FORM, seed: 7, renderScale: null });
  });

  it('takes every tier there is, and no other', () => {
    for (const tier of QUALITY_TIERS) {
      expect(benchSchema.safeParse({ ...FORM, tier }).success).toBe(true);
    }
    expect(benchSchema.safeParse({ ...FORM, tier: 'ultra' }).success).toBe(false);
  });

  it('gives a render scale typed as a number, spaces round it or not', () => {
    for (const [typed, scale] of [
      ['0.5', 0.5],
      [' 0.75 ', 0.75],
      ['1', 1],
      ['2', 2],
      ['   ', null],
    ] as const) {
      expect(benchSchema.parse({ ...FORM, renderScale: typed }).renderScale).toBe(scale);
    }
  });

  it('refuses a render scale that is no number, or one no admin may set', () => {
    for (const renderScale of ['half', '0', '0.4', '2.5', '-1', '1,5']) {
      const parsed = benchSchema.safeParse({ ...FORM, renderScale });

      expect({ renderScale, ok: parsed.success }).toEqual({ renderScale, ok: false });
      expect(parsed.error?.issues.map(({ message }) => message)).toEqual([RENDER_SCALE_MESSAGE]);
    }
  });

  it('takes every scene, canvas and length there is', () => {
    for (const scene of BENCH_SCENES) {
      expect(benchSchema.safeParse({ ...FORM, scene }).success).toBe(true);
    }
    for (const { id } of BENCH_CANVASES) {
      expect(benchSchema.safeParse({ ...FORM, canvas: id }).success).toBe(true);
    }
    for (const length of Object.keys(BENCH_LENGTHS)) {
      expect(benchSchema.safeParse({ ...FORM, length }).success).toBe(true);
    }
  });

  it('refuses a scene, a canvas or a length there is not, no level, and anything more', () => {
    for (const changed of [
      { scene: 'sixteen' },
      { canvas: '640x480' },
      { length: 'long' },
      { level: '' },
      { extra: true },
    ]) {
      expect({ changed, ok: benchSchema.safeParse({ ...FORM, ...changed }).success }).toEqual({
        changed,
        ok: false,
      });
    }
  });

  it('refuses a seed that is no seed, as the arena does', () => {
    for (const seed of ['', '0', '1.5', 'abc', '1000']) {
      const parsed = benchSchema.safeParse({ ...FORM, seed });

      expect({ seed, ok: parsed.success }).toEqual({ seed, ok: false });
      expect(parsed.error?.issues.map(({ message }) => message)).toEqual([SEED_MESSAGE]);
    }
  });
});
