import { z } from 'zod';
import { CAMERA_FIELDS, type CameraSettings } from '@/modules/game/lib/camera';
import { CLIP_FILES } from '@/modules/game/lib/character';
import type { ChargeTuning } from '@/modules/game/lib/charge';
import type {
  CameraDefinition,
  CharacterDefinition,
  Content,
  Decor,
  DroneDefinition,
  EnemyDefinition,
  LevelDefinition,
  PropDefinition,
  SoundsDefinition,
  SquadDefinition,
  WeaponDefinition,
} from '@/modules/game/lib/content';
import {
  type DroneAbility,
  type DroneInterceptor,
  type DroneMovement,
  DRONE_ROLES,
  type DroneTargeting,
  MOST_DRONES,
} from '@/modules/game/lib/drones';
import {
  ANIMATION_PARTS,
  type AnimationPart,
  BEHAVIOURS,
  SOUND_LIMITS,
} from '@/modules/game/lib/enemySounds';
import { BLAST_FALLOFFS, type BlastFalloff, type BlastShape } from '@/modules/game/lib/explosions';
import { FIRE_MODES, type FireTuning } from '@/modules/game/lib/fire';
import { type Detonation, DETONATIONS, type GrenadeTuning } from '@/modules/game/lib/grenades';
import { WEAPON_KEYS } from '@/modules/game/lib/inventory';
import {
  type Block,
  BLOCK_KINDS,
  type BlockKind,
  type Box,
  type Vec3,
} from '@/modules/game/lib/level';
import type { MagazineTuning } from '@/modules/game/lib/magazine';
import type { PlantTuning } from '@/modules/game/lib/planted';
import { type PropFit, PROP_FITS } from '@/modules/game/lib/propFit';
import type { LauncherTuning } from '@/modules/game/lib/rockets';
import { LOOP_NAMES, type LoopName, SOUND_NAMES, type SoundName } from '@/modules/game/lib/sound';
import type { ThrowTuning } from '@/modules/game/lib/throw';
import { type TuningField, TUNING_FIELDS } from '@/modules/game/lib/tuning';
import {
  BULK_FIELDS,
  HOLD_FIELDS,
  type HoldPlace,
  POINT_FIELDS,
  WEAPON_FORMS,
  type WeaponLook,
  type WeaponPoints,
} from '@/modules/game/lib/weapon';
import type { Holds } from '@/modules/game/lib/weaponRegistry';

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
export const holdSchema = strictGroupSchema(HOLD_FIELDS) satisfies z.ZodType<HoldPlace>;

/** A weapon's look: its colours, and how thick it is (the row the workbench fits). */
export const weaponLookSchema = z.strictObject({
  body: colourSchema,
  accent: colourSchema,
  ...strictGroupSchema(BULK_FIELDS).shape,
  form: z.enum(WEAPON_FORMS).optional(),
}) satisfies z.ZodType<WeaponLook>;

/** A weapon's three points: the workbench's rows (`POINT_FIELDS`). */
export const weaponPointsSchema = strictGroupSchema(POINT_FIELDS) satisfies z.ZodType<WeaponPoints>;

/** What a weapon's shots do: the editor's rows (`TUNING_FIELDS.weapons`). */
export const weaponTuningSchema = groupSchema(TUNING_FIELDS.weapons);

/** What a launcher's rockets do: the editor's rows (`TUNING_FIELDS.launchers`). */
export const launcherTuningSchema = groupSchema(TUNING_FIELDS.launchers);

/** A weapon's magazine: the editor's rows (`TUNING_FIELDS.magazines`). */
export const magazineTuningSchema = groupSchema(TUNING_FIELDS.magazines);

/**
 * A weapon's magazine in its file: the editor's rows, and the spare rounds it reloads from, if it
 * has a reserve (its file's alone, as a fire's burst is).
 */
export const magazineSchema = z.strictObject({
  ...groupShape(TUNING_FIELDS.magazines),
  reserve: z.number().int().min(0).max(999).optional(),
}) satisfies z.ZodType<MagazineTuning>;

