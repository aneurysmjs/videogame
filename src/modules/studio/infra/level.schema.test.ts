import { describe, expect, it } from 'vitest';
import { levelDefinitionSchema } from '@/modules/game/infra/content.schema';
import { TEST_LEVEL_DEFINITION } from '@/modules/game/lib/fixtures';
import { BLOCK_KINDS } from '@/modules/game/lib/level';
import { STUDIO_MESSAGES } from '@/modules/studio/hooks/useStudioTranslation';
import {
  blockFormOf,
  blockFormSchema,
  LEVEL_FIELDS,
  LEVEL_MESSAGES,
  levelFormSchema,
  lookOfForm,
  newLevelSchemaFor,
} from '@/modules/studio/infra/level.schema';
import { lookOf, newLevel, resizeFloor, restyleBlock } from '@/modules/studio/lib/levelEditor';

const LEVEL = TEST_LEVEL_DEFINITION;
const { size, height } = LEVEL_FIELDS;

describe('the Level tab’s forms', () => {
  it('give levels the content’s schema takes, at both ends of every row', () => {
    for (const halfExtent of [size.min, size.max]) {
      const form = levelFormSchema.parse({ name: 'Edge', halfExtent });
      const level = resizeFloor({ ...LEVEL, name: form.name }, form.halfExtent);
      expect(levelDefinitionSchema.safeParse(level).success, `${halfExtent}`).toBe(true);
    }
    for (const kind of BLOCK_KINDS) {
      for (const value of [height.min, height.max]) {
        const form = blockFormSchema.parse({ kind, prop: '', height: value });
        const level = restyleBlock(LEVEL, { index: 0, look: lookOfForm(form) });
        expect(levelDefinitionSchema.safeParse(level).success, `${kind} ${value}`).toBe(true);
      }
    }
  });

  it('hold a block as its form shows it and back: no prop is an empty choice', () => {
    const look = lookOf(LEVEL.blocks[0]);

    expect(blockFormOf(look).prop).toBe('');
    expect(lookOfForm(blockFormOf(look))).toEqual(look);
    expect(lookOfForm({ ...blockFormOf(look), prop: 'crate' }).prop).toBe('crate');
  });

  it('refuse a floor out of range and a name too long or empty', () => {
    expect(levelFormSchema.safeParse({ name: 'x', halfExtent: size.min - 1 }).success).toBe(false);
    expect(levelFormSchema.safeParse({ name: 'x', halfExtent: size.max + 1 }).success).toBe(false);
    for (const name of ['', '   ', 'x'.repeat(41)]) {
      expect(levelFormSchema.safeParse({ name, halfExtent: 10 }).error?.issues[0].message).toBe(
        LEVEL_MESSAGES.name,
      );
    }
  });

  it('take a new level’s file name only if it can be a file and is not one already', () => {
    const schema = newLevelSchemaFor(['yard']);
    const refusal = (id: string) => schema.safeParse({ id, name: 'New' }).error?.issues[0].message;

    expect(refusal('Big Yard')).toBe(LEVEL_MESSAGES.id);
    expect(refusal('../yard')).toBe(LEVEL_MESSAGES.id);
    expect(refusal('yard')).toBe(LEVEL_MESSAGES.taken);

    const made = newLevel(schema.parse({ id: ' docks ', name: 'Docks' }));
    expect(made.id).toBe('docks');
    expect(levelDefinitionSchema.safeParse(made).success).toBe(true);
  });
});

describe('LEVEL_FIELDS', () => {
  // The locale files' own test holds Spanish and Russian to English's keys.
  it.each(Object.values(LEVEL_FIELDS))(
    "$key has its label and hint in the studio's text",
    (row) => {
      const english: Record<string, string> = STUDIO_MESSAGES.en;

      expect(english).toHaveProperty([row.label]);
      expect(english).toHaveProperty([row.hint]);
    },
  );
});
