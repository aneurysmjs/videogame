import { type Content, defaultTuning } from '@/modules/game/lib/content';
import { defaultCharacter, defaultLoadout } from '@/modules/game/lib/loadout';
import {
  type FrameTimes,
  type FullMatchFrame,
  type MatchFrame,
  matchFrameOf,
} from '@/modules/game/lib/matchFrame';
import type { PlayerState } from '@/modules/game/lib/physics';
import { createMatchSetup } from '@/modules/game/lib/step/matchSetup';
import { createMatchState } from '@/modules/game/lib/step/matchState';

/**
 * A frame of a match the server plays, as this page draws it. The server says how each player
 * moves and nothing else yet, so a seat is a player as a match starts her (all her health, the
 * first weapon in her hands, nothing in flight) with her movement filled in.
 */

/** An online match as it starts: what its frames are filled in from. */
export type RemoteMatch = FullMatchFrame;

export interface RemoteMatchParams {
  content: Content;
  /** The level's id, as `welcome` names it. */
  level: string;
  /** How many seats the room has. */
  seats: number;
}

/** No time passed: a match as it starts is never drawn as it is. */
const AT_START: FrameTimes = { alpha: 1, elapsed: 0, real: 0, owed: 0, step: 0 };

/**
 * A match of `seats` as it starts. Everyone is the first character, as the server has it, with the
 * first weapon of her own loadout alone, so no other's model is fetched, and no drones: nothing
 * says yet where they fly.
 */
export function startRemoteMatch({ content, level, seats }: RemoteMatchParams): RemoteMatch {
  const hers = defaultLoadout(defaultCharacter(content));
  const loadout = { ...hers, weapons: hers.weapons.slice(0, 1), drones: [] };
  const setup = createMatchSetup({
    content,
    level,
    tuning: defaultTuning(content),
    // Nothing here is rolled from it: the page steps none of this.
    seed: 0,
    loadouts: Array.from({ length: seats }, () => loadout),
  });

  return matchFrameOf({
    ...AT_START,
    match: createMatchState(setup),
    setup,
    you: 0,
    respawned: false,
  });
}

/** A player as a frame draws her. */
export interface RemotePlayer {
  /** Her movement at the moment drawn, already between the two states either side of it. */
  player: PlayerState;
  /** She was not drawn in the frame before: she faces where she does at once. */
  arrived: boolean;
}

export interface RemoteFrameParams extends FrameTimes {
  /** Each seat's player, by seat: `null`, or nothing, for one not drawn. */
  players: readonly (RemotePlayer | null)[];
  /** Whose page this is. */
  you: number;
  /** The camera behind her cuts to her: she was moved too far to follow. */
  cut: boolean;
}

/** The frame of `match` with its players moved to where `players` has them. */
export function remoteFrameOf(
  match: RemoteMatch,
  { players, you, cut, ...times }: RemoteFrameParams,
): MatchFrame {
  return {
    ...times,
    you,
    seats: match.seats.map(({ state, setup, tuning }, seat) => {
      const drawn = players[seat] ?? null;
      if (!drawn) {
        return null;
      }
      const { player, arrived } = drawn;

      return {
        ...times,
        // She is where she is drawn: there is no step to be between two ends of.
        state: {
          ...state,
          player,
          heading: player.facing,
          before: { ...state.before, player: player.position },
        },
        setup,
        tuning,
        yours: seat === you,
        respawned: cut && seat === you,
        arrived,
      };
    }),
    shared: match.shared,
  };
}
