import type { BodiesPort } from '@/modules/game/lib/bodies';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, defaultTuning, type Loadout } from '@/modules/game/lib/content';
import { chance } from '@/modules/game/lib/hash';
import { keptForEach } from '@/modules/game/lib/kept';
import type { Colliders } from '@/modules/game/lib/level';
import { defaultCharacter, defaultLoadout, playedLoadout } from '@/modules/game/lib/loadout';
import { stepMatch } from '@/modules/game/lib/match';
import { NO_LASER_PORT } from '@/modules/game/lib/noLaserPort';
import {
  EMPTY_QUEUE,
  type InputQueue,
  type InputUse,
  queueInput,
  type TakenInput,
  takeInput,
} from '@/modules/game/lib/online/inputQueue';
import { asksAnything, gameInputOf, stillInput } from '@/modules/game/lib/online/playerInput';
import {
  encodeMessage,
  type PlayerInput,
  PROTOCOL_VERSION,
  type RosterMessage,
  type RosterSeat,
  type SentSeat,
  type StateMessage,
  type WelcomeMessage,
} from '@/modules/game/lib/online/protocol';
import { allFinite, isSound } from '@/modules/game/lib/online/soundness';
import type { PlayerState } from '@/modules/game/lib/physics';
import type { GameInput } from '@/modules/game/lib/step/input';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import { createMatchSetup, type MatchSetup } from '@/modules/game/lib/step/matchSetup';
import {
  type BySeat,
  createMatchState,
  type FiredBySeat,
  type MatchState,
  type SeatState,
} from '@/modules/game/lib/step/matchState';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * One match, as plain data: its code, its level, its tick, its seats, and the match itself
 * (`MatchState`). No socket and no timer is in it, and nothing but JSON's values, so a room can be
 * logged, compared, and one day handed to another process. The server keeps rooms and their
 * sockets, and each room's physics worlds; every rule of a room is here.
 *
 * **One tick** (`stepRoom`), 60 times a second: each seat's next input from its queue (two while
 * it catches up after a stall, none while it waits for hers, `lib/online/inputQueue.ts`), then one
 * step of the whole match with them (`stepMatch`), on the shipped content and tuning: the step
 * single-player runs. Every number of a seat that comes out must be finite, and its player inside
 * the level, or that seat starts again at its spawn. Then the tick is counted and the room's state
 * encoded once: the same bytes for every seat.
 *
 * - **Seats are a list**, as many as the room has. Nothing assumes two.
 * - **Players pass through each other, and nothing one fires touches another**: a seat in a match is
 *   a match of her alone (`lib/match.ts`).
 * - **The match steps every seat**, so a free one is played by a stand-in with no drones, who asks
 *   nothing and is told to no page. A player who takes the seat starts it afresh, with her loadout.
 * - **A dropped seat is kept**: she stands still until her player returns, or the server frees it.
 *   What she fired flies on meanwhile; once the seat is freed, all of hers is gone.
 */

/** Ticks a second: one step of the rules each, as single-player's clock runs them. */
export const TICK_RATE = Math.round(1 / STEP);

/** States a second (the plan's decision 10): one every tick. `welcome` tells the client. */
export const SEND_RATE = TICK_RATE;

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

/** A seat with someone in it. */
export interface Seat {
  /** The account it belongs to: the ticket's `sub`. */
  account: string;
  /** The player's handle, or `null` for none. */
  name: string | null;
  /** Whether its player's connection is open. A dropped seat is kept, and she stands still. */
  connected: boolean;
  queue: InputQueue;
  /** The tick of the last input that asked for anything (`asksAnything`): how long she is idle. */
  movedAt: number;
}

export interface Room {
  /** Its code (`roomCode`). */
  code: string;
  /** The id of the level it is played on. */
  level: string;
  /** Steps run since it was made. */
  tick: number;
  /** Every seat, `null` where it is free. */
  seats: readonly (Seat | null)[];
  /** What each seat plays with, a free one's stand-in too. Another list as soon as one changes. */
  loadouts: BySeat<Loadout>;
  /** The match, every seat's: a free one's is its stand-in's. */
  match: MatchState;
}

/** What the match's rolls come from: the room's code, so a room logged is a room played again. */
function seedOf(code: string): number {
  return Math.floor(chance([...code].map((character) => character.charCodeAt(0))) * 2 ** 32);
}

