import { z } from 'zod';
import { type Tuning, type TuningField, TUNING_FIELDS } from '@/modules/game/lib/tuning';

/**
 * What a valid tuning is, built from the editor's table (`TUNING_FIELDS`): each setting a number
 * within its range, and a whole number where its step is. The editor's form validates with it;
 * anything else that accepts a tuning (saving it, a server route) must parse the same schema.
 */

function settingSchema(field: TuningField) {
  const number = z.number().min(field.min).max(field.max);

  return Number.isInteger(field.step) ? number.int() : number;
}

function groupSchema<F extends TuningField>(fields: readonly F[]) {
  return z.object(
    Object.fromEntries(fields.map((field) => [field.key, settingSchema(field)])) as Record<
      F['key'],
      z.ZodNumber
    >,
  );
}

export const tuningSchema = z.object({
  drones: groupSchema(TUNING_FIELDS.drones),
  enemies: groupSchema(TUNING_FIELDS.enemies),
}) satisfies z.ZodType<Tuning>;
