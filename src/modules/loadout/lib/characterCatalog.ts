import { type CharacterTuning, characterTuningOf } from '@/modules/game/lib/character';
import type { Content } from '@/modules/game/lib/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import type { CatalogItem, StatFields } from '@/modules/loadout/lib/catalog';

/**
 * The characters as the character picker shows them: each by its id and label, with its numbers
 * as tuned (`characterTuningOf`), never from a second reading of its file, so a character retuned
 * (an admin's draft) shows its new numbers. Given the content and the tuning, never reading the
 * shipped ones.
 */

/** A character's numbers on its card. */
export interface CharacterStats {
  /** What she starts with, comes back with and heals up to, in points. */
  health: number;
  /** How fast she runs, in m/s (the run key held). */
  runSpeed: number;
  /** How fast she walks, in m/s. */
  walkSpeed: number;
}

/**
 * The characters' stat table: a row for each number, in the order shown, as `WEAPON_STATS` has
 * the weapons'. Its labels are player text (`src/locales/`, `loadout.stat.*`).
 */
export const CHARACTER_STATS: StatFields<CharacterStats> = [
  { key: 'health', label: 'loadout.stat.health', unit: null, digits: 0 },
  { key: 'runSpeed', label: 'loadout.stat.run_speed', unit: 'loadout.unit.m_per_s', digits: 1 },
  { key: 'walkSpeed', label: 'loadout.stat.walk_speed', unit: 'loadout.unit.m_per_s', digits: 1 },
];

/** The numbers of a character tuned as `tuning`. */
export function characterStats(tuning: CharacterTuning): Readonly<CharacterStats> {
  return { health: tuning.health, runSpeed: tuning.speed, walkSpeed: tuning.walkSpeed };
}

/**
 * One character to pick: a catalog's item without a group, since the characters are shown in
 * none (one group would only be noise).
 */
export type CharacterItem = Omit<CatalogItem, 'category'>;

export interface CharacterCatalogParams {
  /** Who may play. */
  content: Pick<Content, 'characters'>;
  /** What their numbers are read through (`characterTuningOf`). */
  tuning: Pick<Tuning, 'characters'>;
}

/** Every character of `content`, in its order, each by its id and label, with its numbers as tuned. */
export function characterCatalog({ content, tuning }: CharacterCatalogParams): CharacterItem[] {
  return content.characters.map((character) => ({
    id: character.id,
    label: character.label,
    stats: characterStats(characterTuningOf({ tuning, character })),
  }));
}
