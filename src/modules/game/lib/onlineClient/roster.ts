import type { RosterSeat } from '@/modules/game/lib/online/protocol';

/**
 * What changed among a room's seats from one roster to the next, for the line the page shows:
 * "Ben joined", "Ben is reconnecting", "Ben is back", "Ben left". A seat freed keeps the name it
 * had, so the line can say who left.
 */

export type SeatChange = 'joined' | 'dropped' | 'returned' | 'left';

export interface SeatNews {
  /** The seat's place in the room's list (0 for the first). */
  seat: number;
  /** Who sits (or sat) there: their handle, or `null` for none. */
  name: string | null;
  change: SeatChange;
}

/** What changed from `before` to `after`, seat by seat, in seat order. */
export function rosterNews(
  before: readonly (RosterSeat | null)[],
  after: readonly (RosterSeat | null)[],
): SeatNews[] {
  const count = Math.max(before.length, after.length);

  return Array.from({ length: count }, (_, seat): SeatNews | null => {
    const was = before[seat] ?? null;
    const now = after[seat] ?? null;
    if (was === null && now !== null) {
      return { seat, name: now.name, change: 'joined' };
    }
    if (was !== null && now === null) {
      return { seat, name: was.name, change: 'left' };
    }
    if (was !== null && now !== null && was.connected !== now.connected) {
      return { seat, name: now.name, change: now.connected ? 'returned' : 'dropped' };
    }
    return null;
  }).filter((news): news is SeatNews => news !== null);
}

export interface SeatLabelsParams {
  /** Her own seat, which has no tag: she is the one the camera follows. */
  you: number;
  /** What a player without a handle is called, by seat: "Player 2". */
  unnamed: (seat: number) => string;
}

/** The name tag over each seat's character: its handle, or what `unnamed` calls it; none for hers. */
export function seatLabels(
  seats: readonly (RosterSeat | null)[],
  { you, unnamed }: SeatLabelsParams,
): (string | null)[] {
  return seats.map((seat, index) =>
    seat === null || index === you ? null : (seat.name ?? unnamed(index)),
  );
}
