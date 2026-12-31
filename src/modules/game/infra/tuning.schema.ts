import { z } from 'zod';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import {
  animationSoundSchema,
  behaviourSoundSchema,
  blastShapeTuningSchema,
  chargeTuningSchema,
  enemyTuningSchema,
  enemyTypeSoundsSchema,
  fireSettingsSchema,
  aimTuningSchema,
  switchTuningSchema,
  grenadeSettingsSchema,
  groupSchema,
  handlingTuningSchema,
  heatTuningSchema,
  hitscanTuningSchema,
  launcherTuningSchema,
  magazineTuningSchema,
  recoilTuningSchema,
  salvoTuningSchema,
  scopeTuningSchema,
  settingSchema,
  plantSettingsSchema,
  shrapnelTuningSchema,
  throwSettingsSchema,
  weaponTuningSchema,
} from '@/modules/game/infra/content.schema';
import type { CharacterTunings } from '@/modules/game/lib/character';
import type { DroneTunings, SquadTuning } from '@/modules/game/lib/drones';
import type { EnemyTunings } from '@/modules/game/lib/enemies';
import {
  ANIMATION_PARTS,
  type EnemySounds,
  type EnemyTypeSounds,
  SOUND_LIMITS,
} from '@/modules/game/lib/enemySounds';
import type { BlastShape, BlastShapeTunings } from '@/modules/game/lib/explosions';
import type { FireSettings, FireSettingTunings } from '@/modules/game/lib/fire';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import {
  type Tuning,
  type TuningField,
  TUNING_FIELDS,
  type WeaponGroup,
} from '@/modules/game/lib/tuning';
import type { WeaponTuning, WeaponTunings } from '@/modules/game/lib/weapon';

/**
 * What a valid tuning is, built from the editor's table (`TUNING_FIELDS`): each setting a number
 * within its range, and a whole number where its step is, for every type of enemy and every
 * weapon the content has (`DEFAULT_TUNING`, `infra/content.ts`). The editor's form validates with
 * it; anything else that accepts a tuning (saving it, a server route) must parse the same schema.
 */

/** The ids of the characters, in order. */
const CHARACTERS = Object.keys(DEFAULT_TUNING.characters);
/** The ids of the types of drone, in order. */
const DRONES = Object.keys(DEFAULT_TUNING.drones);
/** The ids of the types of enemy, in order. */
const TYPES = Object.keys(DEFAULT_TUNING.enemies);
/** The ids of the weapons that fire shots (a beam fires none: what its shots do is not tuned). */
const WEAPONS = Object.keys(DEFAULT_TUNING.weapons);
/** The ids of every weapon: each has a fire rate. */
const FIRES = Object.keys(DEFAULT_TUNING.fires);
/** The ids of the weapons that hit at once. */
const HITSCANS = Object.keys(DEFAULT_TUNING.hitscans);
/** The ids of the weapons that are launchers. */
const LAUNCHERS = Object.keys(DEFAULT_TUNING.launchers);
/** The ids of the weapons with a magazine. */
const MAGAZINES = Object.keys(DEFAULT_TUNING.magazines);
/** The ids of the weapons with a heat. */
const HEATS = Object.keys(DEFAULT_TUNING.heats);
/** The ids of the weapons with a recoil. */
const RECOILS = Object.keys(DEFAULT_TUNING.recoils);
/** The ids of the weapons with a handling. */
const HANDLINGS = Object.keys(DEFAULT_TUNING.handlings);
/** The ids of the weapons with an aim. */
const AIMS = Object.keys(DEFAULT_TUNING.aims);
/** The ids of the weapons with a switch. */
const SWITCHES = Object.keys(DEFAULT_TUNING.switches);
/** The ids of the weapons that fire grenades. */
const GRENADES = Object.keys(DEFAULT_TUNING.grenades);
/** The ids of the weapons whose file shapes their blast. */
const BLASTS = Object.keys(DEFAULT_TUNING.blasts);
/** The ids of the weapons whose burst throws shrapnel. */
const SHRAPNELS = Object.keys(DEFAULT_TUNING.shrapnels);
/** The ids of the weapons she throws by hand. */
const THROWS = Object.keys(DEFAULT_TUNING.throws);
/** The ids of the weapons she plants. */
const PLANTS = Object.keys(DEFAULT_TUNING.plants);
/** The ids of the weapons that charge a salvo. */
const SALVOS = Object.keys(DEFAULT_TUNING.salvos);
/** The ids of the weapons that fire on a charge of their own. */
const CHARGES = Object.keys(DEFAULT_TUNING.charges);
/** The ids of the weapons with a scope. */
const SCOPES = Object.keys(DEFAULT_TUNING.scopes);