/** Each room setup's match setups, by the loadouts played: made once for as long as they are. */
const matchSetups = keptForEach((_setup: RoomSetup) => new WeakMap<BySeat<Loadout>, MatchSetup>());

/** What `room`'s match is played on: the same object until someone takes or frees a seat. */
export function matchSetupOf(
  { code, loadouts }: Pick<Room, 'code' | 'loadouts'>,
  setup: RoomSetup,
): MatchSetup {
  const kept = matchSetups(setup);
  let made = kept.get(loadouts);
  if (!made) {
    made = createMatchSetup({ ...setup, seed: seedOf(code), loadouts });
    kept.set(loadouts, made);
  }

  return made;
}

/** What the stand-in of a free seat plays with: the first character, and no drones. */
function standIn({ content }: RoomSetup): Loadout {
  return { ...defaultLoadout(defaultCharacter(content)), drones: [] };
}

export interface CreateRoomParams {
  code: string;
  setup: RoomSetup;
  /** How many seats: 2 in this milestone. */
  seats: number;
}

/** A room as it is made: no one in it yet, at tick 0. */
export function createRoom({ code, setup, seats }: CreateRoomParams): Room {
  const loadouts = Array.from({ length: seats }, () => standIn(setup));

  return {
    code,
    level: setup.level,
    tick: 0,
    seats: loadouts.map(() => null),
    loadouts,
    match: createMatchState(matchSetupOf({ code, loadouts }, setup)),
  };
}

/** `list` with its item at `index` as `from` has it. */
function withOne<T>(list: BySeat<T>, index: number, from: BySeat<T>): T[] {
  return list.map((each, at) => (at === index ? from[at] : each));
}

/** What everyone has in the world, with seat `index`'s as `from` has it. */
function withFired<F extends FiredBySeat>(fired: F, index: number, from: FiredBySeat): F {
  return {
    ...fired,
    rockets: withOne(fired.rockets, index, from.rockets),
    grenades: withOne(fired.grenades, index, from.grenades),
    planted: withOne(fired.planted, index, from.planted),
  };
}

/**
 * `match` with seat `index` as `fresh`, a match just made, has it: at her spawn, with nothing fired.
 * A blast of hers already going off is only drawn, and fades by itself.
 */
function restarted(match: MatchState, index: number, fresh: MatchState): MatchState {
  return {
    seats: withOne(match.seats, index, fresh.seats),
    shared: {
      ...withFired(match.shared, index, fresh.shared),
      before: withFired(match.shared.before, index, fresh.shared),
    },
  };
}

interface PlayedByParams {
  index: number;
  loadout: Loadout;
  setup: RoomSetup;
}

/** `room` with seat `index` started afresh, playing `loadout`. */
function playedBy(room: Room, { index, loadout, setup }: PlayedByParams): Room {
  const loadouts = room.loadouts.map((each, at) => (at === index ? loadout : each));
  const fresh = createMatchState(matchSetupOf({ code: room.code, loadouts }, setup));

  return { ...room, loadouts, match: restarted(room.match, index, fresh) };
}

/** `room` with seat `index` changed by `change`; the same room when it is free. */
function withSeat(room: Room, index: number, change: (seat: Seat) => Seat | null): Room {
  const seat = room.seats[index];
  if (!seat) {
    return room;
  }

  return { ...room, seats: room.seats.map((each, at) => (at === index ? change(seat) : each)) };
}

/** The seat `account` holds in `room`, or `null`. */
export function seatOf(room: Room, account: string): number | null {
  const index = room.seats.findIndex((seat) => seat?.account === account);

  return index < 0 ? null : index;
}

export interface TakeSeatParams {
  account: string;
  name: string | null;
  /** What she asks to play with: from her page, so it may be anything (`playedLoadout`). */
  loadout: Loadout;
  setup: RoomSetup;
}

export interface SeatTaken {
  room: Room;
  /** The seat's index: `welcome`'s `you`. */
  seat: number;
  /** Whether it is a seat the account held already, as it was left. */
  returning: boolean;
  /** Whether her loadout is not one she may play: she plays her character's own. */
  refused: boolean;
}

/**
 * Seat `account` in `room`: in the seat it holds already, connected again where she stands and
 * with the loadout she has, or else in the first free seat, at its spawn, with `loadout` if she may
 * play it. `null` when the room is full.
 */
