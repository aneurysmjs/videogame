import { z } from 'zod';
import { ENEMY_TYPES, type EnemyTunings, type EnemyType } from '@/modules/game/lib/enemies';
import {
  ANIMATION_PARTS,
  type AnimationPart,
  BEHAVIOURS,
  type EnemySounds,
  type EnemyTypeSounds,
  SOUND_LIMITS,
} from '@/modules/game/lib/enemySounds';
import {
  DEFAULT_TUNING,
  type Tuning,
  type TuningField,
  TUNING_FIELDS,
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

const enemyTypeSchema = groupSchema(TUNING_FIELDS.enemies);

const fileSchema = z.string().max(200);
const volumeSchema = z.number().min(SOUND_LIMITS.volume.min).max(SOUND_LIMITS.volume.max);
const secondsSchema = z.number().min(SOUND_LIMITS.every.min).max(SOUND_LIMITS.every.max);

const animationSoundSchema = z.object({ file: fileSchema, volume: volumeSchema });

const behaviourSoundSchema = z
  .object({
    file: fileSchema,
    when: z.enum(BEHAVIOURS),
    min: secondsSchema,
    max: secondsSchema,
    volume: volumeSchema,
  })
  .refine((sound) => sound.min <= sound.max, {
    message: 'The shortest wait can’t be longer than the longest.',
    path: ['max'],
  });

/** One type of enemy's sounds: one per animation, and its behaviour sounds. */
const enemyTypeSoundsSchema = z.object({
  animations: z.object(
    Object.fromEntries(ANIMATION_PARTS.map((part) => [part, animationSoundSchema])) as Record<
      AnimationPart,
      typeof animationSoundSchema
    >,
  ),
  behaviours: z.array(behaviourSoundSchema).max(SOUND_LIMITS.behaviours),
});

export const tuningSchema = z.object({
  character: groupSchema(TUNING_FIELDS.character),
  drones: groupSchema(TUNING_FIELDS.drones),
  // Every type of enemy, each with the same settings.
  enemies: z.object(
    Object.fromEntries(ENEMY_TYPES.map((type) => [type, enemyTypeSchema])) as Record<
      EnemyType,
      typeof enemyTypeSchema
    >,
  ),
  enemySounds: z.object(
    Object.fromEntries(ENEMY_TYPES.map((type) => [type, enemyTypeSoundsSchema])) as Record<
      EnemyType,
      typeof enemyTypeSoundsSchema
    >,
  ),
}) satisfies z.ZodType<Tuning>;

type Values = Record<string, unknown> | undefined;

interface ReadGroupParams<T> {
  values: Values;
  defaults: T;
}

/** `values` as a group of `fields`, setting by setting: a bad or missing one is its default. */
function readGroup<T>(fields: readonly TuningField[], { values, defaults }: ReadGroupParams<T>): T {
  const fallback = defaults as unknown as Record<string, number>;

  return Object.fromEntries(
    fields.map((field) => {
      const parsed = settingSchema(field).safeParse(values?.[field.key]);
      return [field.key, parsed.success ? parsed.data : fallback[field.key]];
    }),
  ) as T;
}

/**
 * The enemies' settings as saved: each type's own. Saved before there were types, they were one
 * type's settings (`maxHealth`… right in the group), and those are the first type's.
 */
function readEnemies(values: Values): EnemyTunings {
  const before = values !== undefined && TUNING_FIELDS.enemies.some((field) => field.key in values);

  return Object.fromEntries(
    ENEMY_TYPES.map((type, index) => [
      type,
      readGroup(TUNING_FIELDS.enemies, {
        values: before ? (index === 0 ? values : undefined) : (values?.[type] as Values),
        defaults: DEFAULT_TUNING.enemies[type],
      }),
    ]),
  ) as EnemyTunings;
}

/**
 * The enemies' sounds as saved, entry by entry: an animation's sound that isn't one is its
 * default, a behaviour sound that isn't one is dropped (the others stay), and a type with no list
 * of behaviour sounds has its defaults.
 */
function readEnemySounds(values: Values): EnemySounds {
  return Object.fromEntries(
    ENEMY_TYPES.map((type) => {
      const saved = values?.[type] as { animations?: Values; behaviours?: unknown } | undefined;
      const defaults = DEFAULT_TUNING.enemySounds[type];
      const animations = Object.fromEntries(
        ANIMATION_PARTS.map((part) => {
          const parsed = animationSoundSchema.safeParse(saved?.animations?.[part]);
          return [part, parsed.success ? parsed.data : defaults.animations[part]];
        }),
      ) as EnemyTypeSounds['animations'];
      const behaviours = Array.isArray(saved?.behaviours)
        ? saved.behaviours
            .flatMap((sound: unknown) => {
              const parsed = behaviourSoundSchema.safeParse(sound);
              return parsed.success ? [parsed.data] : [];
            })
            .slice(0, SOUND_LIMITS.behaviours)
        : defaults.behaviours;

      return [type, { animations, behaviours }];
    }),
  ) as EnemySounds;
}

/**
 * A saved tuning (the stored raw text) as a tuning the game can use. Never trusted, never cast:
 * each setting is checked on its own, and one that is missing or out of range falls back to its
 * default. So text that isn't a tuning at all gives the defaults, a tuning saved before a setting
 * (or a type of enemy) existed, or after one changed its range, keeps everything that is still
 * valid, and the enemies' settings saved before there were types are the first type's.
 */
export function parseSavedTuning(raw: string | undefined): Tuning {
  let saved: unknown;

  try {
    saved = raw === undefined ? undefined : JSON.parse(raw);
  } catch {
    saved = undefined;
  }

  const groupOf = (name: keyof Tuning): Values => {
    const value = (saved as Record<string, unknown> | null | undefined)?.[name];
    return typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : undefined;
  };

  return {
    character: readGroup(TUNING_FIELDS.character, {
      values: groupOf('character'),
      defaults: DEFAULT_TUNING.character,
    }),
    drones: readGroup(TUNING_FIELDS.drones, {
      values: groupOf('drones'),
      defaults: DEFAULT_TUNING.drones,
    }),
    enemies: readEnemies(groupOf('enemies')),
    enemySounds: readEnemySounds(groupOf('enemySounds')),
  };
}
