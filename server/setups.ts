import type { Content } from '@/modules/game/lib/content';
import type { RoomSetup } from '@/modules/game/lib/online/room';
import { spawnsOf } from '@/modules/game/lib/online/spawns';

/**
 * What a room is played on, for each shipped level: the level's floor and blocks, a spawn for each
 * seat, and how fast she runs, the shipped tuning's. Worked out once, as the server starts.
 *
 * It reads the content as data and nothing else: the level as it is (a level is what players
 * collide with), and the player's shipped tuning, which single-player's `defaultTuning` hands to
 * the game unchanged. The `content` hash covers both, so a page and a server that agree on it
 * agree on these.
 */

/** Seats in a room, in this milestone. */
export const ROOM_SEATS = 2;

/** Each level a room can be played on, by its id: those with a spawn for every seat. */
export function roomSetups(content: Content, seats: number = ROOM_SEATS): Map<string, RoomSetup> {
  const setups = new Map<string, RoomSetup>();
  for (const level of content.levels) {
    const spawns = spawnsOf(level, seats);
    if (spawns.length === seats) {
      setups.set(level.id, { level, spawns, speed: content.player.tuning.speed });
    }
  }

  return setups;
}
