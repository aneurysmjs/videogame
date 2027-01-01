import { keptForEach } from '@/modules/game/lib/kept';
import type { GameSetup } from '@/modules/game/lib/step/setup';

/**
 * What a match is played on, and with (`MatchSetup`): what its seats share, and what each plays
 * with of her own. The step reads it and never changes it, as a game's setup
 * (`lib/step/setup.ts`); each seat plays a `GameSetup` of her own and the shared, made once a
 * match setup (`seatSetupOf`), so what is kept for a setup (`lib/step/tables.ts`) is kept for
 * each seat's.
 */

/**
 * What every seat plays on: the level, the content, the enemies' world, the tuning, how much the
 * enemies do, and whether their bolts take anything off.
 */
export type SharedSetup = Pick<
  GameSetup,
  'level' | 'content' | 'world' | 'tuning' | 'mode' | 'untouchable'
>;

/** What a seat plays with, all from her loadout: her character, her weapons and her drones. */
export type SeatSetup = Pick<GameSetup, 'character' | 'carried' | 'drones'>;

export interface MatchSetup {
  shared: SharedSetup;
  /** Each seat's own, seat 0 first. */
  seats: readonly SeatSetup[];
}

/** Each seat's setup of a match setup, in seat order, made once for it (`seatSetupOf`). */
const seatSetups = new WeakMap<MatchSetup, readonly GameSetup[]>();

/**
 * What the player in `seat` plays in `match`, as one `GameSetup`: her own and what the seats
 * share. The same object for as long as the match setup is the one played.
 */
export function seatSetupOf(match: MatchSetup, seat: number): GameSetup {
  let setups = seatSetups.get(match);
  if (!setups) {
    setups = match.seats.map((own) => ({ ...match.shared, ...own }));
    seatSetups.set(match, setups);
  }
  const setup = setups[seat];
  if (!setup) {
    throw new Error(`The match has no seat ${seat}: it has ${match.seats.length}.`);
  }

  return setup;
}

/**
 * The match a game of `setup` is: one seat, which plays `setup` itself. Kept for as long as the
 * setup lives, so a game's step makes nothing new of it, and its seat's tables are the game's.
 */
export const matchSetupOf: (setup: GameSetup) => MatchSetup = keptForEach((setup: GameSetup) => {
  const { character, carried, drones, ...shared } = setup;
  const match: MatchSetup = { shared, seats: [{ character, carried, drones }] };
  seatSetups.set(match, [setup]);

  return match;
});
