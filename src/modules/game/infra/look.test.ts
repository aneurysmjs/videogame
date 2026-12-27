import { describe, expect, it } from 'vitest';
import look from '@/modules/game/content/look.json';
import { CONTENT } from '@/modules/game/infra/content';
import { DEFAULT_LOOK, LOOK_DEFINITION } from '@/modules/game/infra/look';
import { lookDefinitionSchema, lookSchema, readLook } from '@/modules/game/infra/look.schema';
import { contentVersion } from '@/modules/game/lib/contentVersion';
import { LOOK_BEFORE, LOOK_FIELDS, TONE_CURVES } from '@/modules/game/lib/look';

describe('the shipped look', () => {
  it('is its file, parsed', () => {
    expect(LOOK_DEFINITION).toEqual(look);
    expect(DEFAULT_LOOK).toBe(LOOK_DEFINITION.look);
    expect(LOOK_DEFINITION.notes.length).toBeGreaterThan(0);
  });

  it('has every number on a step of its slider, so the editor shows it as it is', () => {
    for (const { key, step } of LOOK_FIELDS) {
      const steps = DEFAULT_LOOK[key] / step;
      expect(steps).toBeCloseTo(Math.round(steps));
    }
  });
});

describe('lookSchema', () => {
  it('takes the shipped look, and the picture as it was', () => {
    expect(lookSchema.parse(DEFAULT_LOOK)).toEqual(DEFAULT_LOOK);
    expect(lookSchema.parse(LOOK_BEFORE)).toEqual(LOOK_BEFORE);
  });

  it('takes every curve the game knows, and no other', () => {
    for (const curve of TONE_CURVES) {
      expect(lookSchema.safeParse({ ...DEFAULT_LOOK, curve }).success).toBe(true);
    }
    expect(lookSchema.safeParse({ ...DEFAULT_LOOK, curve: 'sepia' }).success).toBe(false);
  });

  it('keeps each number within its slider', () => {
    for (const { key, min, max } of LOOK_FIELDS) {
      expect(lookSchema.safeParse({ ...DEFAULT_LOOK, [key]: min }).success).toBe(true);
      expect(lookSchema.safeParse({ ...DEFAULT_LOOK, [key]: max }).success).toBe(true);
      expect(lookSchema.safeParse({ ...DEFAULT_LOOK, [key]: min - 0.01 }).success).toBe(false);
      expect(lookSchema.safeParse({ ...DEFAULT_LOOK, [key]: max + 0.01 }).success).toBe(false);
    }
  });

  it('refuses a look with a number missing, and one with a setting it does not know', () => {
    const { sun: _sun, ...withoutSun } = DEFAULT_LOOK;

    expect(lookSchema.safeParse(withoutSun).success).toBe(false);
    expect(lookSchema.safeParse({ ...DEFAULT_LOOK, vignette: 1 }).success).toBe(false);
  });

  it('holds the pipeline’s numbers as the look’s own: each is needed, like any other', () => {
    for (const key of [
      'bloom',
      'bloomRadius',
      'bloomThreshold',
      'occlusion',
      'contrast',
      'saturation',
    ] as const) {
      const { [key]: _taken, ...without } = DEFAULT_LOOK;

      expect({ key, ok: lookSchema.safeParse(without).success }).toEqual({ key, ok: false });
    }
  });
});

describe('readLook', () => {
  it('gives the file as it is when it is valid', () => {
    expect(readLook(look)).toEqual(look);
  });

  it('says what is wrong with a file that is not, naming it', () => {
    expect(() => readLook({ notes: '', look: { ...DEFAULT_LOOK, exposure: 0 } })).toThrow(
      /look\.json is not a valid look/,
    );
    expect(lookDefinitionSchema.safeParse({ look: DEFAULT_LOOK }).success).toBe(false);
  });
});

describe('the look and the content', () => {
  it('is no part of the content: a level’s content version cannot move with it', () => {
    expect(Object.keys(CONTENT)).not.toContain('look');
    expect(JSON.stringify(CONTENT)).not.toContain('"exposure"');
    // What the leaderboard versions is the content, whatever the look is.
    for (const level of CONTENT.levels) {
      expect(contentVersion(CONTENT, level.id)).toBe(contentVersion({ ...CONTENT }, level.id));
    }
  });
});
