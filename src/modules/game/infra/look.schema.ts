import { z } from 'zod';
import { strictGroupSchema } from '@/modules/game/infra/content.schema';
import { type Look, type LookDefinition, LOOK_FIELDS, TONE_CURVES } from '@/modules/game/lib/look';

/**
 * What a valid look is, built from the editor's rows (`LOOK_FIELDS`): a curve the game knows, and
 * each number within its slider's range. The one definition: the file is read with it
 * (`infra/look.ts`), the editor's form validates with it, and what the editor keeps or saves
 * parses it again.
 */
export const lookSchema = strictGroupSchema(LOOK_FIELDS).extend({
  curve: z.enum(TONE_CURVES),
}) satisfies z.ZodType<Look>;

export const lookDefinitionSchema = z.strictObject({
  notes: z.string(),
  look: lookSchema,
}) satisfies z.ZodType<LookDefinition>;

/** `data` as a look's file, or an error that says what is wrong in it. */
export function readLook(data: unknown): LookDefinition {
  const parsed = lookDefinitionSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error(`look.json is not a valid look:\n${z.prettifyError(parsed.error)}`);
  }

  return parsed.data;
}
