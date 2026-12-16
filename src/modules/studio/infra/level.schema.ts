import { z } from 'zod';
import { FILE_ID, LEVEL_SIZE } from '@/modules/game/infra/content.schema';
import { BLOCK_KINDS, type BlockKind } from '@/modules/game/lib/level';
import type { TuningField } from '@/modules/game/lib/tuning';
import type { StudioMessageKey } from '@/modules/studio/hooks/useStudioTranslation';
import type { BlockLook } from '@/modules/studio/lib/levelEditor';

/**
 * The Level tab's forms: the level's name and floor, the block picked (its kind, prop and
 * height), and a new level's file name. What they give is put in the level by `levelEditor.ts`,
 * and the level is then one `levelDefinitionSchema` takes (a test holds them to it).
 */

/** What the forms say of what they refuse: keys of the studio's text. */
export const LEVEL_MESSAGES = {
  name: 'workbench.level.name_invalid',
  id: 'workbench.level.id_invalid',
  taken: 'workbench.level.id_taken',
} as const satisfies Record<string, StudioMessageKey>;

/** A level's name, as the content's schema has it: something, at most 40 characters. */
const nameSchema = z.string().trim().min(1, LEVEL_MESSAGES.name).max(40, LEVEL_MESSAGES.name);

/** The slider rows of the Level tab's numbers. */
export const LEVEL_FIELDS = {
  size: {
    key: 'halfExtent',
    label: 'workbench.level.size.label',
    hint: 'workbench.level.size.hint',
    min: LEVEL_SIZE.min,
    max: LEVEL_SIZE.max,
    step: 1,
    unit: 'm',
  },
  height: {
    key: 'height',
    label: 'workbench.level.height.label',
    hint: 'workbench.level.height.hint',
    min: 0.25,
    max: 6,
    step: 0.25,
    unit: 'm',
  },
} as const satisfies Record<string, TuningField>;

/** The level's own: its name, and how far its floor goes from the middle. */
export const levelFormSchema = z.strictObject({
  name: nameSchema,
  halfExtent: z.number().min(LEVEL_FIELDS.size.min).max(LEVEL_FIELDS.size.max),
});

export type LevelForm = z.input<typeof levelFormSchema>;

/** A block picked, as its form holds it: no prop is `''` (a picker's value is a string). */
export interface BlockForm {
  kind: BlockKind;
  prop: string;
  height: number;
}

/** The block picked, checked: `lookOfForm` makes it what `restyleBlock` takes. */
export const blockFormSchema = z.strictObject({
  kind: z.enum(BLOCK_KINDS as [BlockKind, ...BlockKind[]]),
  prop: z.string(),
  height: z.number().min(LEVEL_FIELDS.height.min).max(LEVEL_FIELDS.height.max),
}) satisfies z.ZodType<BlockForm>;

/** A block's look as its form holds it. */
export function blockFormOf({ kind, prop, height }: BlockLook): BlockForm {
  return { kind, prop: prop ?? '', height };
}

/** The look a block's form gives (`''`, no prop, is `null`). */
export function lookOfForm({ kind, prop, height }: BlockForm): BlockLook {
  return { kind, prop: prop === '' ? null : prop, height };
}

/** A new level: its file's name (its id, not one there is) and its name. */
export function newLevelSchemaFor(taken: readonly string[]) {
  return z.strictObject({
    id: z
      .string()
      .trim()
      .regex(FILE_ID, LEVEL_MESSAGES.id)
      .refine((id) => !taken.includes(id), LEVEL_MESSAGES.taken),
    name: nameSchema,
  });
}

export type NewLevelForm = z.input<ReturnType<typeof newLevelSchemaFor>>;