/**
 * The ids a tuning has settings for: the characters, the types of enemy, the weapons, and those of
 * the weapons that hit at once, are launchers, have a magazine, a recoil, a handling, an aim, a
 * switch, fire grenades, charge a salvo, fire on a charge of their own, or have a scope.
 */
export interface TuningIds {
  characters: readonly string[];
  /** The types of drone. */
  drones: readonly string[];
  types: readonly string[];
  /** The weapons that fire shots. */
  weapons: readonly string[];
  /** Every weapon, each with a fire rate: the weapons that fire shots, unless given. */
  fires?: readonly string[];
  /** The weapons that hit at once: none, unless given. */
  hitscans?: readonly string[];
  /** The weapons that are launchers. */
  launchers: readonly string[];
  /** The weapons with a magazine: none, unless given. */
  magazines?: readonly string[];
  /** The weapons with a heat: none, unless given. */
  heats?: readonly string[];
  /** The weapons with a recoil: none, unless given. */
  recoils?: readonly string[];
  /** The weapons with a handling: none, unless given. */
  handlings?: readonly string[];
  /** The weapons with an aim: none, unless given. */
  aims?: readonly string[];
  /** The weapons with a switch: none, unless given. */
  switches?: readonly string[];
  /** The weapons that fire grenades: none, unless given. */
  grenades?: readonly string[];
  /** The weapons whose file shapes their blast: none, unless given. */
  blasts?: readonly string[];
  /** The weapons whose burst throws shrapnel: none, unless given. */
  shrapnels?: readonly string[];
  /** The weapons she throws by hand: none, unless given. */
  throws?: readonly string[];
  /** The weapons she plants: none, unless given. */
  plants?: readonly string[];
  /** The weapons that charge a salvo: none, unless given. */
  salvos?: readonly string[];
  /** The weapons that fire on a charge of their own: none, unless given. */
  charges?: readonly string[];
  /** The weapons with a scope: none, unless given. */
  scopes?: readonly string[];
}

/** An object of `schema` for each id of `ids`. */
function byId<S extends z.ZodType>(ids: readonly string[], schema: S) {
  return z.object(Object.fromEntries(ids.map((id) => [id, schema])) as Record<string, S>);
}

/**
 * A tuning for these characters, types of enemy, weapons and launchers (ids): each with every
 * setting, a type its sounds.
 */
