/**
 * Slots filled from a pool of items, by their ids: the rules of a pick, and the edits a screen
 * makes to one. Her weapons on her keys are one set of slots (`loadoutRulesOf`); a drone's bays
 * will be another. Nothing here knows what the items are.
 *
 * A pick is a list of ids, slots filled from the first with no gaps: the first id is in slot 0
 * (her key 1), the next in slot 1, and so on.
 */

/** How a set of slots may be filled. */
export interface SlotRules {
  /** Items at least: fewer is no whole pick (`slotProblems`), though an edit may leave one so. */
  min: number;
  /** Items at most: how many slots there are. No edit fills more. */
  max: number;
  /**
   * Each item in one slot at most (her weapons: what one has been through is kept by its id), or
   * one item in as many as are filled (a drone's bays).
   */
  distinct: boolean;
  /**
   * Whether a slot's place means something (her keys: the first on 1). Where it does not, the
   * slots are a bag, and moving an item from one to another changes nothing (`putInSlot`,
   * `swapSlots`).
   */
  ordered: boolean;
}

/**
 * What may be wrong with a pick: fewer items than its rules' `min` or more than their `max`, an
 * item not among those offered, or one in two slots where each is in one.
 */
export type SlotCheck = 'tooFew' | 'tooMany' | 'notOffered' | 'repeated';

export interface SlotProblem {
  check: SlotCheck;
  /** The item it is about (one not offered, one in two slots); `null` for how many there are. */
  item: string | null;
}

export interface SlotProblemsParams {
  rules: SlotRules;
  /** The items it may be filled from, by their ids. */
  offered: readonly string[];
}

/** Each value of `values` that comes again after its first, once, in order. */
function repeatedIn(values: readonly string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

/**
 * What is wrong with `picked` under `rules`, from `offered`: how many it holds, then each item not
 * offered and each in two slots (where each is in one), once and in order. None for a whole pick.
 */
export function slotProblems(
  picked: readonly string[],
  { rules, offered }: SlotProblemsParams,
): SlotProblem[] {
  const problems: SlotProblem[] = [];

  if (picked.length < rules.min) {
    problems.push({ check: 'tooFew', item: null });
  }
  if (picked.length > rules.max) {
    problems.push({ check: 'tooMany', item: null });
  }
  for (const item of new Set(picked.filter((each) => !offered.includes(each)))) {
    problems.push({ check: 'notOffered', item });
  }
  if (rules.distinct) {
    for (const item of repeatedIn(picked)) {
      problems.push({ check: 'repeated', item });
    }
  }

  return problems;
}

/** Whether `slot` is one of the slots `rules` has: a whole number from 0 to below `max`. */
function isSlot(slot: number, rules: SlotRules): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot < rules.max;
}

/** `picked` with the items in slots `a` and `b` changing places. Both are filled. */
function swapped(picked: readonly string[], a: number, b: number): string[] {
  return picked.map((item, at) => (at === a ? picked[b] : at === b ? picked[a] : item));
}

export interface PutInSlotParams {
  /** The item, by its id. */
  item: string;
  /** The slot, from 0 (her key 1). An empty one is the first after the filled. */
  slot: number;
  rules: SlotRules;
}

/**
 * `picked` with `item` put in `slot`: in place of the item there, or, into an empty slot, after the
 * last filled (slots fill with no gaps). Where each item is in one slot and `item` is in another
 * already, the two change places (into an empty slot, it moves last); where places mean nothing
 * (`ordered`), it stays where it is. A slot the rules do not have changes nothing. The same list
 * when nothing changes.
 */
export function putInSlot(
  picked: readonly string[],
  { item, slot, rules }: PutInSlotParams,
): readonly string[] {
  if (!isSlot(slot, rules)) {
    return picked;
  }
  const at = Math.min(slot, picked.length);
  const already = rules.distinct ? picked.indexOf(item) : -1;

  if (already === -1) {
    if (at === picked.length) {
      return [...picked, item];
    }
    return picked[at] === item ? picked : picked.map((each, index) => (index === at ? item : each));
  }
  if (already === at || !rules.ordered) {
    return picked;
  }
  if (at === picked.length) {
    return already === picked.length - 1
      ? picked
      : [...picked.filter((_, index) => index !== already), item];
  }

  return swapped(picked, already, at);
}

/**
 * `picked` without the item in `slot`, those after it each moving up a slot (slots fill with no
 * gaps). An empty slot changes nothing: the same list. It may leave fewer than the rules' `min`.
 */
export function removeFromSlot(picked: readonly string[], slot: number): readonly string[] {
  if (!Number.isInteger(slot) || slot < 0 || slot >= picked.length) {
    return picked;
  }

  return picked.filter((_, index) => index !== slot);
}

/** Two slots, by their places from 0. */
export type SlotPair = readonly [number, number];

export interface SwapSlotsParams {
  rules: SlotRules;
  /** The two slots: the first two unless given (her keys 1 and 2). */
  slots?: SlotPair;
}

/**
 * `picked` with the items of two slots changing places: the first two unless others are given
 * (the picker putting her second weapon on key 1). A pick's edit, never the game's: Q in a game
 * takes up her other weapon and moves none (`otherKey`, `lib/inventory.ts`). Unless both are filled
 * and places mean something (`ordered`), nothing changes: the same list.
 */
export function swapSlots(
  picked: readonly string[],
  { rules, slots = [0, 1] }: SwapSlotsParams,
): readonly string[] {
  const [a, b] = slots;
  const filled = (slot: number) => Number.isInteger(slot) && slot >= 0 && slot < picked.length;
  if (!rules.ordered || a === b || !filled(a) || !filled(b)) {
    return picked;
  }

  return swapped(picked, a, b);
}
