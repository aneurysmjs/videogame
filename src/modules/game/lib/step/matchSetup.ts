import { levelOf, type Loadout } from '@/modules/game/lib/content';
import { createEnemyWorld } from '@/modules/game/lib/enemies';
import { keptForEach } from '@/modules/game/lib/kept';
import type { Vec3 } from '@/modules/game/lib/level';
import { spawnsOf } from '@/modules/game/lib/online/spawns';
import { type GameSetup, type GameSetupParams, loadedOf } from '@/modules/game/lib/step/setup';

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

/**
 * What a seat plays with: her character, her weapons and her drones, all from her loadout, and
 * where she starts and comes back.
 */
export interface SeatSetup extends Pick<GameSetup, 'character' | 'carried' | 'drones'> {
  spawn: Vec3;
}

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
    setups = match.seats.map(({ character, carried, drones }) => ({
      ...match.shared,
      character,
      carried,
      drones,
    }));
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
  const match: MatchSetup = {
    shared,
    seats: [{ character, carried, drones, spawn: setup.level.spawn }],
  };
  seatSetups.set(match, [setup]);

  return match;
});

export interface MatchSetupParams extends Pick<
  GameSetupParams,
  'content' | 'level' | 'tuning' | 'seed'
> {
  /**
   * What each player plays, in seat order: as many seats as there are. Each is played as it is
   * given, not checked here against her caps: whoever takes one from a page checks it first
   * (`playedLoadout`). A character or a type of drone there is not throws.
   */
  loadouts: readonly Loadout[];
}

/**
 * The setup for a match of several players on the level `level`: a seat for each of `loadouts`, each
 * with a spawn of her own (`spawnsOf`, the level's own for seat 0), and no enemies, whoever the
 * level has: whom they would chase of several players is no rule yet. A level with no room for a
 * spawn for every seat throws.
 */
export function createMatchSetup({
  content,
  level: id,
  tuning,
  seed,
  loadouts,
}: MatchSetupParams): MatchSetup {
  const level = { ...levelOf(content, id), enemies: [] };
  const spawns = spawnsOf(level, loadouts.length);
  if (loadouts.length === 0 || spawns.length < loadouts.length) {
    throw new Error(`The level "${id}" has room for ${spawns.length}, not ${loadouts.length}.`);
  }

  return {
    shared: {
      level,
      content,
      world: createEnemyWorld(level, [], seed),
      tuning,
      mode: 'fighting',
      untouchable: false,
    },
    seats: loadouts.map((loadout, seat) => ({
      ...loadedOf(content, loadout),
      spawn: spawns[seat],
    })),
  };
}
