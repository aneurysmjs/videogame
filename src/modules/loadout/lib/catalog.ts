import type { MessageKey } from '@/lib/i18n';

/**
 * What a picker offers: things to pick, each in a group, each with its numbers. Nothing here knows
 * what the things are: her weapons are one catalog (`weaponCatalog`); her drones another
 * (`droneCatalog`), shown by the same picker under their own slot rules (`SlotRules`). The
 * characters share its items' shape (`characterCatalog`), as radio cards rather than slots.
 */

/**
 * One row of a kind's stat table, as `TUNING_FIELDS` has one of the editor's: what it is called
 * and how its number is shown. Its value is each item's own (`CatalogItem.stats`), by its key.
 */
export interface StatField<K extends string = string> {
  key: K;
  /** Its name: a key of `src/locales/` (a player reads it). */
  label: MessageKey;
  /** What follows its number (a key of `src/locales/`), or `null` for a bare number. */
  unit: MessageKey | null;
  /** Digits after the point at most. */
  digits: number;
}

/** A row for every number of `T`, each keyed by its name: a kind's stat table. */
export type StatFields<T> = { [K in keyof T & string]: StatField<K> }[keyof T & string][];

/** One thing a player may pick. */
export interface CatalogItem<C extends string = string> {
  /** What a pick keeps of it. */
  id: string;
  /** Its name as its file has it: content, not translated. */
  label: string;
  /** The group it is shown in. */
  category: C;
  /** Its numbers, by the keys of its kind's stat table: a row it has no number for is not shown. */
  stats: Readonly<Partial<Record<string, number>>>;
  /**
   * What it does, a line each, under its numbers (keys of `src/locales/`: a player reads them): a
   * drone's capabilities. None for a kind whose numbers say it all (her weapons).
   */
  lines?: readonly MessageKey[];
}

/** Everything a picker offers, and the groups it is shown in, in their order. */
export interface Catalog<C extends string = string> {
  categories: readonly C[];
  items: readonly CatalogItem<C>[];
}

/** One group of a catalog: its items, in the catalog's order. */
export interface CatalogGroup<C extends string = string> {
  category: C;
  items: readonly CatalogItem<C>[];
}

/** The catalog's items by group, in the order of its groups, leaving out a group with none. */
export function groupsOf<C extends string>({ categories, items }: Catalog<C>): CatalogGroup<C>[] {
  return categories
    .map((category) => ({ category, items: items.filter((item) => item.category === category) }))
    .filter((group) => group.items.length > 0);
}

/** The item `id` of `catalog`, or `null`. */
export function itemOf<C extends string>(catalog: Catalog<C>, id: string): CatalogItem<C> | null {
  return catalog.items.find((item) => item.id === id) ?? null;
}
