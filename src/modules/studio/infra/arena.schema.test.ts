import { describe, expect, it } from 'vitest';
import { studioT } from '@/modules/studio/hooks/useStudioTranslation';
import {
  type ArenaForm,
  arenaSchema,
  MAX_SEED,
  MIN_SEED,
  SEED_MESSAGE,
  seedSchema,
} from '@/modules/studio/infra/arena.schema';

const FORM: ArenaForm = {
  character: 'player',
  type: 'enemyType1',
  level: 'arena',
  count: 3,
  mode: 'fighting',
  untouchable: true,
  drones: false,
  squad: ['sentinel', 'sentinel'],
  speed: 0.25,
  seed: '42',
  debug: false,
};

describe('seedSchema', () => {
  it('reads a whole number as typed', () => {
    expect(seedSchema.parse('42')).toBe(42);
    expect(seedSchema.parse(' 7 ')).toBe(7);
    expect(seedSchema.parse(String(MIN_SEED))).toBe(MIN_SEED);
    expect(seedSchema.parse(String(MAX_SEED))).toBe(MAX_SEED);
  });

  it('refuses anything else, an empty field included', () => {
    for (const typed of ['', '0', '-1', '1.5', 'abc', '1e3', String(MAX_SEED + 1), '2730478945']) {
      const parsed = seedSchema.safeParse(typed);

      expect({ typed, ok: parsed.success }).toEqual({ typed, ok: false });
      expect(parsed.error?.issues.map(({ message }) => message)).toEqual([SEED_MESSAGE]);
    }
  });

  it('says so in words, the range filled in', () => {
    expect(studioT('en')(SEED_MESSAGE, { min: MIN_SEED, max: MAX_SEED })).toBe(
      `A seed is a whole number from ${MIN_SEED} to ${MAX_SEED}.`,
    );
  });
});

describe('arenaSchema', () => {
  it('gives what the arena runs with, the seed a number', () => {
    expect(arenaSchema.parse(FORM)).toEqual({ ...FORM, seed: 42 });
  });

  it('refuses a count, a speed or a mode the arena does not have, and no character', () => {
    for (const changed of [
      { count: 0 },
      { count: 2.5 },
      { level: '' },
      { speed: 0.3 },
      { mode: 'sleeping' },
      { type: '' },
      { character: '' },
    ]) {
      expect({ changed, ok: arenaSchema.safeParse({ ...FORM, ...changed }).success }).toEqual({
        changed,
        ok: false,
      });
    }
  });
});
