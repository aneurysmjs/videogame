import { VITALS } from '@/modules/game/lib/vitals';

/** What the HUD shows of the player, folded from the game's `onPlayerHealth` reports. */
export interface HudState {
  health: number;
  /** Counts the hits taken, so each one can replay the damage flash (use it as a React key). */
  hits: number;
}

export const INITIAL_HUD: HudState = { health: VITALS.maxHealth, hits: 0 };

/** A new health report: a drop is a hit; a rise (healing, coming back) is not. */
export function reportHealth(state: HudState, health: number): HudState {
  if (health === state.health) {
    return state;
  }

  return { health, hits: health < state.health ? state.hits + 1 : state.hits };
}
