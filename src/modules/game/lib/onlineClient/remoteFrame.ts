import { STEP } from '@/modules/game/lib/clock';
import type { Content, Loadout } from '@/modules/game/lib/content';
import { defaultCharacter, defaultLoadout } from '@/modules/game/lib/loadout';
import { type FrameTimes, type MatchFrame, matchFrameOf } from '@/modules/game/lib/matchFrame';
import type { Moment } from '@/modules/game/lib/online/interpolation';
import type { SentSeat, SentWorld } from '@/modules/game/lib/online/protocol';
import { matchSetupOf, roomSetupOf } from '@/modules/game/lib/online/room';
import type { PlayerState } from '@/modules/game/lib/physics';
import type { MatchSetup } from '@/modules/game/lib/step/matchSetup';
import {
  createMatchState,
  type MatchState,
  type SeatState,
  type SharedState,
} from '@/modules/game/lib/step/matchState';
import type { Vitals } from '@/modules/game/lib/vitals';

/**
 * A frame of a match the server plays, as this page draws it: a match's state put together again
 * from the states the server sent (`Moment`), and handed to the views as one stepped here is
 * (`matchFrameOf`). What a state does not carry (the enemies' side of a match, which has none
 * online, and where its last step began) is filled in: the first as a match starts, the second
 * from the state before.
 */

/** An online match as it is played: who plays with what, and the match as it starts. */
export interface RemoteMatch {
  setup: MatchSetup;
  start: MatchState;
}

export interface RemoteMatchParams {
  content: Content;
  /** The room's code, as `welcome` names it: what the match's rolls come from, on both sides. */
  code: string;
  /** The level's id, as `welcome` names it. */
  level: string;
  /** What each seat plays, `null` for a free one, as the roster has them. */
  loadouts: readonly (Loadout | null)[];
}

/**
 * The match the room `code` plays with `loadouts`, set up as the server sets it up (`matchSetupOf`,
 * its room's own): a free seat's is the first character's, and nobody is drawn in it.
 */
export function startRemoteMatch({
  content,
  code,
  level,
  loadouts,
}: RemoteMatchParams): RemoteMatch {
  const nobody = { ...defaultLoadout(defaultCharacter(content)), drones: [] };
  const setup = matchSetupOf(
    { code, loadouts: loadouts.map((loadout) => loadout ?? nobody) },
    roomSetupOf(content, level),
  );

  return { setup, start: createMatchState(setup) };
}

/** A player as a frame draws her. */
export interface RemotePlayer {
  /** Her movement at the moment drawn, already between the two states either side of it. */
  player: PlayerState;
  /** She moved too far between the two states to slide: her drones do not either. */
  jumped: boolean;
  /** She was not drawn in the frame before: she faces where she does at once. */
  arrived: boolean;
  /** Her health, when it is known later than the moment drawn: her own page's. */
  vitals?: Vitals;
}

export interface RemoteFrameParams extends FrameTimes {
  /** The states the frame is drawn from, or `null` before any. */
  moment: Moment | null;
  /** Each seat's player, by seat: `null`, or nothing, for one not drawn. */
  players: readonly (RemotePlayer | null)[];
  /** Whose page this is. */
  you: number;
  /** The camera behind her cuts to her: she was moved too far to follow. */
  cut: boolean;
}

/** Seat `seat` as the states of `moment` have it, or `null` for one they do not. */
function seatAt(
  { from, to, latest }: Moment,
  seat: number,
): { sent: SentSeat; slidFrom: SentSeat; slidTo: SentSeat } | null {
  const slidTo = to.seats[seat] ?? from.seats[seat];
  if (!slidTo) {
    return null;
  }

  return { sent: latest.seats[seat] ?? slidTo, slidFrom: from.seats[seat] ?? slidTo, slidTo };
}

/**
 * A seat as the views read it. She is where she is drawn, so she has no step to be between two
 * ends of; her drones and her salvo's circle are drawn between their two states.
 */
function seatOf(
  start: SeatState,
  { player, jumped, vitals }: RemotePlayer,
  { sent, slidFrom, slidTo }: NonNullable<ReturnType<typeof seatAt>>,
): SeatState {
  const { connected: _connected, ack: _ack, ...hers } = sent;
  const before = jumped ? slidTo : slidFrom;

  return {
    ...hers,
    interceptions: start.interceptions,
    player,
    heading: player.facing,
    vitals: vitals ?? sent.vitals,
    drones: slidTo.drones,
    targeting: slidTo.targeting,
    before: { player: player.position, drones: before.drones, targeting: before.targeting },
  };
}

/** What a state's blasts leave out, for the admin's debug view alone: no page online has it. */
const NOBODY_NEAR = { among: [] };

/** What the seats share, as the views read it. */
function sharedOf(start: SharedState, { from, to, latest }: Moment): SharedState {
  const { rockets, planted, explosions, backblasts }: SentWorld = latest;

  return {
    ...start,
    rockets,
    planted,
    grenades: to.grenades,
    explosions: {
      ...explosions,
      going: explosions.going.map((explosion) => ({ ...explosion, ...NOBODY_NEAR })),
    },
    backblasts,
    before: { ...start.before, rockets, planted, grenades: from.grenades },
  };
}

/** The frame of `match` at `moment`, with its players where `players` has them. */
export function remoteFrameOf(
  { setup, start }: RemoteMatch,
  { moment, players, you, cut, ...times }: RemoteFrameParams,
): MatchFrame {
  const sent = start.seats.map((_, seat) => moment && players[seat] && seatAt(moment, seat));
  const match: MatchState = {
    seats: start.seats.map((each, seat) => {
      const player = players[seat];
      const from = sent[seat];

      return player && from ? seatOf(each, player, from) : each;
    }),
    shared: moment ? sharedOf(start.shared, moment) : start.shared,
  };
  const frame = matchFrameOf({
    ...times,
    ...(moment ? { alpha: moment.share, owed: moment.ahead * STEP } : {}),
    match,
    setup,
    you,
    respawned: cut,
  });

  return {
    ...frame,
    seats: frame.seats.map((seat, index) =>
      sent[index] ? { ...seat, arrived: players[index]?.arrived ?? false } : null,
    ),
  };
}