/** How far a hitscan weapon's shot reaches: the editor's rows (`TUNING_FIELDS.hitscans`). */
export const hitscanTuningSchema = groupSchema(TUNING_FIELDS.hitscans);

/** A beam's heat: the editor's rows (`TUNING_FIELDS.heats`). */
export const heatTuningSchema = groupSchema(TUNING_FIELDS.heats);

/** How a weapon kicks: the editor's rows (`TUNING_FIELDS.recoils`). */
export const recoilTuningSchema = groupSchema(TUNING_FIELDS.recoils);

/** How a weapon handles, its recoil and spread: the editor's rows (`TUNING_FIELDS.handlings`). */
export const handlingTuningSchema = groupSchema(TUNING_FIELDS.handlings);

/** How fast the mouse aims with a weapon: the editor's rows (`TUNING_FIELDS.aims`). */
export const aimTuningSchema = groupSchema(TUNING_FIELDS.aims);

/** How fast she switches to a weapon and from it: the editor's rows (`TUNING_FIELDS.switches`). */
export const switchTuningSchema = groupSchema(TUNING_FIELDS.switches);

/** The salvo a grenade launcher charges: the editor's rows (`TUNING_FIELDS.salvos`). */
export const salvoTuningSchema = groupSchema(TUNING_FIELDS.salvos);

/** How long a weapon's charge takes, as the editor changes it: its rows (`TUNING_FIELDS.charges`). */
export const chargeTuningSchema = groupSchema(TUNING_FIELDS.charges);

/** What a weapon's scope shows, and how quickly: the editor's rows (`TUNING_FIELDS.scopes`). */
export const scopeTuningSchema = groupSchema(TUNING_FIELDS.scopes);

/**
 * A weapon's charge in its file: the editor's rows, and the look of the laser it shows while it
 * charges, if it shows one (its file's alone, as a magazine's reserve is): a colour, and a core
 * from 2 mm to 10 cm thick.
 */
export const chargeSchema = z.strictObject({
  ...groupShape(TUNING_FIELDS.charges),
  laser: z.strictObject({ color: colourSchema, width: z.number().min(0.002).max(0.1) }).optional(),
}) satisfies z.ZodType<ChargeTuning>;

/** How fast a weapon fires, as the editor changes it: its rows (`TUNING_FIELDS.fires`). */
export const fireSettingsSchema = groupSchema(TUNING_FIELDS.fires);

/**
 * How a weapon fires: what the editor changes held to its rows, what its trigger does, and on a
 * burst how many shots a press asks for (`fireProblems` holds the burst to its mode).
 */
export const fireSchema = z.strictObject({
  ...groupShape(TUNING_FIELDS.fires),
  mode: z.enum(FIRE_MODES),
  burst: z.number().int().min(2).max(10).optional(),
}) satisfies z.ZodType<FireTuning>;

/**
 * What a blast may be without, so a file that has neither stays as it is: its inner radius, held to
 * its radius by `blastProblems`, and its curve. The editor changes them where a file has both.
 */
const blastShape = {
  innerRadius: z.number().min(0).optional(),
  falloff: z.enum(BLAST_FALLOFFS as [BlastFalloff, ...BlastFalloff[]]).optional(),
};

/**
 * The shape of a blast that has one, as the editor changes it: its row (`TUNING_FIELDS.blasts`), and
 * its curve, picked.
 */
export const blastShapeTuningSchema = groupSchema(TUNING_FIELDS.blasts).extend({
  falloff: z.enum(BLAST_FALLOFFS as [BlastFalloff, ...BlastFalloff[]]),
}) satisfies z.ZodType<BlastShape>;

/** What a burst's shrapnel is: the editor's rows (`TUNING_FIELDS.shrapnels`). */
export const shrapnelTuningSchema = groupSchema(TUNING_FIELDS.shrapnels);

/** How she throws a grenade by hand, as the editor changes it: its rows (`TUNING_FIELDS.throws`). */
export const throwSettingsSchema = groupSchema(TUNING_FIELDS.throws);

