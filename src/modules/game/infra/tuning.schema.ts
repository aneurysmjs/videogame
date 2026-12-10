import { z } from 'zod';
import {
  DEFAULT_TUNING,
  type Tuning,
  type TuningField,
  TUNING_FIELDS,
  type TuningGroup,
} from '@/modules/game/lib/tuning';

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
  character: groupSchema(TUNING_FIELDS.character),
  drones: groupSchema(TUNING_FIELDS.drones),
  enemies: groupSchema(TUNING_FIELDS.enemies),
}) satisfies z.ZodType<Tuning>;

/**
 * A saved tuning (the cookie's raw text) as a tuning the game can use. Never trusted, never cast:
 * each setting is checked on its own, and one that is missing or out of range falls back to its
 * default. So text that isn't a tuning at all gives the defaults, and a tuning saved before a
 * setting existed (or after one changed its range) keeps everything that is still valid.
 */
export function parseSavedTuning(raw: string | undefined): Tuning {
  let saved: unknown;

  try {
    saved = raw === undefined ? undefined : JSON.parse(raw);
  } catch {
    saved = undefined;
  }

  const group = <G extends TuningGroup>(name: G): Tuning[G] => {
    const values = (saved as Record<string, unknown> | undefined)?.[name] as
      | Record<string, unknown>
      | undefined;
    const defaults = DEFAULT_TUNING[name] as unknown as Record<string, number>;

    return Object.fromEntries(
      TUNING_FIELDS[name].map((field: TuningField) => {
        const parsed = settingSchema(field).safeParse(values?.[field.key]);
        return [field.key, parsed.success ? parsed.data : defaults[field.key]];
      }),
    ) as unknown as Tuning[G];
  };

  return { character: group('character'), drones: group('drones'), enemies: group('enemies') };
}
