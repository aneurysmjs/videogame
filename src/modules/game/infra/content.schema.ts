import { z } from 'zod';
import { CLIP_FILES } from '@/modules/game/lib/character';
import type {
  Content,
  DronesDefinition,
  EnemyDefinition,
  PlayerDefinition,
  SoundsDefinition,
} from '@/modules/game/lib/content';
import {
  ANIMATION_PARTS,
  type AnimationPart,
  BEHAVIOURS,
  SOUND_LIMITS,
} from '@/modules/game/lib/enemySounds';
import { LOOP_NAMES, type LoopName, SOUND_NAMES, type SoundName } from '@/modules/game/lib/sound';
import { type TuningField, TUNING_FIELDS } from '@/modules/game/lib/tuning';
import { type Hold, HOLD_FIELDS, WEAPON_FIELDS } from '@/modules/game/lib/weapon';

/**
 * What valid content is (`lib/content.ts`): a schema per kind of definition, built where it can be
 * from the editor's table (`TUNING_FIELDS`), so a definition's numbers are held to the same
 * ranges as the sliders. Every definition is complete or rejected: nothing is filled in. The
 * registry (`infra/content.ts`) parses the shipped files with these, and the tuning's schema
 * (`infra/tuning.schema.ts`) is built from the same pieces.
 */

/** One setting: a number within its range, and a whole number where its step is. */
export function settingSchema(field: TuningField) {
  const number = z.number().min(field.min).max(field.max);

  return Number.isInteger(field.step) ? number.int() : number;
}

/** Each row's setting, by its key: the shape of a group's schema. */
function groupShape<F extends TuningField>(fields: readonly F[]) {
  return Object.fromEntries(fields.map((field) => [field.key, settingSchema(field)])) as Record<
    F['key'],
    z.ZodNumber
  >;
}

/** A group of settings, each by its row. */
export function groupSchema<F extends TuningField>(fields: readonly F[]) {
  return z.object(groupShape(fields));
}

/** A group of settings, each by its row, and nothing else: a part of a definition. */
export function strictGroupSchema<F extends TuningField>(fields: readonly F[]) {
  return z.strictObject(groupShape(fields));
}

export const enemyTuningSchema = groupSchema(TUNING_FIELDS.enemies);

const fileSchema = z.string().max(200);
const volumeSchema = z.number().min(SOUND_LIMITS.volume.min).max(SOUND_LIMITS.volume.max);
const secondsSchema = z.number().min(SOUND_LIMITS.every.min).max(SOUND_LIMITS.every.max);

export const animationSoundSchema = z.object({ file: fileSchema, volume: volumeSchema });

export const behaviourSoundSchema = z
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
export const enemyTypeSoundsSchema = z.object({
  animations: z.object(
    Object.fromEntries(ANIMATION_PARTS.map((part) => [part, animationSoundSchema])) as Record<
      AnimationPart,
      typeof animationSoundSchema
    >,
  ),
  behaviours: z.array(behaviourSoundSchema).max(SOUND_LIMITS.behaviours),
});

