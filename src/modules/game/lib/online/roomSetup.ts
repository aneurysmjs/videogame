import { type Content, defaultTuning, type Loadout } from '@/modules/game/lib/content';
import { chance } from '@/modules/game/lib/hash';
import { keptForEach } from '@/modules/game/lib/kept';
import { createMatchSetup, type MatchSetup } from '@/modules/game/lib/step/matchSetup';
import type { BySeat } from '@/modules/game/lib/step/matchState';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * What a room's match is played on, worked out the same way by the server, which steps it
 * (`lib/online/room.ts`), and by each page, which predicts its own player on it. Apart from the room,
 * whose file brings the whole match's step: no page steps that.
 */

/** What rooms on a level are played on: worked out once for each level, as the server starts. */
export interface RoomSetup {
  content: Content;
  /** The shipped tuning: nobody's own settings are played online. */
  tuning: Tuning;
  /** The level's id. */
  level: string;
}

/** What a room on `level` is played on, with `content` as it is shipped. */
export function roomSetupOf(content: Content, level: string): RoomSetup {
  return { content, level, tuning: defaultTuning(content) };
}

/** What the match's rolls come from: the room's code, so a room logged is a room played again. */
export function seedOf(code: string): number {
  return Math.floor(chance([...code].map((character) => character.charCodeAt(0))) * 2 ** 32);
}

/** Each room setup's match setups, by the loadouts played: made once for as long as they are. */
const matchSetups = keptForEach((_setup: RoomSetup) => new WeakMap<BySeat<Loadout>, MatchSetup>());

/** What a room's match is played on. */
export interface PlayedRoom {
  /** The room's code. */
  code: string;
  /** What each seat plays with. */
  loadouts: BySeat<Loadout>;
}

/** What `room`'s match is played on: the same object until someone takes or frees a seat. */
export function matchSetupOf({ code, loadouts }: PlayedRoom, setup: RoomSetup): MatchSetup {
  const kept = matchSetups(setup);
  let made = kept.get(loadouts);
  if (!made) {
    made = createMatchSetup({ ...setup, seed: seedOf(code), loadouts });
    kept.set(loadouts, made);
  }

  return made;
}
