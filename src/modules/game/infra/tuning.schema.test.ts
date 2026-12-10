import { describe, expect, it } from 'vitest';
import { parseSavedTuning, tuningSchema } from '@/modules/game/infra/tuning.schema';
import { DEFAULT_TUNING, formatSetting, TUNING_FIELDS } from '@/modules/game/lib/tuning';

describe('tuningSchema', () => {
  it('accepts the defaults', () => {
    expect(tuningSchema.parse(DEFAULT_TUNING)).toEqual(DEFAULT_TUNING);
  });

  it('has a slider for every setting, each default inside its range and on its step', () => {
    for (const group of ['character', 'drones', 'enemies'] as const) {
      const defaults = DEFAULT_TUNING[group] as unknown as Record<string, number>;
      const keys = TUNING_FIELDS[group].map((field) => field.key);
      const offRange = TUNING_FIELDS[group]
        .filter((field) => {
          const value = defaults[field.key];
          const steps = (value - field.min) / field.step;
          return (
            value < field.min || value > field.max || Math.abs(steps - Math.round(steps)) > 1e-9
          );
        })
        .map((field) => `${group}.${field.key}`);

      expect([...keys].sort()).toEqual(Object.keys(defaults).sort());
      expect(offRange).toEqual([]);
    }
  });

  it('rejects a value outside its range', () => {
    const tooMany = { ...DEFAULT_TUNING, drones: { ...DEFAULT_TUNING.drones, count: 13 } };
    const tooSmall = { ...DEFAULT_TUNING, drones: { ...DEFAULT_TUNING.drones, orbitSize: 0.5 } };

    expect(tuningSchema.safeParse(tooMany).success).toBe(false);
    expect(tuningSchema.safeParse(tooSmall).success).toBe(false);
  });

  it('wants whole numbers where only whole numbers make sense', () => {
    const half = { ...DEFAULT_TUNING, enemies: { ...DEFAULT_TUNING.enemies, maxHealth: 2.5 } };

    expect(tuningSchema.safeParse(half).success).toBe(false);
  });

  it('rejects a tuning with a setting missing', () => {
    const { range: _range, ...drones } = DEFAULT_TUNING.drones;

    expect(tuningSchema.safeParse({ ...DEFAULT_TUNING, drones }).success).toBe(false);
  });
});

describe('formatSetting', () => {
  const field = (step: number, unit: string) => ({
    key: 'x',
    label: 'X',
    hint: '',
    min: 0,
    max: 10,
    step,
    unit,
  });

  it('shows as many decimals as the step has, then the unit', () => {
    expect(formatSetting(field(0.1, 's'), 2.4)).toBe('2.4 s');
    expect(formatSetting(field(0.05, 's'), 0.6)).toBe('0.60 s');
    expect(formatSetting(field(1, ''), 4)).toBe('4');
  });
});

describe('parseSavedTuning', () => {
  const saved = (value: unknown) => JSON.stringify(value);

  it('gives back a saved tuning as it was', () => {
    const tuning = {
      character: { ...DEFAULT_TUNING.character, speed: 3.5, turn: 180 },
      drones: { ...DEFAULT_TUNING.drones, count: 9, orbitSpeed: 2.5 },
      enemies: { ...DEFAULT_TUNING.enemies, boltDamage: 25 },
    };

    expect(parseSavedTuning(saved(tuning))).toEqual(tuning);
  });

  it('gives the defaults with nothing saved, or something that is not a tuning', () => {
    for (const raw of [
      undefined,
      '',
      'not json',
      'null',
      '42',
      saved(['a']),
      saved({ drones: 1 }),
    ]) {
      expect(parseSavedTuning(raw)).toEqual(DEFAULT_TUNING);
    }
  });

  it('keeps every valid setting and puts only a bad one back to its default', () => {
    const raw = saved({
      drones: { ...DEFAULT_TUNING.drones, count: 99, range: 20, orbitSize: 'big' },
      enemies: { ...DEFAULT_TUNING.enemies, maxHealth: 2.5, chaseSpeed: 5 },
    });
    const tuning = parseSavedTuning(raw);

    expect(tuning.drones).toEqual({ ...DEFAULT_TUNING.drones, range: 20 });
    expect(tuning.enemies).toEqual({ ...DEFAULT_TUNING.enemies, chaseSpeed: 5 });
  });

  it('fills in a setting saved before it existed, and drops one that no longer does', () => {
    const { volleyGap: _gap, ...older } = DEFAULT_TUNING.drones;
    const tuning = parseSavedTuning(
      saved({ drones: { ...older, count: 6, retired: 3 }, enemies: DEFAULT_TUNING.enemies }),
    );

    expect(tuning.drones).toEqual({ ...DEFAULT_TUNING.drones, count: 6 });
    // Saved before the character had settings at all.
    expect(tuning.character).toEqual(DEFAULT_TUNING.character);
    expect(tuningSchema.safeParse(tuning).success).toBe(true);
  });
});
