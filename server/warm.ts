import type { RapierModule } from '@/modules/game/engine/physicsWorld';
import type { Content } from '@/modules/game/lib/content';
import {
  createRoom,
  queueSeatInput,
  type Room,
  stepRoom,
  takeSeat,
} from '@/modules/game/lib/online/room';
import type { RoomSetup } from '@/modules/game/lib/online/roomSetup';
import { botLoadouts, randomWalk } from './bots';
import { ROOM_SEATS } from './setups';
import { createRoomWorlds } from './worlds';

/**
 * The rules stepped for a while before the server listens, by bots, in rooms nobody sees. Run for
 * the first time, the step is code not compiled yet: a first tick took half a second, and a match
 * would begin with it. And compiling takes memory, for a moment far more than playing does: here
 * that peak passes with no match on, and a server whose cap is too low for it never starts to
 * listen, so the deploy says so and no player does.
 */

/** Ticks stepped in all: two minutes of a match, past which nothing more is compiled. */
export const WARM_TICKS = 7200;

/** How far behind the room's tick a page on a good link draws, in ticks: the bots see so. */
const DRAWN_BEHIND = 11;

export interface WarmUpParams {
  rapier: RapierModule;
  setups: ReadonlyMap<string, RoomSetup>;
  content: Content;
  ticks?: number;
}

export interface Warmed {
  ticks: number;
  /** How long it took, in milliseconds. */
  ms: number;
  /** The process's resident memory after it, in MB. */
  rssMb: number;
}

/** Step `ticks` of matches that fire every weapon there is, turn by turn on every level. */
export function warmUp({ rapier, setups, content, ticks = WARM_TICKS }: WarmUpParams): Warmed {
  const began = performance.now();
  const loadouts = botLoadouts(content);
  const levels = [...setups.values()];
  const each = Math.ceil(ticks / loadouts.length);
  loadouts.forEach((_, match) => {
    const setup = levels[match % levels.length];
    const worlds = createRoomWorlds(rapier, { setup, seats: ROOM_SEATS });
    const walks = Array.from({ length: ROOM_SEATS }, (_seat, seat) =>
      randomWalk(match * 10 + seat),
    );
    let room: Room = createRoom({ code: `WARM${match}`, setup, seats: ROOM_SEATS });
    for (let seat = 0; seat < ROOM_SEATS; seat++) {
      const loadout = loadouts[(match + seat) % loadouts.length];
      room = takeSeat(room, { account: `bot-${seat}`, name: null, loadout, setup })?.room ?? room;
    }
    for (let tick = 0; tick < each; tick++) {
      const seen = Math.max(0, room.tick - DRAWN_BEHIND);
      for (const [seat, walk] of walks.entries()) {
        room = queueSeatInput(room, { seat, input: { ...walk(), seen } });
      }
      const step = stepRoom(room, { setup, bodies: worlds.bodies });
      step.events.forEach((event) => worlds.renew(event.seat));
      ({ room } = step);
    }
    worlds.free();
  });

  return {
    ticks: each * loadouts.length,
    ms: Math.round(performance.now() - began),
    rssMb: Math.round(process.memoryUsage().rss / 2 ** 20),
  };
}
