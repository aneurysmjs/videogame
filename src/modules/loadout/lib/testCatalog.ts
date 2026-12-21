import type { SlotRules } from '@/modules/game/lib/slots';
import type { Catalog, StatField } from '@/modules/loadout/lib/catalog';

/**
 * A made-up kind for the picker's tests, knowing nothing of weapons: 40 drones in four groups (a
 * fifth group has none), and the rules of slots of three shapes. Only tests import it.
 */

export const TEST_CATEGORIES = ['scouts', 'guards', 'healers', 'jammers', 'medics'] as const;

export type TestCategory = (typeof TEST_CATEGORIES)[number];

/** Each group's item, singular, for its labels ("Scout 1"). */
const NAMES: Readonly<Record<TestCategory, string>> = {
  scouts: 'Scout',
  guards: 'Guard',
  healers: 'Healer',
  jammers: 'Jammer',
  medics: 'Medic',
};

/** A made-up stat table: two rows, labelled with the weapons' words (any player text would do). */
export const TEST_STATS: readonly StatField[] = [
  { key: 'speed', label: 'loadout.stat.shot_speed', unit: 'loadout.unit.m_per_s', digits: 0 },
  { key: 'range', label: 'loadout.stat.range', unit: 'loadout.unit.m', digits: 1 },
];

/** The ten numbers of each group, from 1. */
const TEN = Array.from({ length: 10 }, (_, n) => n + 1);

/**
 * 40 items, ten in each of the first four groups and none in `medics`, listed across the groups
 * (Scout 1, Guard 1, Healer 1, Jammer 1, Scout 2…) so that showing them by group sorts them. Each
 * has a speed; the odd ones a range too (`range: 2.5` for the first).
 */
export const TEST_CATALOG: Catalog<TestCategory> = {
  categories: TEST_CATEGORIES,
  items: TEN.flatMap((n) =>
    TEST_CATEGORIES.slice(0, 4).map((category, group) => ({
      id: `${category}-${n}`,
      label: `${NAMES[category]} ${n}`,
      category,
      stats: n % 2 === 1 ? { speed: 10 * (group + 1) + n, range: 2.5 * n } : { speed: 10 * n },
    })),
  ),
};

/** Like her keys: one or two, each item once, in order. */
export const TEST_KEY_RULES: SlotRules = { min: 1, max: 2, distinct: true, ordered: true };

/** Three keys, for moves along them. */
export const TEST_THREE_KEYS: SlotRules = { min: 1, max: 3, distinct: true, ordered: true };

/** A drone's bays: none to four, an item in as many as are filled, places meaning nothing. */
export const TEST_BAY_RULES: SlotRules = { min: 0, max: 4, distinct: false, ordered: false };
