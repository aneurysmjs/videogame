import { z } from 'zod';
import { holdSchema, strictGroupSchema } from '@/modules/game/infra/content.schema';
import { CLIP_FILES } from '@/modules/game/lib/character';
import { WEAPON_FIELDS } from '@/modules/game/lib/weapon';
import { type FitKind, fitFields, type FitValues } from '@/modules/workbench/lib/fit';

/**
 * What the Fit tab's form may hold for a kind of character whose model has `clips`: each look,
 * hold and weapon number within its row (the same rows the definitions' schemas are built from),
 * and for each slot, one of the model's clips or none (`''`). What it makes of a definition
 * (`fitDefinition`) is then checked by that definition's own schema, which a test holds to.
 */
export function fitSchemaFor(kind: FitKind, clips: readonly string[]) {
  const clip = z.enum(['', ...clips]);

  return z.strictObject({
    look: strictGroupSchema(fitFields(kind).look),
    hold: holdSchema,
    weapon: strictGroupSchema(WEAPON_FIELDS),
    clips: z.strictObject(Object.fromEntries(CLIP_FILES.map((slot) => [slot, clip]))),
  }) satisfies z.ZodType<FitValues>;
}
