import { idTokenOf, unwrap } from '@/lib/apiClient';
import { PLAY_TICKETS_PATH, playApi } from '@/modules/game/infra/play.api';
import type { PlayTicket } from '@/modules/game/infra/play.types';

// The one place that asks the API for a ticket to an online match. A ticket names the player it is
// made for, so it is asked for with that player's token alone (`idTokenOf`): one asked for by a
// player who has signed out on the way is never made out to whoever signed in after them.

/** Joining a room by its code, as the game server made it: 6 capital letters and digits. */
export interface JoinRoom {
  room: string;
}

/** Making a room, played on a level (`content/levels/<id>.json`). */
export interface MakeRoom {
  room: null;
  level: string;
}

/** Where a ticket takes the player. */
export type PlayDestination = JoinRoom | MakeRoom;

export interface RequestPlayTicketParams {
  /** The player who asked, who must still be the one signed in. */
  uid: string;
  destination: PlayDestination;
  signal?: AbortSignal;
}

/**
 * A ticket for the player `uid` (`POST /v1/play/tickets`), and the game server to take it to. It is
 * good for a minute and for one connection. The API answers 503 while multiplayer is off on its
 * side, 403 before the player's account exists, and 400 for a code or a level it does not take,
 * its message naming which: each an `ApiError`.
 */
export async function requestPlayTicket({
  uid,
  destination,
  signal,
}: RequestPlayTicketParams): Promise<PlayTicket> {
  const token = await idTokenOf(uid);

  if (token === null) {
    throw new Error('The player who asked is not the one signed in now: no ticket was asked for.');
  }

  return unwrap(
    await playApi.POST(PLAY_TICKETS_PATH, {
      headers: { Authorization: `Bearer ${token}` },
      body: destination,
      signal,
    }),
  );
}