export function tuningSchemaFor({
  characters,
  drones,
  types,
  weapons,
  fires = weapons,
  hitscans = [],
  launchers,
  magazines = [],
  heats = [],
  recoils = [],
  handlings = [],
  aims = [],
  switches = [],
  grenades = [],
  blasts = [],
  shrapnels = [],
  salvos = [],
  throws = [],
  plants = [],
  charges = [],
  scopes = [],
}: TuningIds) {
  return z.object({
    // Every character, each with the same settings.
    characters: byId(characters, groupSchema(TUNING_FIELDS.characters)),
    // Every type of drone, each with the same settings, and what their squad shares.
    drones: byId(drones, groupSchema(TUNING_FIELDS.drones)),
    squad: groupSchema(TUNING_FIELDS.squad),
    // Every type of enemy, each with the same settings.
    enemies: z.object(Object.fromEntries(types.map((type) => [type, enemyTuningSchema]))),
    enemySounds: z.object(Object.fromEntries(types.map((type) => [type, enemyTypeSoundsSchema]))),
    // Every weapon that fires shots, likewise, and how often each weapon fires.
    weapons: z.object(Object.fromEntries(weapons.map((weapon) => [weapon, weaponTuningSchema]))),
    fires: byId(fires, fireSettingsSchema),
    hitscans: byId(hitscans, hitscanTuningSchema),
    // Every launcher, likewise.
    launchers: z.object(
      Object.fromEntries(launchers.map((launcher) => [launcher, launcherTuningSchema])),
    ),
    // And the weapons with a magazine, a heat, a recoil, a handling, an aim, a switch, grenades, a
    // salvo, a charge, or a scope.
    magazines: byId(magazines, magazineTuningSchema),
    heats: byId(heats, heatTuningSchema),
    recoils: byId(recoils, recoilTuningSchema),
    handlings: byId(handlings, handlingTuningSchema),
    aims: byId(aims, aimTuningSchema),
    switches: byId(switches, switchTuningSchema),
    grenades: byId(grenades, grenadeSettingsSchema),
    blasts: byId(blasts, blastShapeTuningSchema),
    shrapnels: byId(shrapnels, shrapnelTuningSchema),
    salvos: byId(salvos, salvoTuningSchema),
    throws: byId(throws, throwSettingsSchema),
    plants: byId(plants, plantSettingsSchema),
    charges: byId(charges, chargeTuningSchema),
    scopes: byId(scopes, scopeTuningSchema),
  }) satisfies z.ZodType<Tuning>;
}