/** A throw in its weapon's file: the editor's rows, and whether it cooks (its file's alone). */
export const throwSchema = z.strictObject({
  ...groupShape(TUNING_FIELDS.throws),
  cook: z.boolean(),
}) satisfies z.ZodType<ThrowTuning>;

/** What the editor changes of a charge she plants: its rows (`TUNING_FIELDS.plants`). */
export const plantSettingsSchema = groupSchema(TUNING_FIELDS.plants);

/**
 * A plant in its weapon's file: the editor's rows (its blast's the launchers'), its blast's shape,
 * and when one expires (its file's alone: `null`, never).
 */
export const plantSchema = z.strictObject({
  ...groupShape(TUNING_FIELDS.plants),
  ...blastShape,
  expires: z.number().min(1).max(600).nullable(),
}) satisfies z.ZodType<PlantTuning>;

/** What the editor changes of a grenade launcher's grenades: its rows (`TUNING_FIELDS.grenades`). */
export const grenadeSettingsSchema = groupSchema(TUNING_FIELDS.grenades);

/**
 * What a grenade launcher's grenades do: what the editor changes held to its rows (the blast to
 * the launchers'), the rest to what makes sense for a ball the physics engine moves.
 */
export const grenadeSchema = z.strictObject({
  ...groupShape(TUNING_FIELDS.grenades),
  ...blastShape,
  detonation: z.enum(DETONATIONS as [Detonation, ...Detonation[]]),
  radius: z.number().min(0.02).max(0.5),
  mass: z.number().min(0.01).max(20),
  friction: z.number().min(0).max(2),
  gravityScale: z.number().min(0).max(2),
  spinDamping: z.number().min(0).max(20),
  rollingDrag: z.number().min(0).max(20),
  inherit: z.number().min(0).max(1),
}) satisfies z.ZodType<GrenadeTuning>;

/**
 * What a launcher's rockets do: what the editor changes held to its rows, the rest to what makes
 * sense for a rod the physics engine moves and a motor that lights after it leaves the tube.
 */
export const launcherSchema = z.strictObject({
  ...groupShape(TUNING_FIELDS.launchers),
  ...blastShape,
  motorDelay: z.number().min(0).max(2),
  mass: z.number().min(0.1).max(50),
  dragCoefficient: z.number().min(0).max(2),
  gravityScale: z.number().min(0).max(2),
  backblastAngle: z.number().min(0).max(180),
  backblastThrow: z.number().min(0).max(20),
}) satisfies z.ZodType<LauncherTuning>;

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

/** What a cut shows: a colour and a glow. */
const cutFaceSchema = z.strictObject({ color: colourSchema, glow: colourSchema });

export const enemyDefinitionSchema = z.strictObject({
  id: nameSchema,
  label: z.string().min(1).max(40),
  order: z.number().int(),
  notes: z.string(),
  model: nameSchema,
  clips: clipMapSchema.optional(),
  tuning: enemyTuningSchema,
  hold: holdSchema,
  weapon: nameSchema,
  standIn: z.strictObject({ body: colourSchema, head: colourSchema }),
  cutFace: cutFaceSchema,
  sounds: enemyTypeSoundsSchema,
}) satisfies z.ZodType<EnemyDefinition>;

export const characterDefinitionSchema = z.strictObject({
  id: nameSchema,
  label: z.string().min(1).max(40),
  order: z.number().int(),
  notes: z.string(),
  model: nameSchema,
  clips: clipMapSchema.optional(),
  tuning: groupSchema(TUNING_FIELDS.characters),
  hold: holdSchema,
  holds: z.record(nameSchema, holdSchema).optional(),
  arsenal: z.array(nameSchema).min(1),
  carries: z.strictObject({
    weapons: z.number().int().min(1).max(WEAPON_KEYS.length),
    // Her drones' slots: 0 is a character who flies none.
    drones: z.number().int().min(0).max(MOST_DRONES),
    // Her charges planted at once: 0 is a character who plants none.
    charges: z.number().int().min(0).max(8),
  }),
  loadout: z.strictObject({
    weapons: z.array(nameSchema).min(1).max(WEAPON_KEYS.length),
    // Types of drone by id: one may come again, in no order that means anything.
    drones: z.array(nameSchema).max(MOST_DRONES),
  }),
  // A slot for what a character has for good. None exist yet: an entry is refused.
  specials: z.array(nameSchema).max(0, 'There are no specials yet: the list stays empty.'),
}) satisfies z.ZodType<CharacterDefinition>;

