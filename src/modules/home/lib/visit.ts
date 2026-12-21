import type { Loadout } from '@/modules/game/lib/content';

/**
 * A signed-in player's visit to `/`: the setup screen before the first game, then games with the
 * loadout picked there, until "Change weapons" shows the screen again. A visit is one page load
 * (`Home`'s state, the owner's choice), so a reload starts one; another player signing in starts
 * their own. Pure: `Home` holds it.
 */

/** What the visit shows: the screen her loadout is picked on, or a game with the one picked. */
export type Visit = SetupVisit | GameVisit;

export interface SetupVisit {
  screen: 'setup';
}

export interface GameVisit {
  screen: 'game';
  /** What the game plays: Restart and Play again keep it, a new pick starts another game. */
  loadout: Loadout;
}

/** A visit opens on the screen, before its first game (with the last pick on it). */
export const NEW_VISIT: Visit = Object.freeze({ screen: 'setup' });

/** Start pressed: a game with `loadout` (one Start may play, `startable`). */
export function startGame(_visit: Visit, loadout: Loadout): Visit {
  return { screen: 'game', loadout };
}

/** "Change weapons", from the exit screen or the pause menu: the screen again, the game ended. */
export function changeWeapons(_visit: Visit): Visit {
  return NEW_VISIT;
}

/** The loadout the visit plays: none while the screen shows. */
export function playedLoadout(visit: Visit): Loadout | undefined {
  return visit.screen === 'game' ? visit.loadout : undefined;
}
