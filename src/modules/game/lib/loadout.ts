import type { Content, Loadout, PlayerDefinition } from '@/modules/game/lib/content';
import { WEAPON_KEYS } from '@/modules/game/lib/inventory';
import {
  type SlotCheck,
  type SlotProblem,
  type SlotRules,
  slotProblems,
} from '@/modules/game/lib/slots';
import { findWeapon, firesBeam } from '@/modules/game/lib/weaponRegistry';

/**
 * A loadout's rules: who may play, what she may carry and how many of each, and whether a loadout
 * keeps to them. Pure, so the screen that picks one and the game server that is sent one check it
 * with the same rule. A loadout is `{ character, weapons }` (`Loadout`); her drones will be one
 * more field, and nothing here that takes a loadout takes anything else of it.
 */

/** What a loadout is checked against: who may play, and every weapon there is. */
export type LoadoutContent = Pick<Content, 'player' | 'weapons'>;

/** The character `id` of `content`, or `null`: the player is the one there is, for now. */
export function findCharacter(
  { player }: Pick<Content, 'player'>,
  id: string,
): PlayerDefinition | null {
  return player.id === id ? player : null;
}

/** The character `id` of `content`. One that isn't there is a mistake, and says so. */
export function characterOf(content: Pick<Content, 'player'>, id: string): PlayerDefinition {
  const character = findCharacter(content, id);
  if (!character) {
    throw new Error(`No character "${id}" (there is "${content.player.id}").`);
  }

  return character;
}

/** What `character` plays with when none is picked: her file's own loadout, as hers. */
export function defaultLoadout(character: Pick<PlayerDefinition, 'id' | 'loadout'>): Loadout {
  return { ...character.loadout, character: character.id };
}

/**
 * How each kind of thing a loadout carries may be picked, for one character: her weapons now; her
 * drones' bays will be one more field.
 */
export interface LoadoutRules {
  weapons: SlotRules;
}

/**
 * How `character` may pick her weapons: one at least (she always has one in her hand), as many as
 * she `carries` at most, each on one key (what one has been through is kept by its id), and on her
 * keys in the order picked.
 */
export function loadoutRulesOf(character: Pick<PlayerDefinition, 'carries'>): LoadoutRules {
  return {
    weapons: { min: 1, max: character.carries.weapons, distinct: true, ordered: true },
  };
}

/** Which part of a loadout a problem is in: who plays, or one kind of thing she carries. */
export type LoadoutPart = 'character' | 'weapons';

/**
 * What may be wrong with a loadout: what a slot may have wrong (`SlotCheck`); for its character,
 * that there is none of that id (`unknown`); for its weapons, two that fire a beam (`beams`: her
 * beam is one, `GameState.laser`).
 */
export type LoadoutCheck = SlotCheck | 'unknown' | 'beams';

/**
 * One thing wrong with a loadout: where, what, the ids it is about, and a sentence that says it
 * (not translated: a screen words what a player reads from the rest).
 */
export interface LoadoutProblem {
  part: LoadoutPart;
  check: LoadoutCheck;
  /** The ids it is about: the character there is not, a weapon, the weapons that fire a beam. */
  items: string[];
  message: string;
}

export interface LoadoutProblemsParams {
  content: LoadoutContent;
  /**
   * What it is held to: its character's rules (`loadoutRulesOf`) unless given. Only her file's own
   * loadout is held to others, for now (`defaultLoadoutProblems`).
   */
  rules?: LoadoutRules;
  /** What the sentences call it: "The loadout" unless given. */
  named?: string;
}

interface WeaponProblemParams {
  problem: SlotProblem;
  rules: SlotRules;
  count: number;
  named: string;
  character: string;
}

/** A slot's problem with a loadout's weapons, as a problem of the loadout's, worded. */
function weaponProblem({
  problem: { check, item },
  rules,
  count,
  named,
  character,
}: WeaponProblemParams): LoadoutProblem {
  const items = item === null ? [] : [item];
  const howMany = `${named} carries ${count} weapons: "${character}" carries ${rules.min} to ${rules.max}, one a key.`;
  const messages: Record<SlotCheck, string> = {
    tooFew: howMany,
    tooMany: howMany,
    notOffered: `${named} carries "${item}", which is not in the arsenal of "${character}".`,
    repeated: `${named} carries "${item}" on more than one key: a weapon is on one key only (what it has been through is kept by its id, so the keys would share one cooldown and one magazine).`,
  };

  return { part: 'weapons', check, items, message: messages[check] };
}

/**
 * What is wrong with `loadout`: its character is one `content` has, and what she carries keeps to
 * her rules (`loadoutRulesOf`: her cap, one to a key) and to her arsenal, with one beam at most.
 * None for a loadout the game may be played with. Of a character there is not, that alone: there
 * is no arsenal to hold the rest to.
 */
export function loadoutProblems(
  loadout: Loadout,
  { content, rules, named = 'The loadout' }: LoadoutProblemsParams,
): LoadoutProblem[] {
  const character = findCharacter(content, loadout.character);
  if (!character) {
    return [
      {
        part: 'character',
        check: 'unknown',
        items: [loadout.character],
        message: `${named} is for "${loadout.character}", who is no character (there is "${content.player.id}").`,
      },
    ];
  }
  const { weapons: slots } = rules ?? loadoutRulesOf(character);
  const { weapons } = loadout;
  const problems = slotProblems(weapons, { rules: slots, offered: character.arsenal }).map(
    (problem) =>
      weaponProblem({
        problem,
        rules: slots,
        count: weapons.length,
        named,
        character: character.id,
      }),
  );

  const beams = [...new Set(weapons)].filter((id) => {
    const weapon = findWeapon(content.weapons, id);

    return weapon !== null && firesBeam(weapon);
  });
  if (beams.length > 1) {
    problems.push({
      part: 'weapons',
      check: 'beams',
      items: beams,
      message: `${named} carries ${beams.length} weapons that fire a beam (${beams.join(', ')}): she has one beam, so one of them at most.`,
    });
  }

  return problems;
}

/**
 * What is wrong with her file's own loadout (`defaultLoadout`), as `loadoutProblems` says it, for
 * `contentProblems`. Until there is a screen to pick one, it is held to her keys (1 to 4), not to
 * her cap: her file carries her four weapons, and the game plays as it did, while a pick is held
 * to what she `carries`. Once the screen ships, her file's loadout comes within her cap and is
 * held to it as any pick.
 */
export function defaultLoadoutProblems(content: LoadoutContent): string[] {
  const { player } = content;
  const { weapons } = loadoutRulesOf(player);
  const keys: LoadoutRules = { weapons: { ...weapons, max: WEAPON_KEYS.length } };

  return loadoutProblems(defaultLoadout(player), {
    content,
    rules: keys,
    named: "The player's loadout",
  }).map(({ message }) => message);
}
