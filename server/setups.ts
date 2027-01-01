import type { Content } from '@/modules/game/lib/content';
import { type RoomSetup, roomSetupOf } from '@/modules/game/lib/online/room';
import { spawnsOf } from '@/modules/game/lib/online/spawns';

/**
 * What a room is played on, for each shipped level: the content and its own tuning, worked out once
 * as the server starts. The `content` hash covers both, so a page and a server that agree on it
 * agree on these.
 */

/** Seats in a room, in this milestone. */
export const ROOM_SEATS = 2;

/** Each level a room can be played on, by its id: those with a spawn for every seat. */
export function roomSetups(content: Content, seats: number = ROOM_SEATS): Map<string, RoomSetup> {
  return new Map(
    content.levels
      .filter((level) => spawnsOf(level, seats).length === seats)
      .map(({ id }) => [id, roomSetupOf(content, id)]),
  );
}
