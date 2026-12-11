import { describe, expect, it } from 'vitest';
import { enemyDefinitionSchema, playerDefinitionSchema } from '@/modules/game/infra/content.schema';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import type { TuningField } from '@/modules/game/lib/tuning';
import { fitSchemaFor } from '@/modules/workbench/infra/fit.schema';
import {
  type CharacterDefinition,
  fitDefinition,
  fitFields,
  type FitKind,
  type FitValues,
  fitValuesOf,
} from '@/modules/workbench/lib/fit';

const CLIPS = ['Idle', 'Walking', 'Running'];

const SUBJECTS: [FitKind, CharacterDefinition][] = [
  ['player', TEST_CONTENT.player],
  ['enemy', TEST_CONTENT.enemies[0]],
];

const wire = { player: playerDefinitionSchema, enemy: enemyDefinitionSchema };

type Group = 'look' | 'hold' | 'weapon';

/** `values` with every row of every group at one end of its range. */
function atEnds(values: FitValues, kind: FitKind, end: 'min' | 'max'): FitValues {
  const fields = fitFields(kind);
  const set = (group: Group) => ({
    ...values[group],
    ...Object.fromEntries(fields[group].map((field: TuningField) => [field.key, field[end]])),
  });

  return {
    ...values,
    look: set('look'),
    hold: set('hold') as FitValues['hold'],
    weapon: set('weapon') as FitValues['weapon'],
  };
}

describe('fitSchemaFor', () => {
  it.each(SUBJECTS)(
    'gives, for a %s, what its definition’s own schema takes, at either end of every row',
    (kind, definition) => {
      const schema = fitSchemaFor(kind, CLIPS);
      const values = fitValuesOf(definition, kind);

      for (const end of ['min', 'max'] as const) {
        const form = { ...atEnds(values, kind, end), clips: { ...values.clips, walk: 'Walking' } };
        const fitted = fitDefinition(definition, schema.parse(form));

        expect(() => wire[kind].parse(fitted)).not.toThrow();
        expect(fitted.clips).toEqual({ walk: 'Walking' });
      }
    },
  );

  it('refuses a number beyond its row', () => {
    const schema = fitSchemaFor('player', CLIPS);
    const values = fitValuesOf(TEST_CONTENT.player, 'player');
    const [length] = fitFields('player').hold.filter(({ key }) => key === 'length');

    expect(schema.safeParse(values).success).toBe(true);
    expect(
      schema.safeParse({ ...values, hold: { ...values.hold, length: length.max + length.step } })
        .success,
    ).toBe(false);
  });

  it('takes a clip of the model or none, and nothing else', () => {
    const schema = fitSchemaFor('enemy', CLIPS);
    const values = fitValuesOf(TEST_CONTENT.enemies[0], 'enemy');
    const withWalk = (walk: string) => ({ ...values, clips: { ...values.clips, walk } });

    expect(schema.safeParse(withWalk('Running')).success).toBe(true);
    expect(schema.safeParse(withWalk('')).success).toBe(true);
    expect(schema.safeParse(withWalk('Groovy_Walk')).success).toBe(false);
  });
});
