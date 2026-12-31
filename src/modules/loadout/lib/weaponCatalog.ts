import type { MessageKey } from '@/lib/i18n';
import type { CharacterDefinition } from '@/modules/game/lib/content';
import {
  findCharacter,
  type LoadoutCheck,
  type LoadoutContent,
  loadoutProblems,
  loadoutRulesOf,
} from '@/modules/game/lib/loadout';
import {
  findWeapon,
  type TunedWeapon,
  tunedWeapon,
  type WeaponCategory,
  weaponCategory,
  type WeaponTuningGroups,
} from '@/modules/game/lib/weaponRegistry';
import type { Catalog, CatalogItem } from '@/modules/loadout/lib/catalog';
import type { PickProblem } from '@/modules/loadout/lib/picker';
import { weaponStats } from '@/modules/loadout/lib/weaponStats';

/**
 * Her weapons as the picker shows them (the adapter of one kind to the generic picker): her
 * arsenal as a catalog, in groups, with each weapon's numbers, and a pick's problems worded for a
 * player. Given the content, the character and the tuning, never reading the shipped ones: the
 * screen passes those.
 */

/** The groups her weapons are shown in, in order. */
export const WEAPON_GROUPS = ['rifles', 'launchers', 'explosives', 'energy'] as const;

export type WeaponGroup = (typeof WEAPON_GROUPS)[number];

/**
 * The group of a weapon by what it fires (`weaponCategory`): worked out, never stored. One she
 * throws by hand is an explosive, whatever it is (`groupOf`).
 */
export const GROUP_OF: Readonly<Record<WeaponCategory, WeaponGroup>> = {
  hitscan: 'rifles',
  shots: 'rifles',
  rockets: 'launchers',
  grenades: 'launchers',
  planted: 'explosives',
  beam: 'energy',
};

/** The group `weapon` is shown in. */
function groupOf(weapon: TunedWeapon): WeaponGroup {
  return weapon.throw ? 'explosives' : GROUP_OF[weaponCategory(weapon)];
}

export interface WeaponCatalogParams {
  /** Every weapon there is. */
  content: Pick<LoadoutContent, 'weapons'>;
  /** Who picks: her arsenal is what is offered. */
  character: Pick<CharacterDefinition, 'arsenal'>;
  /** What the weapons' numbers are read through (`tunedWeapon`). */
  tuning: WeaponTuningGroups;
}

/**
 * `character`'s arsenal as a catalog, in its order: each weapon by its id and label, in the group
 * of what it fires (`groupOf`), with its numbers as tuned (`weaponStats`). A weapon of her arsenal
 * with no file is left out (`contentProblems` refuses such a file anyway).
 */
export function weaponCatalog({
  content,
  character,
  tuning,
}: WeaponCatalogParams): Catalog<WeaponGroup> {
  const items = character.arsenal.flatMap((id): CatalogItem<WeaponGroup>[] => {
    const definition = findWeapon(content.weapons, id);
    if (!definition) {
      return [];
    }
    const weapon = tunedWeapon(definition, tuning);

    return [
      {
        id,
        label: definition.label,
        category: groupOf(weapon),
        stats: weaponStats(weapon),
      },
    ];
  });

  return { categories: WEAPON_GROUPS, items };
}

/** A loadout's problem with her weapons, as a player reads it. */
export const WEAPON_PROBLEM_KEYS: Readonly<Record<LoadoutCheck, MessageKey>> = {
  // Not `too_few` and `too_many`: a key ending in a plural form's name is read as that form.
  tooFew: 'loadout.problem.none_picked',
  tooMany: 'loadout.problem.over_cap',
  notOffered: 'loadout.problem.not_offered',
  repeated: 'loadout.problem.repeated',
  beams: 'loadout.problem.beams',
  unknown: 'loadout.problem.unknown',
};

export interface WeaponPickProblemsParams {
  content: LoadoutContent;
  /** Who picks, by her id. */
  character: string;
}

/**
 * What is wrong with `weapons` as `character`'s pick (her drones aside), as `loadoutProblems`
 * finds it (the one rule), worded for a player: each problem's text, the number it counts (her least for too few,
 * her cap for too many) and the labels of the weapons it is about. None for a pick she may play.
 */
export function weaponPickProblems(
  weapons: readonly string[],
  { content, character }: WeaponPickProblemsParams,
): PickProblem[] {
  const who = findCharacter(content, character);
  const rules = who ? loadoutRulesOf(who).weapons : null;
  const counted: Partial<Record<LoadoutCheck, number>> = {
    tooFew: rules?.min,
    tooMany: rules?.max,
  };

  // Her drones are no part of this sentence (their own section words them: `dronePickProblems`):
  // checked as none, and what is found of them left out.
  return loadoutProblems({ character, weapons, drones: [] }, { content })
    .filter(({ part }) => part !== 'drones')
    .map(({ check, items }) => ({
      message: WEAPON_PROBLEM_KEYS[check],
      count: counted[check],
      items: items.map((id) => findWeapon(content.weapons, id)?.label ?? id),
    }));
}
