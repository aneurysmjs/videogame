import type { Loadout } from '@/modules/game/lib/content';
import { type LoadoutContent, loadoutProblems } from '@/modules/game/lib/loadout';

export interface StartableParams {
  content: LoadoutContent;
}

/**
 * What Start does with `loadout`: a game with it, when it keeps to her rules (`loadoutProblems`,
 * the one rule); else nothing (`null`), and the screen says what is wrong. A pick of none is the one
 * a player can make from the screen; the rest are what a kept pick or a character's file can be.
 */
export function startable(loadout: Loadout, { content }: StartableParams): Loadout | null {
  return loadoutProblems(loadout, { content }).length === 0 ? loadout : null;
}