/** How a type of drone flies: one of the kinds `lib/drones.ts` has a rule for. */
const droneMovementSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('orbit') }),
  z.strictObject({ kind: z.literal('follow') }),
]) satisfies z.ZodType<DroneMovement>;

/** Whom a type of drone shoots: one of the kinds `lib/drones.ts` has a rule for. */
const droneTargetingSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('nearest') }),
  z.strictObject({ kind: z.literal('none') }),
]) satisfies z.ZodType<DroneTargeting>;

/** What a type of drone stops: one of the kinds `lib/intercept.ts` has a rule for. */
const droneInterceptorSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('bullets') }),
  z.strictObject({ kind: z.literal('projectiles') }),
]) satisfies z.ZodType<DroneInterceptor>;

/** What else a type of drone can do: one of the kinds `lib/drones.ts` has a rule for. */
const droneAbilitySchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('lift') }),
  z.strictObject({ kind: z.literal('repair') }),
]) satisfies z.ZodType<DroneAbility>;

export const droneDefinitionSchema = z.strictObject({
  id: nameSchema,
  label: z.string().min(1).max(40),
  order: z.number().int(),
  notes: z.string(),
  role: z.enum(DRONE_ROLES),
  movement: droneMovementSchema,
  targeting: droneTargetingSchema,
  // One of a kind at most: a drone keeps one count of ammo a kind, not one a slot.
  interceptors: z
    .array(droneInterceptorSchema)
    .refine(
      (slots) => new Set(slots.map(({ kind }) => kind)).size === slots.length,
      'A drone has one interceptor of a kind at most.',
    ),
  abilities: z.array(droneAbilitySchema),
  // One weapon at most: a drone keeps one time since its last shot, not one a weapon.
  weapons: z.array(nameSchema).max(1, 'A drone carries one weapon at most.'),
  tuning: groupSchema(TUNING_FIELDS.drones),
  look: z.strictObject({
    body: colourSchema,
    idle: colourSchema,
    locked: colourSchema,
    firing: colourSchema,
    repairing: colourSchema,
    off: colourSchema,
  }),
}) satisfies z.ZodType<DroneDefinition>;

export const squadDefinitionSchema = z.strictObject({
  notes: z.string(),
  tuning: groupSchema(TUNING_FIELDS.squad),
}) satisfies z.ZodType<SquadDefinition>;

/** The camera's settings: the workbench's rows (`CAMERA_FIELDS`), so its sliders and this agree. */
export const cameraSettingsSchema = strictGroupSchema(
  CAMERA_FIELDS,
) satisfies z.ZodType<CameraSettings>;

export const cameraDefinitionSchema = z.strictObject({
  notes: z.string(),
  settings: cameraSettingsSchema,
}) satisfies z.ZodType<CameraDefinition>;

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

/**
 * A file's name in a folder of content where it is also the definition's id (`levels/`,
 * `props/`): lowercase letters, digits and dashes, so it can't leave its folder.
 */
export const FILE_ID = /^[a-z0-9][a-z0-9-]*$/;

const fileIdSchema = z.string().regex(FILE_ID, 'Lowercase letters, digits and dashes only.');

