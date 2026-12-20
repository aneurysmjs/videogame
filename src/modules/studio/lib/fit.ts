import { CLIP_FILES, type ClipMap } from '@/modules/game/lib/character';
import type {
  Content,
  EnemyDefinition,
  PlayerDefinition,
  WeaponDefinition,
} from '@/modules/game/lib/content';
import type { EnemyType } from '@/modules/game/lib/enemies';
import { sameData } from '@/modules/game/lib/stableJson';
import { type TuningField, TUNING_FIELDS } from '@/modules/game/lib/tuning';
import {
  type HoldPlace,
  HOLD_FIELDS,
  WEAPON_FIELDS,
  type WeaponFit,
} from '@/modules/game/lib/weapon';
import { findWeapon, heldAt } from '@/modules/game/lib/weaponRegistry';

/**
 * What the workbench's Fit tab changes in a character's definition, and how: its look (height,
 * turn, strides), its hold, which weapon it carries (the player's: the first she carries, on key
 * 1), and which clip plays what (and the player's, where she holds her weapon with a hold of its
 * own); and in the weapon it carries (a definition of its own, which
 * others may carry too), its size and its three points: the grip, the support and the muzzle. Every number has its row in a table the game already has (`TUNING_FIELDS`, `HOLD_FIELDS`,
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
  /** Where the player holds her weapon with a hold of its own, when she has one. */
  ownHold: readonly TuningField[];
}

/**
 * The rows for a kind of character. An enemy has no walk backward of its own (it walks back at
 * its walk's stride), no say in how high it holds its weapon (at its eye, where the rules look
 * for its line of fire), and no weapon held at a place of its own.
 */
export function fitFields(kind: FitKind): FitFields {
  const tuning: readonly TuningField[] =
    kind === 'player' ? TUNING_FIELDS.character : TUNING_FIELDS.enemies;

  return {
    look: tuning.filter((field) => LOOK_KEYS.includes(field.key)),
    hold: kind === 'player' ? HOLD_FIELDS : HOLD_FIELDS.filter((field) => field.key !== 'height'),
    weapon: WEAPON_FIELDS,
    ownHold: kind === 'player' ? HOLD_FIELDS : [],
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
  /**
   * Where she holds her weapon with a hold of its own (`ownHeldOf`, in `PlayerDefinition.holds`):
   * the player's, with one.
   */
  ownHold?: HoldPlace;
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

/** Whether `definition` is the player's: hers carries an arsenal, an enemy's one weapon. */
export function isPlayer(definition: CharacterDefinition): definition is PlayerDefinition {
  return 'arsenal' in definition;
}

/**
 * The weapon a character carries, by its id: an enemy's one, the player's first (on key 1, in her
 * hands as a game starts).
 */
export function carriedWeaponOf(definition: CharacterDefinition): string {
  return isPlayer(definition) ? definition.loadout.weapons[0] : definition.weapon;
}

/**
 * The weapon of hers the Fit tab fits with a hold of its own (her rocket launcher, on her
 * shoulder): the first of her arsenal that has one in `holds`. `undefined` for an enemy, and for a
 * player who holds every weapon at her `hold`.
 */
export function ownHeldOf(definition: CharacterDefinition): string | undefined {
  return isPlayer(definition)
    ? definition.arsenal.find((id) => definition.holds?.[id] !== undefined)
    : undefined;
}

/**
 * `definition` carrying the weapon `id`: an enemy's one weapon, or the player's first (on key 1).
 * Already in her loadout, it trades places with her first; else it takes the first's place, and
 * joins her arsenal if it was not in it.
 */
function carrying<D extends CharacterDefinition>(definition: D, id: string): D {
  if (!isPlayer(definition)) {
    return { ...definition, weapon: id };
  }

  const carried = definition.loadout.weapons;
  const at = carried.indexOf(id);
  const weapons = carried.map((each, index) =>
    index === 0 ? id : index === at ? carried[0] : each,
  );
  const arsenal = definition.arsenal.includes(id)
    ? definition.arsenal
    : [...definition.arsenal, id];

  return { ...definition, arsenal, loadout: { ...definition.loadout, weapons } };
}

/**
 * A definition as the Fit tab's form starts with it, with the weapon it carries, one of
 * `weapons` (one it names that is not there starts as the first). A player with a weapon held at
 * a place of its own starts with that place.
 */
export function fitValuesOf(
  definition: CharacterDefinition,
  kind: FitKind,
  weapons: readonly WeaponDefinition[],
): FitValues {
  const tuning = definition.tuning as unknown as Record<string, number>;
  const clips: ClipMap = definition.clips ?? {};
  const weapon = findWeapon(weapons, carriedWeaponOf(definition)) ?? weapons[0];
  const own = ownHeldOf(definition);
  const ownHold =
    own === undefined || !isPlayer(definition) ? {} : { ownHold: { ...heldAt(definition, own) } };

  return {
    look: Object.fromEntries(fitFields(kind).look.map(({ key }) => [key, tuning[key]])),
    hold: { ...definition.hold },
    weapon: weaponChoiceOf(weapon),
    clips: Object.fromEntries(CLIP_FILES.map((slot) => [slot, clips[slot] ?? ''])),
    ...ownHold,
  };
}

/**
 * `definition` with the form's `values` in it. The clips picked become its `clips`; none picked
 * leaves it without, and the game guesses from the clips' names (`sortClips`). The weapon picked
 * is what it carries (`carrying`); her own-held weapon's hold goes into her `holds`. What the form
 * does not hold (colours, sounds, the rest of the tuning) is the definition's as it was.
 */
export function fitDefinition<D extends CharacterDefinition>(definition: D, values: FitValues): D {
  const picked: ClipMap = Object.fromEntries(
    CLIP_FILES.flatMap((slot) => (values.clips[slot] ? [[slot, values.clips[slot]]] : [])),
  );
  const fitted: D = {
    ...carrying(definition, values.weapon.id),
    tuning: { ...definition.tuning, ...values.look },
    hold: { ...values.hold },
    clips: picked,
  };
  if (Object.keys(picked).length === 0) {
    delete fitted.clips;
  }
  const own = ownHeldOf(definition);
  if (values.ownHold && own !== undefined && isPlayer(fitted)) {
    fitted.holds = { ...fitted.holds, [own]: { ...values.ownHold } };
  }

  return fitted;
}

/**
 * Which of the player's weapons the preview shows: the one she carries first, or her weapon with a
 * hold of its own.
 */
export type InHand = 'weapon' | 'ownHeld';

/** The form's values before a change, and after it. */
export interface FitChange {
  before: FitValues;
  after: FitValues;
}

/**
 * Which weapon a change is seen on: her own-held weapon when where she holds it moved; the weapon
 * she carries when its hold, which it is or its size and points did; `null` for anything else
 * (her look, her clips), seen on either.
 */
export function shownBy({ before, after }: FitChange): InHand | null {
  if (!sameData(before.ownHold, after.ownHold)) {
    return 'ownHeld';
  }

  return sameData(before.hold, after.hold) && sameData(before.weapon, after.weapon)
    ? null
    : 'weapon';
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
