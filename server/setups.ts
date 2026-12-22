import type { CharacterDefinition, Content } from '@/modules/game/lib/content';
import type { RoomSetup } from '@/modules/game/lib/online/room';
import { spawnsOf } from '@/modules/game/lib/online/spawns';

/**
 * What a room is played on, for each shipped level: the level's floor and blocks, a spawn for each
 * seat, and how fast she runs, the shipped tuning's. Worked out once, as the server starts.
 *
 * It reads the content as data and nothing else: the level as it is (a level is what players
 * collide with), and the shipped tuning of the character everyone plays online, the first
 * (`defaultCharacter`), which single-player's `defaultTuning` hands to the game unchanged. The
 * `content` hash covers both, so a page and a server that agree on it agree on these.
 */

/**
 * The character everyone plays online: the first of `content.characters`, which `readContent`
 * sorts by `order`, so `defaultCharacter`'s. Read as data here: the server runs no code of `lib/`
 * but the rules' (`server/imports.test.ts`), and a test holds the two to one character.
 */
function firstCharacter({ characters }: Content): CharacterDefinition {
  const [first] = characters;
  if (!first) {
    throw new Error('There is no character to play online: content/characters/ needs one.');
  }

  return first;
}

/** Seats in a room, in this milestone. */
export const ROOM_SEATS = 2;

/** Each level a room can be played on, by its id: those with a spawn for every seat. */
export function roomSetups(content: Content, seats: number = ROOM_SEATS): Map<string, RoomSetup> {
  const setups = new Map<string, RoomSetup>();
  for (const level of content.levels) {
    const spawns = spawnsOf(level, seats);
    if (spawns.length === seats) {
      setups.set(level.id, { level, spawns, speed: firstCharacter(content).tuning.speed });
    }
  }

  return setups;
}