/** A weapon: its file is named for its id, as a prop's or a level's is. */
export const weaponDefinitionSchema = z.strictObject({
  id: fileIdSchema,
  label: z.string().min(1).max(40),
  notes: z.string(),
  look: weaponLookSchema,
  model: fileIdSchema.optional(),
  points: weaponPointsSchema,
  shot: shotSchema,
  cutFace: cutFaceSchema,
  tuning: weaponTuningSchema,
  fire: fireSchema,
  hitscan: strictGroupSchema(TUNING_FIELDS.hitscans).optional(),
  magazine: magazineSchema.optional(),
  heat: strictGroupSchema(TUNING_FIELDS.heats).optional(),
  recoil: strictGroupSchema(TUNING_FIELDS.recoils).optional(),
  handling: strictGroupSchema(TUNING_FIELDS.handlings).optional(),
  aim: strictGroupSchema(TUNING_FIELDS.aims).optional(),
  switch: strictGroupSchema(TUNING_FIELDS.switches).optional(),
  launcher: launcherSchema.optional(),
  grenade: grenadeSchema.optional(),
  salvo: strictGroupSchema(TUNING_FIELDS.salvos).optional(),
  throw: throwSchema.optional(),
  plant: plantSchema.optional(),
  shrapnel: strictGroupSchema(TUNING_FIELDS.shrapnels).optional(),
  charge: chargeSchema.optional(),
  scope: strictGroupSchema(TUNING_FIELDS.scopes).optional(),
}) satisfies z.ZodType<WeaponDefinition>;

/** The keys `T` may lack. */
type OptionalKeys<T> = {
  [K in keyof T]-?: Partial<Pick<T, K>> extends Pick<T, K> ? K : never;
}[keyof T];

/** `true` when `A` and `B` have the same keys, and the same of them optional. */
type SameShape<A, B> = [
  | Exclude<keyof A, keyof B>
  | Exclude<keyof B, keyof A>
  | Exclude<OptionalKeys<A>, OptionalKeys<B>>
  | Exclude<OptionalKeys<B>, OptionalKeys<A>>,
] extends [never]
  ? true
  : false;

/**
 * Checked by the typecheck: a weapon is described twice, as `WeaponDefinition` (`lib/` imports no
 * zod schema) and as this schema (built from the editor's rows), and `satisfies` holds them
 * together one way only. This holds the other: a part in one and not the other, or optional in
 * one and not the other, fails `pnpm typecheck`.
 */
export type WeaponSchemaIsItsDefinition = Holds<
  SameShape<z.output<typeof weaponDefinitionSchema>, WeaponDefinition>
>;

export const propDefinitionSchema = z.strictObject({
  id: fileIdSchema,
  label: z.string().min(1).max(40),
  notes: z.string(),
  model: fileIdSchema,
  fit: z.enum(PROP_FITS as [PropFit, ...PropFit[]]),
}) satisfies z.ZodType<PropDefinition>;

/** How big a level may be: the floor runs from -halfExtent to +halfExtent on x and z. */
export const LEVEL_SIZE = { min: 6, max: 60 } as const;

/** Metres on a level: nothing in one is further out than its edge. */
const coordinateSchema = z.number().min(-LEVEL_SIZE.max).max(LEVEL_SIZE.max);

const pointSchema = z.strictObject({
  x: coordinateSchema,
  y: coordinateSchema,
  z: coordinateSchema,
}) satisfies z.ZodType<Vec3>;

/** Whether a box has some size on every axis: its `max` past its `min`. */
function hasSize({ min, max }: Box): boolean {
  return max.x > min.x && max.y > min.y && max.z > min.z;
}

const BOX_MESSAGE = 'A box is bigger than nothing: its max past its min on every axis.';

const blockSchema = z
  .strictObject({
    kind: z.enum(BLOCK_KINDS as [BlockKind, ...BlockKind[]]),
    min: pointSchema,
    max: pointSchema,
    color: colourSchema,
    prop: fileIdSchema.optional(),
  })
  .refine(hasSize, BOX_MESSAGE) satisfies z.ZodType<Block>;

const decorSchema = z
  .strictObject({ prop: fileIdSchema, min: pointSchema, max: pointSchema })
  .refine(hasSize, BOX_MESSAGE) satisfies z.ZodType<Decor>;

