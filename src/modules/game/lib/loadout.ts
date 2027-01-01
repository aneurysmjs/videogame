import type { CharacterDefinition, Content, Loadout } from '@/modules/game/lib/content';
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
 * with the same rule. A loadout is `{ character, weapons, drones }` (`Loadout`), and nothing here
 * that takes a loadout takes anything else of it.
 */

/** What a loadout is checked against: who may play, every weapon there is and every type of drone. */
export type LoadoutContent = Pick<Content, 'characters' | 'weapons' | 'drones'>;

/** Who the characters of `content` are, as a sentence says it: `there is "player"`. */
function whoThereIs({ characters }: Pick<Content, 'characters'>): string {
  const ids = characters.map(({ id }) => `"${id}"`);

  return ids.length === 1 ? `there is ${ids[0]}` : `there are ${ids.join(', ') || 'none'}`;
}

/** The character `id` of `content`, or `null`. */
export function findCharacter(
  { characters }: Pick<Content, 'characters'>,
  id: string,
): CharacterDefinition | null {
  return characters.find((character) => character.id === id) ?? null;
}

/** The character `id` of `content`. One that isn't there is a mistake, and says so. */
export function characterOf(content: Pick<Content, 'characters'>, id: string): CharacterDefinition {
  const character = findCharacter(content, id);
  if (!character) {
    throw new Error(`No character "${id}" (${whoThereIs(content)}).`);
  }

  return character;
}

/**
 * The character played when none is picked: the first by `order` (the content's are sorted by it,
 * so its first). Content with none is a mistake, and says so (`readContent` refuses it first).
 */
export function defaultCharacter({ characters }: Pick<Content, 'characters'>): CharacterDefinition {
  const [first] = [...characters].sort((a, b) => a.order - b.order);
  if (!first) {
    throw new Error('There is no character: content/characters/ needs at least one.');
  }

  return first;
}

/** What `character` plays with when none is picked: her file's own loadout, as hers. */
export function defaultLoadout(character: Pick<CharacterDefinition, 'id' | 'loadout'>): Loadout {
  return { ...character.loadout, character: character.id };
}

/** How each kind of thing a loadout carries may be picked, for one character. */
export interface LoadoutRules {
  weapons: SlotRules;
  /** Her drones' slots. */
  drones: SlotRules;
}

/**
 * How `character` may pick what she carries. Her weapons: one at least (she always has one in her
 * hand), as many as she `carries` at most, each on one key (what one has been through is kept by
 * its id), and on her keys in the order picked. Her drones: as many as her slots (`carries`), no
 * fewer (she always flies a full squad), a type in as many as wanted, in no order (a bag). The one
 * place her slots are read: what a rank will give more of.
 */
export function loadoutRulesOf(character: Pick<CharacterDefinition, 'carries'>): LoadoutRules {
  const { weapons, drones } = character.carries;

  return {
    weapons: { min: 1, max: weapons, distinct: true, ordered: true },
    drones: { min: drones, max: drones, distinct: false, ordered: false },
  };
}

/** Which part of a loadout a problem is in: who plays, or one kind of thing she carries. */
export type LoadoutPart = 'character' | 'weapons' | 'drones';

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
  /**
   * The ids it is about: the character there is not, a weapon, the weapons that fire a beam, a
   * type of drone there is not.
   */
  items: string[];
  message: string;
}

export interface LoadoutProblemsParams {
  content: LoadoutContent;
  /** What the sentences call it: "The loadout" unless given (`contentProblems`: her own). */
  named?: string;
}

interface PartProblemParams {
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
}: PartProblemParams): LoadoutProblem {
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

/** A slot's problem with a loadout's drones, as a problem of the loadout's, worded. */
function droneProblem({
  problem: { check, item },
  rules,
  count,
  named,
  character,
}: PartProblemParams): LoadoutProblem {
  const items = item === null ? [] : [item];
  const howMany = `${named} flies ${count} ${count === 1 ? 'drone' : 'drones'}: "${character}" flies ${rules.max || 'none'}.`;
  const messages: Record<SlotCheck, string> = {
    tooFew: howMany,
    tooMany: howMany,
    notOffered: `${named} flies "${item}", which is no type of drone in content/drones/.`,
    // Her drones' rules let a type come again (`loadoutRulesOf`): worded all the same.
    repeated: `${named} flies "${item}" in more than one slot.`,
  };

  return { part: 'drones', check, items, message: messages[check] };
}

/**
 * What is wrong with `loadout`: its character is one `content` has, what she carries keeps to her
 * rules (`loadoutRulesOf`: her cap, one to a key) and to her arsenal, with one beam at most, and
 * her drones fill her slots, each a type of drone there is. Each part is checked on its own, and
 * each problem names its part. None for a loadout the game may be played with. Of a character
 * there is not, that alone: there are no rules to hold the rest to.
 */
export function loadoutProblems(
  loadout: Loadout,
  { content, named = 'The loadout' }: LoadoutProblemsParams,
): LoadoutProblem[] {
  const character = findCharacter(content, loadout.character);
  if (!character) {
    return [
      {
        part: 'character',
        check: 'unknown',
        items: [loadout.character],
        message: `${named} is for "${loadout.character}", who is no character (${whoThereIs(content)}).`,
      },
    ];
  }
  const rules = loadoutRulesOf(character);
  const slots = rules.weapons;
  const { weapons, drones } = loadout;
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

  const types = content.drones.map(({ id }) => id);
  problems.push(
    ...slotProblems(drones, { rules: rules.drones, offered: types }).map((problem) =>
      droneProblem({
        problem,
        rules: rules.drones,
        count: drones.length,
        named,
        character: character.id,
      }),
    ),
  );

  return problems;
}

/** The loadout a player plays, and what was wrong with the one she picked. */
export interface PlayedLoadout {
  loadout: Loadout;
  /** None: she plays her pick. */
  problems: LoadoutProblem[];
}

/**
 * What a player who picked `pick` plays: her pick, if it is one she may play (`loadoutProblems`),
 * else her character's own loadout, or the first character's when there is none of hers. For a pick
 * that comes from a page, which may ask for anything.
 */
export function playedLoadout(pick: Loadout, content: LoadoutContent): PlayedLoadout {
  const problems = loadoutProblems(pick, { content });

  return {
    loadout:
      problems.length === 0
        ? pick
        : defaultLoadout(findCharacter(content, pick.character) ?? defaultCharacter(content)),
    problems,
  };
}
