import type { MessageKey } from '@/lib/i18n';
import type { Content } from '@/modules/game/lib/content';
import { type DroneKindsParams, droneKindsOf } from '@/modules/game/lib/droneKinds';
import {
  capabilityKinds,
  type DroneCapabilities,
  type DroneCapabilityKind,
  DRONE_ROLES,
  type DroneRole,
} from '@/modules/game/lib/drones';
import {
  findCharacter,
  type LoadoutCheck,
  type LoadoutContent,
  loadoutProblems,
  loadoutRulesOf,
} from '@/modules/game/lib/loadout';
import type { SlotCheck } from '@/modules/game/lib/slots';
import type { Catalog, CatalogItem } from '@/modules/loadout/lib/catalog';
import { droneStats } from '@/modules/loadout/lib/droneStats';
import type { PickProblem } from '@/modules/loadout/lib/picker';

/**
 * Her drones as the picker shows them (the adapter of one kind to the generic picker): every type
 * of drone as a catalog, in groups by role, with each type's numbers and what it does, and a
 * pick's problems worded for a player. Given the content and the tuning, never reading the shipped
 * ones: the screen passes those. Every type there is may be picked by every character who flies
 * drones: there is no list of a character's own.
 */

/**
 * What each kind of capability does, as a line on its type's card: one for its movement, one for
 * its targeting, one for each interceptor, one for each ability. Typed by every kind there is, so a new kind fails to
 * type-check until it has its words.
 */
export const DRONE_CAPABILITY_KEYS: Readonly<Record<DroneCapabilityKind, MessageKey>> = {
  orbit: 'loadout.capability.orbit',
  follow: 'loadout.capability.follow',
  nearest: 'loadout.capability.nearest',
  none: 'loadout.capability.none',
  bullets: 'loadout.capability.bullets',
  projectiles: 'loadout.capability.projectiles',
  lift: 'loadout.capability.lift',
  repair: 'loadout.capability.repair',
};

/**
 * What a type with these capabilities does, a line each (`capabilityKinds`): its movement, its
 * targeting, what it stops, then its abilities.
 */
export function droneLines(capabilities: DroneCapabilities): MessageKey[] {
  return capabilityKinds(capabilities).map((kind) => DRONE_CAPABILITY_KEYS[kind]);
}

export interface DroneCatalogParams {
  /** Every type of drone there is, and the weapons they carry. */
  content: DroneKindsParams['content'];
  /** What their numbers are read through (`droneKindsOf`). */
  tuning: DroneKindsParams['tuning'];
}

/**
 * Every type of drone of `content`, in its order: each by its id and label, in the group of its
 * `role` (the groups are `DRONE_ROLES`, in their order; `groupsOf` leaves out an empty one), with
 * its numbers as tuned (`droneStats` over `droneKindsOf`) and what it does (`droneLines`).
 */
export function droneCatalog({ content, tuning }: DroneCatalogParams): Catalog<DroneRole> {
  const kinds = droneKindsOf({ content, tuning });
  const items = content.drones.map((definition): CatalogItem<DroneRole> => ({
    id: definition.id,
    label: definition.label,
    category: definition.role,
    stats: droneStats(kinds[definition.id]),
    lines: droneLines(definition),
  }));

  return { categories: DRONE_ROLES, items };
}

/** The label of the type of drone `id`, or its id where there is no such type. */
function labelOf({ drones }: Pick<Content, 'drones'>, id: string): string {
  return drones.find((type) => type.id === id)?.label ?? id;
}

/** One type of drone in a pick, and how many slots it fills. */
export interface DroneCount {
  /** Its label: content, not translated. */
  label: string;
  count: number;
}

export interface DronesCountedParams {
  content: Pick<Content, 'drones'>;
}

/**
 * The types of `drones`, in the content's order (not the pick's: places in it mean nothing), each
 * once with the slots it fills. A type there is not is left out: such a pick has a problem, which
 * the screen says instead.
 */
export function dronesCounted(
  drones: readonly string[],
  { content }: DronesCountedParams,
): DroneCount[] {
  return content.drones.flatMap(({ id, label }) => {
    const count = drones.filter((each) => each === id).length;

    return count === 0 ? [] : [{ label, count }];
  });
}

/**
 * A loadout's problem with her drones, as a player reads it. Her drones' checks are a slot's
 * (`droneProblem`): who plays is her weapons' sentence (`weaponPickProblems`), and a beam is a
 * weapon's.
 */
export const DRONE_PROBLEM_KEYS: Readonly<Record<SlotCheck, MessageKey>> = {
  // Not `too_few` and `too_many`: a key ending in a plural form's name is read as that form.
  tooFew: 'loadout.drones.problem.unfilled',
  tooMany: 'loadout.drones.problem.over_slots',
  notOffered: 'loadout.drones.problem.not_offered',
  // Her drones' rules let a type fill many slots (`loadoutRulesOf`): worded all the same.
  repeated: 'loadout.drones.problem.repeated',
};

/** Whether `check` is one a slot makes, which her drones' problems are. */
function isSlotCheck(check: LoadoutCheck): check is SlotCheck {
  return check in DRONE_PROBLEM_KEYS;
}

export interface DronePickProblemsParams {
  content: LoadoutContent;
  /** Who picks, by her id. */
  character: string;
}

/**
 * What is wrong with `drones` as `character`'s pick (her weapons aside), as `loadoutProblems`
 * finds it (the one rule), worded for a player: each problem's text, the number it counts (her
 * slots, for too few and too many) and the labels of the types it is about. None for a pick she
 * may play, and none for a character there is not: her weapons' problems say that.
 */
export function dronePickProblems(
  drones: readonly string[],
  { content, character }: DronePickProblemsParams,
): PickProblem[] {
  const who = findCharacter(content, character);
  const slots = who ? loadoutRulesOf(who).drones.max : undefined;
  const counted: Partial<Record<SlotCheck, number>> = { tooFew: slots, tooMany: slots };

  // Her weapons are no part of this sentence: checked as none, and what is found of them left out.
  return loadoutProblems({ character, weapons: [], drones }, { content }).flatMap(
    ({ part, check, items }) =>
      part === 'drones' && isSlotCheck(check)
        ? [
            {
              message: DRONE_PROBLEM_KEYS[check],
              count: counted[check],
              items: items.map((id) => labelOf(content, id)),
            },
          ]
        : [],
  );
}