/**
 * A level: a `Level` (what the rules play on) with its id, name and notes, the types of enemy it
 * spawns (`'all'`, or their ids) and its decor. A level the rules would not play well on is still
 * valid content: `validateLevel` (`lib/levelChecks.ts`) says what is wrong with it.
 */
export const levelDefinitionSchema = z
  .strictObject({
    id: fileIdSchema,
    name: z.string().min(1).max(40),
    notes: z.string(),
    halfExtent: z.number().min(LEVEL_SIZE.min).max(LEVEL_SIZE.max),
    spawn: pointSchema,
    enemyTypes: z.union([z.literal('all'), z.array(nameSchema).min(1)]),
    blocks: z.array(blockSchema),
    enemies: z.array(z.strictObject({ patrol: z.array(pointSchema).min(1) })),
    decor: z.array(decorSchema),
  })
  .refine(
    ({ spawn, halfExtent }) => Math.abs(spawn.x) < halfExtent && Math.abs(spawn.z) < halfExtent,
    { message: 'The spawn is on the floor: inside its edge.', path: ['spawn'] },
  ) satisfies z.ZodType<LevelDefinition>;

/** The content files as found: each file's path and what it holds, not yet trusted. */
export interface ContentFiles {
  /** Every file in `content/enemies/`: path → its JSON. */
  enemies: Record<string, unknown>;
  /** Every file in `content/characters/`: path → its JSON. */
  characters: Record<string, unknown>;
  /** Every file in `content/drones/`: path → its JSON. */
  drones: Record<string, unknown>;
  squad: unknown;
  camera: unknown;
  sounds: unknown;
  /** Every file in `content/weapons/`: path → its JSON. */
  weapons: Record<string, unknown>;
  /** Every file in `content/props/`: path → its JSON. */
  props: Record<string, unknown>;
  /** Every file in `content/levels/`: path → its JSON. */
  levels: Record<string, unknown>;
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

/** A file's name without its folder and `.json`: `levels/yard.json` → `yard`. */
function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1).replace(/\.json$/, '');
}

/** A definition whose id is its file's name. */
interface Named {
  id: string;
}

interface ReadNamedParams<T extends Named> {
  schema: z.ZodType<T>;
  files: Record<string, unknown>;
  /** What one of them is called in a message: `level`. */
  what: string;
}

/**
 * Every file of a folder where a definition's id is its file's name (`levels/`, `props/`, `drones/`),
 * parsed and sorted by id. Throws on a file that is not valid, or not named for its id.
 */