const colourSchema = z.string().regex(/^#[0-9a-f]{6}$/i, 'A colour is #rrggbb.');
/** Metres: a hold, a weapon or a shot is never bigger than a few. */
const sizeSchema = z.number().min(0).max(5);

/** Where a weapon is held: the workbench's rows (`HOLD_FIELDS`), so its sliders and this agree. */
export const holdSchema = strictGroupSchema(HOLD_FIELDS) satisfies z.ZodType<Hold>;

/** A weapon's look: its colours, and the rows the workbench fits (`WEAPON_FIELDS`). */
const weaponSchema = z.strictObject({
  body: colourSchema,
  accent: colourSchema,
  ...strictGroupSchema(WEAPON_FIELDS).shape,
});

const shotSchema = z.strictObject({
  color: colourSchema,
  impactColor: colourSchema,
  width: sizeSchema.positive(),
  length: sizeSchema.positive(),
  impactSize: sizeSchema.positive(),
});

/** An id, a folder: what saved settings and file names can carry. */
const nameSchema = z.string().regex(/^[a-zA-Z0-9][\w-]*$/, 'Letters, digits, - and _ only.');

/** Which of a model's clips plays what: keyed as the clips in files of their own are. */
const clipMapSchema = z.partialRecord(
  z.enum(CLIP_FILES as [string, ...string[]]),
  z.string().min(1),
);

export const enemyDefinitionSchema = z.strictObject({
  id: nameSchema,
  label: z.string().min(1).max(40),
  order: z.number().int(),
  notes: z.string(),
  model: nameSchema,
  clips: clipMapSchema.optional(),
  tuning: enemyTuningSchema,
  hold: holdSchema,
  weapon: weaponSchema,
  bolt: shotSchema,
  standIn: z.strictObject({ body: colourSchema, head: colourSchema }),
  sounds: enemyTypeSoundsSchema,
}) satisfies z.ZodType<EnemyDefinition>;

export const playerDefinitionSchema = z.strictObject({
  notes: z.string(),
  model: nameSchema,
  clips: clipMapSchema.optional(),
  tuning: groupSchema(TUNING_FIELDS.character),
  hold: holdSchema,
  weapon: weaponSchema,
  shot: shotSchema,
}) satisfies z.ZodType<PlayerDefinition>;

export const dronesDefinitionSchema = z.strictObject({
  notes: z.string(),
  tuning: groupSchema(TUNING_FIELDS.drones),
  shot: shotSchema,
}) satisfies z.ZodType<DronesDefinition>;

const namedSoundSchema = z.strictObject({
  file: fileSchema.min(1),
  volume: volumeSchema,
  variation: z.number().min(0).lt(0.3),
});

export const soundsDefinitionSchema = z.strictObject({
  notes: z.string(),
  named: z.strictObject(
    Object.fromEntries(SOUND_NAMES.map((name) => [name, namedSoundSchema])) as Record<
      SoundName,
      typeof namedSoundSchema
    >,
  ),
  loops: z.strictObject(
    Object.fromEntries(
      LOOP_NAMES.map((name) => [name, z.strictObject({ file: fileSchema.min(1) })]),
    ) as Record<LoopName, z.ZodObject<{ file: z.ZodString }>>,
  ),
}) satisfies z.ZodType<SoundsDefinition>;

/** The content files as found: each file's path and what it holds, not yet trusted. */
export interface ContentFiles {
  /** Every file in `content/enemies/`: path → its JSON. */
  enemies: Record<string, unknown>;
  player: unknown;
  drones: unknown;
  sounds: unknown;
}

interface ParseFileParams<T> {
  schema: z.ZodType<T>;
  path: string;
  data: unknown;
}

/** `data` as `schema` has it, or an error that names the file and what is wrong in it. */
function parseFile<T>({ schema, path, data }: ParseFileParams<T>): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new Error(`${path} is not valid content:\n${z.prettifyError(parsed.error)}`);
  }

  return parsed.data;
}

/** The first value given twice in `values`, or `undefined`. */
function repeated<T>(values: readonly T[]): T | undefined {
  return values.find((value, index) => values.indexOf(value) !== index);
}

/**
 * The content in `files`, checked: every file parses, and the types of enemy have one id and one
 * place each (`order`), sorted by it. Throws on the first file that is wrong, saying which and why.
 */
export function readContent({ enemies, player, drones, sounds }: ContentFiles): Content {
  const types = Object.entries(enemies)
    .map(([path, data]) => parseFile({ schema: enemyDefinitionSchema, path, data }))
    .sort((a, b) => a.order - b.order);

  const id = repeated(types.map((type) => type.id));
  if (id !== undefined) {
    throw new Error(`Two types of enemy have the id "${id}": each needs its own.`);
  }

  const order = repeated(types.map((type) => type.order));
  if (order !== undefined) {
    throw new Error(`Two types of enemy have the order ${order}: each needs its own place.`);
  }

  return {
    enemies: types,
    player: parseFile({ schema: playerDefinitionSchema, path: 'player.json', data: player }),
    drones: parseFile({ schema: dronesDefinitionSchema, path: 'drones.json', data: drones }),
    sounds: parseFile({ schema: soundsDefinitionSchema, path: 'sounds.json', data: sounds }),
  };
}
