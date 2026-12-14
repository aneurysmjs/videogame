import { z } from 'zod';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import {
  animationSoundSchema,
  behaviourSoundSchema,
  enemyTuningSchema,
  enemyTypeSoundsSchema,
  groupSchema,
  launcherTuningSchema,
  settingSchema,
  weaponTuningSchema,
} from '@/modules/game/infra/content.schema';
import type { EnemyTunings } from '@/modules/game/lib/enemies';
import {
  ANIMATION_PARTS,
  type EnemySounds,
  type EnemyTypeSounds,
  SOUND_LIMITS,
} from '@/modules/game/lib/enemySounds';
import type { LauncherTuning, LauncherTunings } from '@/modules/game/lib/rockets';
import { type Tuning, type TuningField, TUNING_FIELDS } from '@/modules/game/lib/tuning';
import type { WeaponTuning, WeaponTunings } from '@/modules/game/lib/weapon';

/**
 * What a valid tuning is, built from the editor's table (`TUNING_FIELDS`): each setting a number
 * within its range, and a whole number where its step is, for every type of enemy and every
 * weapon the content has (`DEFAULT_TUNING`, `infra/content.ts`). The editor's form validates with
 * it; anything else that accepts a tuning (saving it, a server route) must parse the same schema.
 */

/** The ids of the types of enemy, in order. */
const TYPES = Object.keys(DEFAULT_TUNING.enemies);
/** The ids of the weapons. */
const WEAPONS = Object.keys(DEFAULT_TUNING.weapons);
/** The ids of the weapons that are launchers. */
const LAUNCHERS = Object.keys(DEFAULT_TUNING.launchers);

/** The ids a tuning has settings for: the types of enemy, the weapons, and the launchers. */
export interface TuningIds {
  types: readonly string[];
  weapons: readonly string[];
  /** The weapons that are launchers. */
  launchers: readonly string[];
}

/**
 * A tuning for these types of enemy, weapons and launchers (ids): each with every setting, a type
 * its sounds.
 */
export function tuningSchemaFor({ types, weapons, launchers }: TuningIds) {
  return z.object({
    character: groupSchema(TUNING_FIELDS.character),
    drones: groupSchema(TUNING_FIELDS.drones),
    // Every type of enemy, each with the same settings.
    enemies: z.object(Object.fromEntries(types.map((type) => [type, enemyTuningSchema]))),
    enemySounds: z.object(Object.fromEntries(types.map((type) => [type, enemyTypeSoundsSchema]))),
    // Every weapon, likewise.
    weapons: z.object(Object.fromEntries(weapons.map((weapon) => [weapon, weaponTuningSchema]))),
    // Every launcher, likewise.
    launchers: z.object(
      Object.fromEntries(launchers.map((launcher) => [launcher, launcherTuningSchema])),
    ),
  }) satisfies z.ZodType<Tuning>;
}

/** A tuning for the types of enemy, the weapons and the launchers the game ships with. */
export const tuningSchema = tuningSchemaFor({
  types: TYPES,
  weapons: WEAPONS,
  launchers: LAUNCHERS,
});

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
 * Each type's settings as saved, by its id. Saved before there were types, they were one type's
 * settings (`maxHealth`… right in the group), and those are the first type's.
 */
function savedTypes(values: Values): Record<string, Values> {
  const before = values !== undefined && TUNING_FIELDS.enemies.some((field) => field.key in values);

  return Object.fromEntries(
    TYPES.map((type, index) => [
      type,
      before ? (index === 0 ? values : undefined) : (values?.[type] as Values),
    ]),
  );
}

/** The enemies' settings as saved: each type's own. */
function readEnemies(values: Values): EnemyTunings {
  const saved = savedTypes(values);

  return Object.fromEntries(
    TYPES.map((type) => [
      type,
      readGroup(TUNING_FIELDS.enemies, {
        values: saved[type],
        defaults: DEFAULT_TUNING.enemies[type],
      }),
    ]),
  ) as EnemyTunings;
}

/**
 * Where a weapon's settings were saved before weapons were content: in the first type of enemy
 * (in order) that carries it, as its `boltSpeed` and `boltDamage`. Nothing for a weapon no type
 * carries (the player's: her shots had no settings).
 */
function savedBolt(enemies: Values, weapon: string): Values {
  const saved = savedTypes(enemies);
  const carrier = CONTENT.enemies.find((type) => type.weapon === weapon);
  const old = carrier ? saved[carrier.id] : undefined;

  return old === undefined ? undefined : { speed: old.boltSpeed, damage: old.boltDamage };
}

interface ReadWeaponsParams {
  /** The weapons' group as saved. */
  values: Values;
  /** The enemies' group as saved: where a weapon's settings were before it had a group. */
  enemies: Values;
}

/**
 * The weapons' settings as saved, setting by setting: each where it is saved now
 * (`weapons.<id>.<key>`), else where it was saved before weapons were content (an enemy's bolt),
 * else its default.
 */
function readWeapons({ values, enemies }: ReadWeaponsParams): WeaponTunings {
  return Object.fromEntries(
    WEAPONS.map((weapon) => {
      const now = values?.[weapon] as Values;
      const before = savedBolt(enemies, weapon);
      const read = readGroup<WeaponTuning>(TUNING_FIELDS.weapons, {
        values: { ...before, ...now },
        defaults: DEFAULT_TUNING.weapons[weapon],
      });

      return [weapon, read];
    }),
  );
}

/** The launchers' settings as saved, setting by setting: a bad or missing one is its default. */
function readLaunchers(values: Values): LauncherTunings {
  return Object.fromEntries(
    LAUNCHERS.map((launcher) => [
      launcher,
      readGroup<LauncherTuning>(TUNING_FIELDS.launchers, {
        values: values?.[launcher] as Values,
        defaults: DEFAULT_TUNING.launchers[launcher],
      }),
    ]),
  );
}

/**
 * The enemies' sounds as saved, entry by entry: an animation's sound that isn't one is its
 * default, a behaviour sound that isn't one is dropped (the others stay), and a type with no list
 * of behaviour sounds has its defaults.
 */
function readEnemySounds(values: Values): EnemySounds {
  return Object.fromEntries(
    TYPES.map((type) => {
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
 * (or a type of enemy, or a weapon) existed, or after one changed its range, keeps everything
 * that is still valid, the enemies' settings saved before there were types are the first type's,
 * and a bolt's speed and damage saved before weapons were content are its weapon's.
 */
export function parseSavedTuning(raw: string | undefined): Tuning {
  let saved: unknown;

  try {
    saved = raw === undefined ? undefined : JSON.parse(raw);
  } catch {
    saved = undefined;
  }

  return readSavedTuning(saved);
}

/**
 * A saved tuning already parsed from its text (what the API answers: its `draft`), as a tuning the
 * game can use, read as `parseSavedTuning` reads one: setting by setting, never trusted.
 */
export function readSavedTuning(saved: unknown): Tuning {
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
    weapons: readWeapons({ values: groupOf('weapons'), enemies: groupOf('enemies') }),
    launchers: readLaunchers(groupOf('launchers')),
  };
}