export function takeSeat(
  room: Room,
  { account, name, loadout, setup }: TakeSeatParams,
): SeatTaken | null {
  const held = seatOf(room, account);
  if (held !== null) {
    return { room: returnToSeat(room, held), seat: held, returning: true, refused: false };
  }
  const free = room.seats.indexOf(null);
  if (free < 0) {
    return null;
  }
  const seat: Seat = {
    account,
    name,
    connected: true,
    queue: EMPTY_QUEUE,
    movedAt: room.tick,
  };

  const played = playedLoadout(loadout, setup.content);
  const started = playedBy(room, { index: free, loadout: played.loadout, setup });

  return {
    room: { ...started, seats: room.seats.map((each, at) => (at === free ? seat : each)) },
    seat: free,
    returning: false,
    refused: played.problems.length > 0,
  };
}

/** Seat `index`'s connection dropped: the seat is kept, and she stands still. */
export function dropSeat(room: Room, index: number): Room {
  return withSeat(room, index, (seat) => ({ ...seat, connected: false, queue: EMPTY_QUEUE }));
}

/**
 * Seat `index`'s player is back, where she stood. Her queue starts again, since a new connection
 * starts its `seq` again; and idleness counts from her return.
 */
export function returnToSeat(room: Room, index: number): Room {
  return withSeat(room, index, (seat) => ({
    ...seat,
    connected: true,
    queue: EMPTY_QUEUE,
    movedAt: room.tick,
  }));
}

export interface LeaveSeatParams {
  seat: number;
  setup: RoomSetup;
}

/**
 * Seat `seat`'s player left, or did not come back in time: the seat is free, and everything of hers
 * is gone from the match. Whoever keeps the room's physics worlds makes that seat's again.
 */
export function leaveSeat(room: Room, { seat, setup }: LeaveSeatParams): Room {
  if (!room.seats[seat]) {
    return room;
  }

  return withSeat(
    playedBy(room, { index: seat, loadout: standIn(setup), setup }),
    seat,
    () => null,
  );
}

export interface SeatInputParams {
  seat: number;
  input: PlayerInput;
}

/** An input from seat `seat`'s player, into its queue. Nothing for a seat not connected. */
export function queueSeatInput(room: Room, { seat, input }: SeatInputParams): Room {
  return withSeat(room, seat, (held) =>
    held.connected ? { ...held, queue: queueInput(held.queue, input) } : held,
  );
}

/** What the step did that the server logs. */
export type RoomEvent = PlayerReset;

/**
 * A seat came out of a step with a number not finite, or its player outside the level, and was
 * started again. Whoever keeps the room's physics worlds makes that seat's again.
 */
export interface PlayerReset {
  kind: 'reset';
  seat: number;
  /** Her movement as the step left it, before she was put back on her spawn. */
  player: PlayerState;
  /** The input the step used last. */
  input: PlayerInput | null;
}

export interface RoomStep {
  room: Room;
  /** The room's `state` message, encoded once: the same bytes for every seat. */
  state: string;
  /** How each seat's input came this tick, by seat (`null` for a free one): for the log. */
  uses: (InputUse | null)[];
  events: RoomEvent[];
}

interface SeatAt {
  match: MatchState;
  index: number;
}

/** Whether all of seat `index` is sound: her movement, and every number of hers in the match. */
function isSeatSound({ match: { seats, shared }, index }: SeatAt, level: Colliders): boolean {
  const { before: _before, ...her } = seats[index];

  return (
    isSound(her.player, level) &&
    allFinite(her) &&
    allFinite(shared.rockets[index]) &&
    allFinite(shared.grenades[index]) &&
    allFinite(shared.planted[index])
  );
}

/** What a seat with no connection uses: nothing, and its queue as it is. */
function takeNone(queue: InputQueue): TakenInput {
  return { queue, inputs: [], use: 'still' };
}

/**
 * What the step is given for a seat: what its queue gave, as the step reads it. While she waits for
 * her inputs there are none, and she is not stepped at all: her page steps her by them, and the
 * server, taking them later, keeps to the same path. With no page there, or none heard from yet, one
 * that stands still.
 */
function inputsOf({ use, inputs }: TakenInput, { player }: SeatState): GameInput[] {
  if (use === 'wait') {
    return [];
  }

  return inputs.length > 0 ? inputs.map(gameInputOf) : [stillInput(player)];
}

