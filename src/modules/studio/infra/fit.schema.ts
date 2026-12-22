import { z } from 'zod';
import { holdSchema, strictGroupSchema } from '@/modules/game/infra/content.schema';
import { CLIP_FILES } from '@/modules/game/lib/character';
import { WEAPON_FIELDS } from '@/modules/game/lib/weapon';
import { type FitKind, fitFields, type FitValues } from '@/modules/studio/lib/fit';

/** What the Fit tab's form is checked against, besides the kind of character. */
export interface FitChoices {
  /** Its model's clips. */
  clips: readonly string[];
  /** The ids of the weapons it may carry. */
  weapons: readonly string[];
}

/**
 * What the Fit tab's form may hold for a kind of character: each look, hold and weapon number
 * within its row (the same rows the definitions' schemas are built from), one of the `weapons`
 * there are, and for each slot, one of its model's `clips` or none (`''`); and a character's,
 * where she holds her weapon with a hold of its own, if she has one. What it makes of a character's
 * definition (`fitDefinition`) and of its weapon's (`fitWeapon`) is then checked by those
 * definitions' own schemas, which a test holds to.
 */
export function fitSchemaFor(kind: FitKind, { clips, weapons }: FitChoices) {
  const clip = z.enum(['', ...clips]);

  return z.strictObject({
    look: strictGroupSchema(fitFields(kind).look),
    hold: holdSchema,
    weapon: z.strictObject({
      id: z.enum(weapons as [string, ...string[]]),
      ...strictGroupSchema(WEAPON_FIELDS).shape,
    }),
    clips: z.strictObject(Object.fromEntries(CLIP_FILES.map((slot) => [slot, clip]))),
    // Only a character holds a weapon at a place of its own: an enemy's form with one is refused.
    ownHold: (kind === 'character' ? holdSchema : z.never()).optional(),
  }) satisfies z.ZodType<FitValues>;
}
