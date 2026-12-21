import type { MessageKey } from '@/lib/i18n';
import { putInSlot, removeFromSlot, type SlotRules } from '@/modules/game/lib/slots';

/**
 * How a player fills slots from a catalog, as pure functions over the pick (a list of ids, slots
 * filled from the first with no gaps: `lib/slots.ts`). A press on an item fills the target slot;
 * the target is the slot the player chose, or the first empty one, or, every slot filled, the
 * last. The picker keeps which slot was chosen (`null` for none) and lets go of it after each
 * edit, so the next press goes to the first empty slot again.
 */

export interface TargetSlotParams {
  rules: SlotRules;
  /** The slot the player chose, or `null`. */
  chosen: number | null;
}

/**
 * The slot the next item pressed goes into: the one chosen, when it is filled; else the first
 * empty one; with every slot filled, the last.
 */
export function targetSlot(picked: readonly string[], { rules, chosen }: TargetSlotParams): number {
  if (chosen !== null && chosen < picked.length) {
    return chosen;
  }

  return Math.max(0, Math.min(picked.length, rules.max - 1));
}

export interface ChooseSlotParams {
  /** The slot pressed, from 0. */
  slot: number;
}

/**
 * The slot chosen once the player presses `slot`: it, when it is filled; none for an empty one
 * (the next item goes to the first empty slot anyway).
 */
export function chooseSlot(picked: readonly string[], { slot }: ChooseSlotParams): number | null {
  return slot < picked.length ? slot : null;
}

export interface PressItemParams {
  /** The item pressed, by its id. */
  item: string;
  rules: SlotRules;
  /** The slot the player chose, or `null`. */
  chosen: number | null;
}

/**
 * `picked` once the player presses `item`: it goes into the target slot (`targetSlot`), in place
 * of what is there or after the last filled. Where each item is in one slot (`distinct`) and it is
 * in one already, a press with no slot chosen takes it out (a second press undoes the first), and
 * one with a slot chosen moves it there (the two change places, `putInSlot`). Where an item may be
 * in many (a drone's bays), each press puts in one more. The same list when nothing changes.
 */
export function pressItem(
  picked: readonly string[],
  { item, rules, chosen }: PressItemParams,
): readonly string[] {
  // A slot chosen counts only while it is filled, as `targetSlot` has it.
  const held = chosen === null ? null : chooseSlot(picked, { slot: chosen });
  const at = rules.distinct ? picked.indexOf(item) : -1;
  if (at !== -1 && held === null) {
    return removeFromSlot(picked, at);
  }

  return putInSlot(picked, { item, slot: targetSlot(picked, { rules, chosen: held }), rules });
}

/** The slots `item` is in, from 0: none, one, or (a drone's bays) more. */
export function slotsOf(picked: readonly string[], item: string): number[] {
  return picked.flatMap((each, slot) => (each === item ? [slot] : []));
}

/**
 * One thing wrong with a pick, as a player reads it: its text (a key of `src/locales/`), the
 * number it counts (if it counts one) and the names of the items it is about.
 */
export interface PickProblem {
  message: MessageKey;
  count?: number;
  items: string[];
}