/** A tuning for the characters, the types of enemy, the weapons and the launchers the game ships with. */
export const tuningSchema = tuningSchemaFor({
  characters: CHARACTERS,
  drones: DRONES,
  types: TYPES,
  weapons: WEAPONS,
  fires: FIRES,
  hitscans: HITSCANS,
  launchers: LAUNCHERS,
  magazines: MAGAZINES,
  heats: HEATS,
  recoils: RECOILS,
  handlings: HANDLINGS,
  aims: AIMS,
  switches: SWITCHES,
  grenades: GRENADES,
  blasts: BLASTS,
  shrapnels: SHRAPNELS,
  salvos: SALVOS,
  throws: THROWS,
  plants: PLANTS,
  charges: CHARGES,
  scopes: SCOPES,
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

interface ReadCharactersParams {
  /** The characters' group as saved. */
  values: Values;
  /** The one character's group (`character`), as saved while there was one. */
  before: Values;
}

/**
 * Each character's settings as saved, by her id, setting by setting. Saved while there was one
 * character, they were one group (`character`), and those are the first character's
 * (`defaultCharacter`): a setting saved for her since wins.
 */
function readCharacters({ values, before }: ReadCharactersParams): CharacterTunings {
  const first = defaultCharacter(CONTENT).id;

  return Object.fromEntries(
    CHARACTERS.map((id) => [
      id,
      readGroup(TUNING_FIELDS.characters, {
        values: { ...(id === first ? before : undefined), ...(values?.[id] as Values) },
        defaults: DEFAULT_TUNING.characters[id],
      }),
    ]),
  );
}

/**
 * What a drone's settings held that is no row of a type's or the squad's now: the seconds between
 * its shots, its weapon's rate since drones carry weapons (`savedDroneRate`), and how many flew,
 * which her loadout says since drones came into it (read as nothing).
 */
const FORMER_DRONE_KEYS: readonly string[] = ['fireInterval', 'count'];

/**
 * Whether the drones' group (as saved) is from before there were types of drone: one group of
 * every drone's settings, the squad's (`volleyGap`, and `count` then) among them, right in `drones`.
 */
function savedBeforeDroneTypes(values: Values): boolean {
  const keys = [...TUNING_FIELDS.drones, ...TUNING_FIELDS.squad].map(({ key }): string => key);

  return values !== undefined && [...keys, ...FORMER_DRONE_KEYS].some((key) => key in values);
}

/**
 * Each type of drone's settings as saved, by its id. Saved before there were types, they were one
 * group (`drones`, with the squad's in it), and those are the first type's.
 */
function savedDroneTypes(values: Values): Record<string, Values> {
  const before = savedBeforeDroneTypes(values);

  return Object.fromEntries(
    DRONES.map((id, index) => [
      id,
      before ? (index === 0 ? values : undefined) : (values?.[id] as Values),
    ]),
  );
}

/** Each type of drone's settings as saved, by its id, setting by setting (`savedDroneTypes`). */
function readDrones(values: Values): DroneTunings {
  const saved = savedDroneTypes(values);

  return Object.fromEntries(
    DRONES.map((id) => [
      id,
      readGroup(TUNING_FIELDS.drones, { values: saved[id], defaults: DEFAULT_TUNING.drones[id] }),
    ]),
  );
}

interface ReadSquadParams {
  /** The squad's group as saved. */
  values: Values;
  /** The drones' group as saved: where the squad's settings were before there were types. */
  drones: Values;
}

/**
 * The squad's settings as saved, setting by setting: where they are saved now (`squad`), else in
 * the drones' one group, saved before there were types of drone, else their defaults.
 */
function readSquad({ values, drones }: ReadSquadParams): SquadTuning {
  return readGroup(TUNING_FIELDS.squad, {
    values: { ...(savedBeforeDroneTypes(drones) ? drones : undefined), ...values },
    defaults: DEFAULT_TUNING.squad,
  });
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

/**
 * Points of health a hit on an enemy was worth while their health was counted in hits (until phase
 * 8 of the weapon spec): what a type's `maxHealth` saved then is read with.
 */
const POINTS_A_HIT = 25;

/**
 * One type's settings as saved, its health in points: saved while health was counted in hits, as
 * `maxHealth`, it is read as that many hits' worth (`POINTS_A_HIT`). A `health` saved wins.
 */
function inPoints(values: Values): Values {
  return values === undefined || 'health' in values || typeof values.maxHealth !== 'number'
    ? values
    : { ...values, health: values.maxHealth * POINTS_A_HIT };
}

/** Whether `enemies` (the group as saved) was saved while their health was counted in hits. */
function savedInHits(enemies: Values): boolean {
  return Object.values(savedTypes(enemies)).some(
    (values) => values !== undefined && !('health' in values) && 'maxHealth' in values,
  );
}

/** The enemies' settings as saved: each type's own, its health in points. */
function readEnemies(values: Values): EnemyTunings {
  const saved = savedTypes(values);

  return Object.fromEntries(
    TYPES.map((type) => [
      type,
      readGroup(TUNING_FIELDS.enemies, {
        values: inPoints(saved[type]),
        defaults: DEFAULT_TUNING.enemies[type],
      }),
    ]),
  ) as EnemyTunings;
}

interface ReadWeaponsParams {
  /** The weapons' group as saved. */
  values: Values;
  /** The enemies' group as saved: it says whether their health was counted in hits then. */
  enemies: Values;
}

interface IdleDamageParams {
  weapon: string;
  /** The enemies' group as saved. */
  enemies: Values;
}

/**
 * The weapons there still are that an enemy carried while the enemies' health was counted in hits
 * (until phase 8 of the weapon spec): their damage hurt her then as it does now. The soldiers'
 * and the runners' single-shot rifles did too, and are gone; the assault rifle they carry now was
 * hers alone then.
 */
const CARRIED_IN_HITS: readonly string[] = ['rocket-launcher'];

/**
 * A weapon's settings as saved, without the damage of one no enemy carried when it was saved while
 * the enemies' health was counted in hits (`CARRIED_IN_HITS`): her shots took a hit off an enemy
 * then, and a grenade's square hit another, whatever their damage was set to, so it did nothing.
 */
function withoutIdleDamage(saved: Values, { weapon, enemies }: IdleDamageParams): Values {
  if (saved === undefined || CARRIED_IN_HITS.includes(weapon) || !savedInHits(enemies)) {
    return saved;
  }

  const { damage: _unread, ...rest } = saved;

  return rest;
}

/**
 * The weapons' settings as saved, setting by setting: each where it is saved now
 * (`weapons.<id>.<key>`), else its default. The damage of a weapon of hers saved before the
 * enemies' health was in points is its default (`withoutIdleDamage`). What an enemy's bolt did,
 * saved before weapons were content (a type's `boltSpeed` and `boltDamage`), is read by nothing:
 * it tuned the single-shot rifle that type carried then, and those are gone.
 */
function readWeapons({ values, enemies }: ReadWeaponsParams): WeaponTunings {
  return Object.fromEntries(
    WEAPONS.map((weapon) => [
      weapon,
      readGroup<WeaponTuning>(TUNING_FIELDS.weapons, {
        values: withoutIdleDamage(values?.[weapon] as Values, { weapon, enemies }),
        defaults: DEFAULT_TUNING.weapons[weapon],
      }),
    ]),
  );
}

interface ReadFiresParams {
  /** The fires' group as saved. */
  values: Values;
  /** The launchers' and the grenades' groups as saved: where a weapon's wait was before. */
  launchers: Values;
  grenades: Values;
  /** The drones' group as saved: where a drone's weapon's wait was, before drones carried one. */
  drones: Values;
}

/** A fire rate from the seconds between two shots as saved (60 over them, to the nearest), or nothing. */
function rateOf(seconds: unknown): Values {
  return typeof seconds === 'number' && seconds > 0
    ? { rate: Math.round(60 / seconds) }
    : undefined;
}

/**
 * A weapon's rate as saved before drones carried weapons: the `fireInterval` (seconds between one
 * drone's shots) of the first type of drone in order that carries it and has one saved, as a rate
 * (`rateOf`). Nothing for a weapon no type of drone carries.
 */
function savedDroneRate(drones: Values, weapon: string): Values {
  const saved = savedDroneTypes(drones);

  return CONTENT.drones
    .filter((type) => type.weapons.includes(weapon))
    .map(({ id }) => rateOf(saved[id]?.fireInterval))
    .find((rate) => rate !== undefined);
}

/**
 * How fast each weapon fires, as saved, setting by setting: where it is saved now
 * (`fires.<id>.rate`), else where it was before every weapon had one (a launcher's or a grenade
 * launcher's `cooldown`, the seconds between two: 60 over it is the shots a minute, to the
 * nearest), or before drones carried weapons (the `fireInterval` of a type of drone that carries
 * it, read the same: `savedDroneRate`), else its default.
 */
function readFires({ values, launchers, grenades, drones }: ReadFiresParams): FireSettingTunings {
  const cooldownOf = (group: Values, weapon: string): Values =>
    rateOf((group?.[weapon] as Values)?.cooldown);

  return Object.fromEntries(
    FIRES.map((weapon) => [
      weapon,
      readGroup<FireSettings>(TUNING_FIELDS.fires, {
        values: {
          ...savedDroneRate(drones, weapon),
          ...cooldownOf(launchers, weapon),
          ...cooldownOf(grenades, weapon),
          ...(values?.[weapon] as Values),
        },
        defaults: DEFAULT_TUNING.fires[weapon],
      }),
    ]),
  );
}

/** The weapons' groups whose every setting is a row: all but those read on their own. */
type RowGroup = Exclude<WeaponGroup, 'weapons' | 'fires' | 'blasts'>;

/** The ids that have settings in each of the weapons' groups past the weapons' and the fires'. */
const IDS_OF: Record<RowGroup, readonly string[]> = {
  hitscans: HITSCANS,
  launchers: LAUNCHERS,
  magazines: MAGAZINES,
  heats: HEATS,
  recoils: RECOILS,
  handlings: HANDLINGS,
  aims: AIMS,
  switches: SWITCHES,
  grenades: GRENADES,
  shrapnels: SHRAPNELS,
  salvos: SALVOS,
  throws: THROWS,
  plants: PLANTS,
  charges: CHARGES,
  scopes: SCOPES,
};

/**
 * One of the weapons' groups as saved (a launcher's rockets, a magazine, a recoil, a grenade
 * launcher's grenades, its salvo), each weapon's setting by setting: a bad or missing one is its
 * default, and a group saved before it existed is all defaults.
 */
function readByWeapon<G extends RowGroup>(group: G, values: Values): Tuning[G] {
  return Object.fromEntries(
    IDS_OF[group].map((id) => [
      id,
      readGroup(TUNING_FIELDS[group], {
        values: values?.[id] as Values,
        defaults: DEFAULT_TUNING[group][id],
      }),
    ]),
  ) as Tuning[G];
}

/**
 * The shapes of the blasts as saved, each weapon's setting by setting: its row as any group's, and
 * its curve, a word, on its own.
 */
function readBlasts(values: Values): BlastShapeTunings {
  return Object.fromEntries(
    BLASTS.map((id) => {
      const saved = values?.[id] as Values;
      const defaults = DEFAULT_TUNING.blasts[id];
      const falloff = blastShapeTuningSchema.shape.falloff.safeParse(saved?.falloff);
      const row = readGroup<Pick<BlastShape, 'innerRadius'>>(TUNING_FIELDS.blasts, {
        values: saved,
        defaults,
      });

      return [
        id,
        {
          innerRadius: row.innerRadius,
          falloff: falloff.success ? falloff.data : defaults.falloff,
        },
      ];
    }),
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
 * a bolt's speed and damage saved before weapons were content are its weapon's, a launcher's
 * cooldown saved before every weapon had a `fire` is that weapon's rate (60 over it), an
 * enemy's health saved in hits (`maxHealth`) is read in points, her weapons' damage saved then
 * being their defaults, the one character's settings saved before there were characters
 * (`character`) are the first character's, the drones' one group saved before there were
 * types of drone is the first type's, its gap between turns the squad's, a type of drone's
 * `fireInterval` saved before drones carried weapons is its weapon's rate (60 over it), and how
 * many drones flew (`count`, the squad's or the drones' one group's), saved before her loadout
 * said it, is read as nothing.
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
  /** A group as saved: one of a tuning's, or the one character's, saved before there were more. */
  const groupOf = (name: keyof Tuning | 'character'): Values => {
    const value = (saved as Record<string, unknown> | null | undefined)?.[name];
    return typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)
      : undefined;
  };

  return {
    characters: readCharacters({ values: groupOf('characters'), before: groupOf('character') }),
    drones: readDrones(groupOf('drones')),
    squad: readSquad({ values: groupOf('squad'), drones: groupOf('drones') }),
    enemies: readEnemies(groupOf('enemies')),
    enemySounds: readEnemySounds(groupOf('enemySounds')),
    weapons: readWeapons({ values: groupOf('weapons'), enemies: groupOf('enemies') }),
    fires: readFires({
      values: groupOf('fires'),
      launchers: groupOf('launchers'),
      grenades: groupOf('grenades'),
      drones: groupOf('drones'),
    }),
    hitscans: readByWeapon('hitscans', groupOf('hitscans')),
    launchers: readByWeapon('launchers', groupOf('launchers')),
    magazines: readByWeapon('magazines', groupOf('magazines')),
    heats: readByWeapon('heats', groupOf('heats')),
    recoils: readByWeapon('recoils', groupOf('recoils')),
    handlings: readByWeapon('handlings', groupOf('handlings')),
    aims: readByWeapon('aims', groupOf('aims')),
    switches: readByWeapon('switches', groupOf('switches')),
    grenades: readByWeapon('grenades', groupOf('grenades')),
    blasts: readBlasts(groupOf('blasts')),
    shrapnels: readByWeapon('shrapnels', groupOf('shrapnels')),
    salvos: readByWeapon('salvos', groupOf('salvos')),
    throws: readByWeapon('throws', groupOf('throws')),
    plants: readByWeapon('plants', groupOf('plants')),
    charges: readByWeapon('charges', groupOf('charges')),
    scopes: readByWeapon('scopes', groupOf('scopes')),
  };
}