function readNamed<T extends Named>({ schema, files, what }: ReadNamedParams<T>): T[] {
  return Object.entries(files)
    .map(([path, data]) => {
      const definition = parseFile({ schema, path, data });
      if (definition.id !== fileName(path)) {
        throw new Error(
          `${path} holds the ${what} "${definition.id}": a ${what}'s file is named for its id (${definition.id}.json).`,
        );
      }
      return definition;
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

interface CarriesKnownParams {
  /** The file the definition is in, for the message. */
  path: string;
  /** The weapon it names. */
  weapon: string;
  weapons: readonly WeaponDefinition[];
}

/**
 * Throws, naming the file, when the weapon a character, an enemy or a type of drone names is not
 * one of `weapons`.
 */
function carriesKnown({ path, weapon, weapons }: CarriesKnownParams): void {
  if (!weapons.some(({ id }) => id === weapon)) {
    throw new Error(
      `${path} carries the weapon "${weapon}", which is not in content/weapons/ (there are ${weapons.map(({ id }) => id).join(', ') || 'none'}).`,
    );
  }
}

interface FliesKnownParams {
  /** The file the character is in, for the message. */
  path: string;
  /** The type of drone her loadout names. */
  drone: string;
  drones: readonly DroneDefinition[];
}

/** Throws, naming the file, when a type of drone a character's loadout names is not one of `drones`. */
function fliesKnown({ path, drone, drones }: FliesKnownParams): void {
  if (!drones.some(({ id }) => id === drone)) {
    throw new Error(
      `${path} flies the drone "${drone}", which is not in content/drones/ (there are ${drones.map(({ id }) => id).join(', ') || 'none'}).`,
    );
  }
}

/** A definition with a place among its kind: a type of enemy, a character. */
interface Ordered {
  id: string;
  order: number;
}

interface CheckUniqueParams {
  /** What two of them are called in a message: `types of enemy`. */
  what: string;
}

/** Throws when two of `definitions` have one id, or one place (`order`). */
function checkUnique(definitions: readonly Ordered[], { what }: CheckUniqueParams): void {
  const id = repeated(definitions.map((each) => each.id));
  if (id !== undefined) {
    throw new Error(`Two ${what} have the id "${id}": each needs its own.`);
  }

  const order = repeated(definitions.map((each) => each.order));
  if (order !== undefined) {
    throw new Error(`Two ${what} have the order ${order}: each needs its own place.`);
  }
}

/**
 * The content in `files`, checked: every file parses, the types of enemy, the characters and the
 * types of drone have one id and one place each (`order`), sorted by it, and there is a character
 * and a type of drone at least; weapons, props, levels and types of drone are each in a file named
 * for its id; weapons, props and levels are sorted by it; every weapon a character, an enemy or a
 * type of drone carries is one of them, and every drone a character's own loadout flies a type of
 * drone. Throws on the first file that is wrong, saying which and why.
 */
export function readContent({
  enemies,
  characters,
  drones,
  squad,
  camera,
  sounds,
  weapons,
  props,
  levels,
}: ContentFiles): Content {
  const armoury = readNamed({ schema: weaponDefinitionSchema, files: weapons, what: 'weapon' });
  const read = Object.entries(enemies).map(([path, data]) => ({
    path,
    definition: parseFile({ schema: enemyDefinitionSchema, path, data }),
  }));
  for (const { path, definition } of read) {
    carriesKnown({ path, weapon: definition.weapon, weapons: armoury });
  }
  const types = read.map(({ definition }) => definition).sort((a, b) => a.order - b.order);
  checkUnique(types, { what: 'types of enemy' });

  const fleet = readNamed({ schema: droneDefinitionSchema, files: drones, what: 'drone' }).sort(
    (a, b) => a.order - b.order,
  );
  for (const { id, weapons: carried } of fleet) {
    for (const weapon of carried) {
      carriesKnown({ path: `drones/${id}.json`, weapon, weapons: armoury });
    }
  }
  checkUnique(fleet, { what: 'types of drone' });
  if (fleet.length === 0) {
    throw new Error('There is no type of drone: content/drones/ needs at least one definition.');
  }

  const cast = Object.entries(characters).map(([path, data]) => ({
    path,
    definition: parseFile({ schema: characterDefinitionSchema, path, data }),
  }));
  for (const { path, definition } of cast) {
    for (const weapon of new Set([...definition.arsenal, ...definition.loadout.weapons])) {
      carriesKnown({ path, weapon, weapons: armoury });
    }
    for (const drone of new Set(definition.loadout.drones)) {
      fliesKnown({ path, drone, drones: fleet });
    }
  }
  const playable = cast.map(({ definition }) => definition).sort((a, b) => a.order - b.order);
  checkUnique(playable, { what: 'characters' });
  if (playable.length === 0) {
    throw new Error('There is no character: content/characters/ needs at least one definition.');
  }

  return {
    enemies: types,
    characters: playable,
    weapons: armoury,
    drones: fleet,
    squad: parseFile({ schema: squadDefinitionSchema, path: 'squad.json', data: squad }),
    camera: parseFile({ schema: cameraDefinitionSchema, path: 'camera.json', data: camera }),
    sounds: parseFile({ schema: soundsDefinitionSchema, path: 'sounds.json', data: sounds }),
    props: readNamed({ schema: propDefinitionSchema, files: props, what: 'prop' }),
    levels: readNamed({ schema: levelDefinitionSchema, files: levels, what: 'level' }),
  };
}
