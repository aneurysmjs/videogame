import { describe, expect, it } from 'vitest';
import {
  characterDefinitionSchema,
  enemyDefinitionSchema,
  weaponDefinitionSchema,
} from '@/modules/game/infra/content.schema';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import type { TuningField } from '@/modules/game/lib/tuning';
import { weaponOf } from '@/modules/game/lib/weaponRegistry';
import { fitSchemaFor } from '@/modules/studio/infra/fit.schema';
import {
  fitDefinition,
  type FitDefinition,
  fitFields,
  type FitKind,
  type FitValues,
  fitValuesOf,
  fitWeapon,
  isCharacter,
  ownHeldOf,
} from '@/modules/studio/lib/fit';

const CLIPS = ['Idle', 'Walking', 'Running'];
const WEAPONS = TEST_CONTENT.weapons;
/** What the form is checked against: the model's clips, and the weapons there are. */
const CHOICES = { clips: CLIPS, weapons: WEAPONS.map(({ id }) => id) };

const [HER] = TEST_CONTENT.characters;

const SUBJECTS: [FitKind, FitDefinition][] = [
  ['character', HER],
  ['enemy', TEST_CONTENT.enemies[0]],
];

const wire = { character: characterDefinitionSchema, enemy: enemyDefinitionSchema };

type Group = 'look' | 'hold' | 'weapon' | 'ownHold';

/** `values` with every row of every group at one end of its range. */
function atEnds(values: FitValues, kind: FitKind, end: 'min' | 'max'): FitValues {
  const fields = fitFields(kind);
  const ends = (group: Group) =>
    Object.fromEntries(fields[group].map((field: TuningField) => [field.key, field[end]]));

  return {
    ...values,
    look: { ...values.look, ...ends('look') },
    hold: { ...values.hold, ...ends('hold') },
    weapon: { ...values.weapon, ...ends('weapon') },
    ...(values.ownHold && {
      ownHold: { ...values.ownHold, ...ends('ownHold') },
    }),
  };
}

describe('fitSchemaFor', () => {
  it.each(SUBJECTS)(
    'gives, for a %s, what its definition’s own schema takes, at either end of every row',
    (kind, definition) => {
      const schema = fitSchemaFor(kind, CHOICES);
      const values = fitValuesOf(definition, kind, WEAPONS);

      for (const end of ['min', 'max'] as const) {
        const form = { ...atEnds(values, kind, end), clips: { ...values.clips, walk: 'Walking' } };
        const parsed = schema.parse(form);
        const fitted = fitDefinition(definition, parsed);
        const weapon = weaponOf(WEAPONS, parsed.weapon.id);

        expect(() => wire[kind].parse(fitted)).not.toThrow();
        expect(fitted.clips).toEqual({ walk: 'Walking' });
        // Her own-held weapon's hold too, at the end of its rows.
        const own = ownHeldOf(definition);
        expect(isCharacter(fitted) && own !== undefined && fitted.holds?.[own]?.side).toBe(
          kind === 'character' && fitFields(kind).ownHold[0][end],
        );
        // And the weapon's, by its own schema.
        expect(() => weaponDefinitionSchema.parse(fitWeapon(weapon, parsed.weapon))).not.toThrow();
      }
    },
  );

  it('refuses a number beyond its row', () => {
    const schema = fitSchemaFor('character', CHOICES);
    const values = fitValuesOf(HER, 'character', WEAPONS);
    const [muzzle] = fitFields('character').weapon.filter(({ key }) => key === 'muzzle');

    expect(schema.safeParse(values).success).toBe(true);
    expect(
      schema.safeParse({
        ...values,
        weapon: { ...values.weapon, muzzle: muzzle.max + muzzle.step },
      }).success,
    ).toBe(false);
  });

  it('takes a hold of its own for a weapon from a character only', () => {
    const player = fitValuesOf(HER, 'character', WEAPONS);
    const enemy = fitValuesOf(TEST_CONTENT.enemies[0], 'enemy', WEAPONS);

    expect(player.ownHold).toBeDefined();
    expect(fitSchemaFor('character', CHOICES).safeParse(player).success).toBe(true);
    expect(
      fitSchemaFor('enemy', CHOICES).safeParse({ ...enemy, ownHold: player.ownHold }).success,
    ).toBe(false);
  });

  it('takes a weapon there is, and nothing else', () => {
    const schema = fitSchemaFor('enemy', CHOICES);
    const values = fitValuesOf(TEST_CONTENT.enemies[0], 'enemy', WEAPONS);
    const carrying = (id: string) => ({ ...values, weapon: { ...values.weapon, id } });

    expect(schema.safeParse(carrying(WEAPONS[1].id)).success).toBe(true);
    expect(schema.safeParse(carrying('bow')).success).toBe(false);
  });

  it('takes a clip of the model or none, and nothing else', () => {
    const schema = fitSchemaFor('enemy', CHOICES);
    const values = fitValuesOf(TEST_CONTENT.enemies[0], 'enemy', WEAPONS);
    const withWalk = (walk: string) => ({ ...values, clips: { ...values.clips, walk } });

    expect(schema.safeParse(withWalk('Running')).success).toBe(true);
    expect(schema.safeParse(withWalk('')).success).toBe(true);
    expect(schema.safeParse(withWalk('Groovy_Walk')).success).toBe(false);
  });
});