/** A seat as the `state` message carries it. */
function sentSeat(
  { connected, queue }: Seat,
  { before: _before, interceptions: _stopped, ...her }: SeatState,
): SentSeat {
  return { connected, ack: queue.last?.seq ?? null, ...her };
}

/** Whether `event` is told to the pages: not one of a free seat's stand-in, who is nobody. */
function isTold(event: MatchEvent, seats: Room['seats']): boolean {
  return !('seat' in event) || event.seat === null || seats[event.seat] !== null;
}

/** The room's `state` message, with what the tick caused. */
function stateOf(
  { tick, seats, match }: Pick<Room, 'tick' | 'seats' | 'match'>,
  events: readonly MatchEvent[],
): StateMessage {
  const { rockets, grenades, planted, explosions, backblasts } = match.shared;

  return {
    t: 'state',
    tick,
    seats: seats.map((seat, index) => seat && sentSeat(seat, match.seats[index])),
    rockets,
    grenades,
    planted,
    explosions: {
      ...explosions,
      going: explosions.going.map(({ among: _among, ...explosion }) => explosion),
    },
    backblasts,
    events: events.filter((event) => isTold(event, seats)),
  };
}

export interface StepRoomParams {
  setup: RoomSetup;
  /**
   * The physics engine's world of each seat, a free one's too: the room's own, from the tick it was
   * made. None in a test that fires nothing.
   */
  bodies?: readonly BodiesPort[];
}

/** One tick of `room`: the match stepped once, the tick counted, and the state encoded once. */
export function stepRoom(room: Room, { setup, bodies }: StepRoomParams): RoomStep {
  const tick = room.tick + 1;
  const played = matchSetupOf(room, setup);
  const taken = room.seats.map(
    (seat) => seat && (seat.connected ? takeInput(seat.queue) : takeNone(seat.queue)),
  );
  const step = stepMatch(room.match, {
    inputs: taken.map((each, index) => (each ? inputsOf(each, room.match.seats[index]) : [])),
    dt: STEP,
    setup: played,
    ports: { laser: NO_LASER_PORT, bodies },
  });

  const events: RoomEvent[] = [];
  let { match } = step;
  for (const [index, each] of taken.entries()) {
    if (each && !isSeatSound({ match, index }, played.shared.level)) {
      const { player } = match.seats[index];
      events.push({ kind: 'reset', seat: index, player, input: each.inputs.at(-1) ?? null });
      match = restarted(match, index, createMatchState(played));
    }
  }
  const seats = room.seats.map((seat, index) => {
    const used = taken[index];
    if (!seat || !used) {
      return null;
    }
    const asked = used.use === 'fresh' && used.inputs.some(asksAnything);

    return { ...seat, queue: used.queue, movedAt: asked ? tick : seat.movedAt };
  });
  const next: Room = { ...room, tick, seats, match };

  return {
    room: next,
    state: encodeMessage(stateOf(next, step.events)),
    uses: taken.map((each) => each && each.use),
    events,
  };
}

/** Every seat as the roster shows it. */
function rosterSeats(room: Room): (RosterSeat | null)[] {
  return room.seats.map(
    (seat, index) =>
      seat && { name: seat.name, connected: seat.connected, loadout: room.loadouts[index] },
  );
}

/** The room's `roster` message: sent whenever someone joins, leaves, drops or returns. */
export function rosterOf(room: Room): RosterMessage {
  return { t: 'roster', seats: rosterSeats(room) };
}

export interface WelcomeParams {
  /** The seat taken (`SeatTaken`). */
  seat: number;
  returning: boolean;
  refused: boolean;
  /** The token that returns its player to it: random, made by the server. */
  resume: string;
}

/** The `welcome` for the player just seated in `room`. */
export function welcomeOf(
  room: Room,
  { seat, returning, refused, resume }: WelcomeParams,
): WelcomeMessage {
  return {
    t: 'welcome',
    v: PROTOCOL_VERSION,
    room: room.code,
    level: room.level,
    seats: rosterSeats(room),
    you: seat,
    tick: room.tick,
    tickRate: TICK_RATE,
    sendRate: SEND_RATE,
    returning,
    loadoutRefused: refused,
    resume,
  };
}
