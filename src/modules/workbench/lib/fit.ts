import { CLIP_FILES, type ClipMap } from '@/modules/game/lib/character';
import type {
  Content,
  EnemyDefinition,
  PlayerDefinition,
  WeaponDefinition,
} from '@/modules/game/lib/content';
import type { EnemyType } from '@/modules/game/lib/enemies';
import { type TuningField, TUNING_FIELDS } from '@/modules/game/lib/tuning';
import {
  type HoldPlace,
  HOLD_FIELDS,
  WEAPON_FIELDS,
  type WeaponFit,
} from '@/modules/game/lib/weapon';

/**
 * What the workbench's Fit tab changes in a character's definition, and how: its look (height,
 * turn, strides), its hold, which weapon it carries, and which clip plays what; and in the weapon
 * it carries (a definition of its own, which others may carry too), its size and its three
 * points: the grip, the support and the muzzle. Every number has its row in a table the game already has (`TUNING_FIELDS`, `HOLD_FIELDS`,
 * `WEAPON_FIELDS`): the sliders are drawn from those rows, and the schemas are built from them.
 */

/** The player. */
export interface PlayerSubject {
  kind: 'player';
}

/** A type of enemy, by its id. */
export interface EnemySubject {
  kind: 'enemy';
  id: EnemyType;
}

/** A character the workbench fits. */
export type FitSubject = PlayerSubject | EnemySubject;

export type FitKind = FitSubject['kind'];

/** A character's definition: the player's, or a type of enemy's. */
export type CharacterDefinition = PlayerDefinition | EnemyDefinition;

/** What of a character's tuning is its look: how its model is drawn, and how its clips keep pace. */
const LOOK_KEYS: readonly string[] = ['height', 'turn', 'stride', 'runStride', 'backStride'];

/** The rows the Fit tab draws for a kind of character, by group. */
export interface FitFields {
  look: readonly TuningField[];
  hold: readonly TuningField[];
  weapon: readonly TuningField[];
}

/**
 * The rows for a kind of character. An enemy has no walk backward of its own (it walks back at
 * its walk's stride), and no say in how high it holds its weapon: at its eye, where the rules
 * look for its line of fire.
 */
export function fitFields(kind: FitKind): FitFields {
  const tuning: readonly TuningField[] =
    kind === 'player' ? TUNING_FIELDS.character : TUNING_FIELDS.enemies;

  return {
    look: tuning.filter((field) => LOOK_KEYS.includes(field.key)),
    hold: kind === 'player' ? HOLD_FIELDS : HOLD_FIELDS.filter((field) => field.key !== 'height'),
    weapon: WEAPON_FIELDS,
  };
}

/** Each of `CLIP_FILES`, and the clip of the model it plays: `''` for none. */
export type ClipChoices = Record<string, string>;

/** The weapon a character carries, by its id, and that weapon's size and points. */
export interface WeaponChoice extends WeaponFit {
  id: string;
}

/** What the Fit tab's form holds: a character's definition, as far as it is fitted. */
export interface FitValues {
  /** Its look: the rows of `fitFields(kind).look`. */
  look: Record<string, number>;
  hold: HoldPlace;
  weapon: WeaponChoice;
  clips: ClipChoices;
}

/** The key the definition a subject names is kept under, for lists and keys. */
export function subjectKey(subject: FitSubject): string {
  return subject.kind === 'player' ? 'player' : `enemies/${subject.id}`;
}

/** The definition `subject` names in `content`, or `null` when there is no such type. */
export function definitionOf(content: Content, subject: FitSubject): CharacterDefinition | null {
  return subject.kind === 'player'
    ? content.player
    : (content.enemies.find(({ id }) => id === subject.id) ?? null);
}

/** A subject and a definition for it. */
export interface SubjectDefinition {
  subject: FitSubject;
  definition: CharacterDefinition;
}

/** `content` with `subject`'s definition replaced by `definition`. */
export function withDefinition(
  content: Content,
  { subject, definition }: SubjectDefinition,
): Content {
  if (subject.kind === 'player') {
    return { ...content, player: definition as PlayerDefinition };
  }

  return {
    ...content,
    enemies: content.enemies.map((each) =>
      each.id === subject.id ? (definition as EnemyDefinition) : each,
    ),
  };
}

/** `content` with `weapon` in place of the weapon with its id. */
export function withWeapon(content: Content, weapon: WeaponDefinition): Content {
  return {
    ...content,
    weapons: content.weapons.map((each) => (each.id === weapon.id ? weapon : each)),
  };
}

/** A weapon as the form's weapon group holds it: its id, its size and its three points. */
export function weaponChoiceOf({ id, look, points }: WeaponDefinition): WeaponChoice {
  return { id, bulk: look.bulk, grip: points.grip, support: points.support, muzzle: points.muzzle };
}

/**
 * A definition as the Fit tab's form starts with it, with the weapon it carries, one of
 * `weapons` (one it names that is not there starts as the first).
 */
export function fitValuesOf(
  definition: CharacterDefinition,
  kind: FitKind,
  weapons: readonly WeaponDefinition[],
): FitValues {
  const tuning = definition.tuning as unknown as Record<string, number>;
  const clips: ClipMap = definition.clips ?? {};
  const weapon = weapons.find(({ id }) => id === definition.weapon) ?? weapons[0];

  return {
    look: Object.fromEntries(fitFields(kind).look.map(({ key }) => [key, tuning[key]])),
    hold: { ...definition.hold },
    weapon: weaponChoiceOf(weapon),
    clips: Object.fromEntries(CLIP_FILES.map((slot) => [slot, clips[slot] ?? ''])),
  };
}

/**
 * `definition` with the form's `values` in it. The clips picked become its `clips`; none picked
 * leaves it without, and the game guesses from the clips' names (`sortClips`). What the form
 * does not hold (colours, sounds, the rest of the tuning) is the definition's as it was.
 */
export function fitDefinition<D extends CharacterDefinition>(definition: D, values: FitValues): D {
  const picked: ClipMap = Object.fromEntries(
    CLIP_FILES.flatMap((slot) => (values.clips[slot] ? [[slot, values.clips[slot]]] : [])),
  );
  const fitted: D = {
    ...definition,
    tuning: { ...definition.tuning, ...values.look },
    hold: { ...values.hold },
    weapon: values.weapon.id,
    clips: picked,
  };
  if (Object.keys(picked).length === 0) {
    delete fitted.clips;
  }

  return fitted;
}

/**
 * `weapon` with the form's size and points in it (`values`, of the weapon with its id). What the
 * form does not hold (its colours, its shots, what they do) is the weapon's as it was.
 */
export function fitWeapon(weapon: WeaponDefinition, values: WeaponFit): WeaponDefinition {
  return {
    ...weapon,
    look: { ...weapon.look, bulk: values.bulk },
    points: { grip: values.grip, support: values.support, muzzle: values.muzzle },
  };
}
