import { type MatchSetup, seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import {
  gameOfMatch,
  matchOfGame,
  type MatchState,
  type SharedState,
} from '@/modules/game/lib/step/matchState';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * What a frame of a match is drawn from (`MatchFrame`), as plain data: each seat as the game she
 * plays, and once what the seats share. Whoever steps the match (this page, or a server) is not
 * in it: both are drawn from the same frame.
 */

/** Where a frame is between two steps, and the time it covers. */
export interface FrameTimes {
  /** How far the frame is from the state's `before` (0) to the state (1). */
  alpha: number;
  /** Game time since the last frame: what the game does slows and stops with it. */
  elapsed: number;
  /** Real time since the last frame: what answers the player (the camera) goes by it. */
  real: number;
  /** Game time owed to the rules: shots are drawn that far on from their last step. */
  owed: number;
  /** Steps run since the game began: the game's own clock, in whole steps. */
  step: number;
}

/** A seat in a frame: the game she plays, as a game of one is drawn. */
export interface SeatFrame extends FrameTimes {
  /**
   * The game as the last step left it, `state.before` as that step began. Of the rockets, the
   * grenades and the charges it has her own (`FiredBySeat`), and of the rest the match's.
   */
  state: GameState;
  /**
   * What she plays on and with now (the level, the content, her weapons, the tuning): a view reads
   * it here and never keeps one of its own.
   */
  setup: GameSetup;
  /** `setup.tuning`. */
  tuning: Tuning;
  /** Whether this is the page of the player in the seat: the camera follows her. */
  yours: boolean;
  /**
   * She came back in a step of this frame, or was moved too far to follow: the camera behind her
   * cuts to her.
   */
  respawned: boolean;
  /**
   * She is drawn for the first time, or for the first time since she was away: she faces where she
   * faces at once, rather than turn there.
   */
  arrived: boolean;
  /**
   * Where her drones and their shots are between two steps, when they are not drawn at the seat's
   * own moment: on her own page of an online match, where she is drawn ahead of the server and they
   * are not. The seat's own `alpha` and `owed` unless given.
   */
  dronesAt?: Pick<FrameTimes, 'alpha' | 'owed'>;
}

/** What a frame of a match is drawn from. */
export interface MatchFrame extends FrameTimes {
  /** Whose page this is: the seat the camera follows, and whose aim is drawn. */
  you: number;
  /** Each seat, seat 0 first: `null` for one nobody is in, which is not drawn. */
  seats: readonly (SeatFrame | null)[];
  /**
   * What the seats share, drawn once however many they are. What they fired is by seat: an id
   * there is one of a seat's, so a thing is told from another by its seat and its id.
   */
  shared: SharedState;
}

/** A frame of a match with a player in every seat. */
export interface FullMatchFrame extends MatchFrame {
  seats: readonly SeatFrame[];
}

export interface MatchFrameParams extends FrameTimes {
  match: MatchState;
  setup: MatchSetup;
  you: number;
  /** Whether the player in seat `you` came back in a step of this frame. */
  respawned: boolean;
}

/** `match` as the game the player in `seat` plays: hers, and what the seats share. */
function gameOfSeat({ seats, shared }: MatchState, seat: number): GameState {
  const { before } = shared;

  return gameOfMatch({
    seats: [seats[seat]],
    shared: {
      ...shared,
      rockets: [shared.rockets[seat]],
      grenades: [shared.grenades[seat]],
      planted: [shared.planted[seat]],
      before: {
        ...before,
        rockets: [before.rockets[seat]],
        grenades: [before.grenades[seat]],
        planted: [before.planted[seat]],
      },
    },
  });
}

/** The frame of `match`, played on `setup`, at the times given. */
export function matchFrameOf({
  match,
  setup,
  you,
  respawned,
  ...times
}: MatchFrameParams): FullMatchFrame {
  return {
    ...times,
    you,
    seats: match.seats.map((_, seat) => {
      const played = seatSetupOf(setup, seat);

      return {
        ...times,
        state: gameOfSeat(match, seat),
        setup: played,
        tuning: played.tuning,
        yours: seat === you,
        respawned: respawned && seat === you,
        arrived: false,
      };
    }),
    shared: match.shared,
  };
}

export interface GameFrameParams extends FrameTimes {
  state: GameState;
  setup: GameSetup;
  respawned: boolean;
}

/** The frame of a game of one: a match whose only seat plays `state` on `setup`. */
export function frameOfGame({
  state,
  setup,
  respawned,
  ...times
}: GameFrameParams): FullMatchFrame {
  return {
    ...times,
    you: 0,
    // Her game as it is: taken apart and put together again, it would be the same one.
    seats: [
      { ...times, state, setup, tuning: setup.tuning, yours: true, respawned, arrived: false },
    ],
    shared: matchOfGame(state).shared,
  };
}
