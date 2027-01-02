import type { BodiesPort } from '@/modules/game/lib/bodies';
import { STEP } from '@/modules/game/lib/clock';
import { levelOf, type Loadout } from '@/modules/game/lib/content';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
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
import {
  type History,
  type Look,
  lookBack,
  NO_HISTORY,
  remembered,
  type Seeable,
} from '@/modules/game/lib/online/lookBack';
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
import { matchSetupOf, type RoomSetup, seedOf } from '@/modules/game/lib/online/roomSetup';
import { allFinite, isSound } from '@/modules/game/lib/online/soundness';
import { pickPlace } from '@/modules/game/lib/online/spawns';
import type { PlayerState } from '@/modules/game/lib/physics';
import type { GameInput } from '@/modules/game/lib/step/input';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import {
  type BySeat,
  createMatchState,
  type FiredBySeat,
  type MatchState,
  type SeatState,
} from '@/modules/game/lib/step/matchState';
import { comesBack, isAlive } from '@/modules/game/lib/vitals';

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
 * the level, or that seat starts again. Then the tick is counted and the room's state encoded once:
 * the same bytes for every seat.
 *
 * - **Seats are a list**, as many as the room has. Nothing assumes two.
 * - **Players pass through each other, and nothing one fires touches another**: a seat in a match is
 *   a match of her alone (`lib/match.ts`).
 * - **The match steps every seat**, so a free one is played by a stand-in with no drones, who asks
 *   nothing and is told to no page. A player who takes the seat starts it afresh, with her loadout.
 * - **Players start, and come back, apart**: the room picks each a place out of her living
 *   opponents' sight and far from them (`lib/online/spawns.ts`), from the match's seed.
 * - **It remembers where each player was** for half a second, and works out for each input where the
 *   others were on the screen of whoever sent it (`lib/online/lookBack.ts`). Nobody is hurt by it
 *   yet: it is for the server's log.
 * - **A dropped seat is kept**: she stands still until her player returns, or the server frees it.
 *   What she fired flies on meanwhile; once the seat is freed, all of hers is gone.
 */

/** Ticks a second: one step of the rules each, as single-player's clock runs them. */
export const TICK_RATE = Math.round(1 / STEP);

/** States a second (the plan's decision 10): one every tick. `welcome` tells the client. */
export const SEND_RATE = TICK_RATE;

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
  /** Which of the room's arrivals she was, from 1: who is placed first when two are at once. */
  arrival: number;
  /** Times she was put back in the match: she came back, or a number of hers broke. */
  returns: number;
  /** Where she has been, for the others' shots. */
  history: History;
  /** The last moment an input of hers was judged at (`PlayerInput.seen`), or `null` for none. */
  seen: number | null;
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
  /** Players seated since it was made, those who have left too. */
  arrivals: number;
  /** What each seat plays with, a free one's stand-in too. Another list as soon as one changes. */
  loadouts: BySeat<Loadout>;
  /** The match, every seat's: a free one's is its stand-in's. */
  match: MatchState;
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
    arrivals: 0,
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
  /** Where she starts: the level's spawn for `null`, which a stand-in has. */
  spawn: Vec3 | null;
}

/** `room` with seat `index` started afresh, playing `loadout`. */
function playedBy(room: Room, { index, loadout, setup, spawn }: PlayedByParams): Room {
  const loadouts = room.loadouts.map((each, at) => (at === index ? loadout : each));
  const fresh = createMatchState(
    matchSetupOf({ code: room.code, loadouts }, setup),
    loadouts.map(() => spawn),
  );

  return { ...room, loadouts, match: restarted(room.match, index, fresh) };
}

/** A player to be put in the match: her seat, and what her place is rolled from. */
interface Placed extends Pick<Seat, 'arrival' | 'returns'> {
  index: number;
}

/**
 * Where each of `placed` is put, by seat, `null` for the rest: out of sight of every living player,
 * and far from them (`pickPlace`). Several at once, whoever came to the room first is placed first,
 * and the next out of her sight too: never by seat, which would give one of them her pick of places.
 */
function placesFor(
  { code, seats, match }: Pick<Room, 'code' | 'seats' | 'match'>,
  placed: readonly Placed[],
  { content, level: id }: RoomSetup,
): (Vec3 | null)[] {
  const level = levelOf(content, id);
  const put: (Vec3 | null)[] = seats.map(() => null);
  const standing = match.seats.flatMap(({ player, vitals }, index) =>
    seats[index] && isAlive(vitals) && placed.every((each) => each.index !== index)
      ? [player.position]
      : [],
  );
  for (const { index, arrival, returns } of [...placed].sort((a, b) => a.arrival - b.arrival)) {
    const place = pickPlace({
      level,
      lens: content.camera.settings,
      foes: standing,
      roll: [seedOf(code), arrival, returns],
    });
    put[index] = place;
    if (place) {
      standing.push(place);
    }
  }

  return put;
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
 * with the loadout she has, or else in the first free seat, placed apart from whoever is there, with
 * `loadout` if she may play it. `null` when the room is full.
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
  const arrivals = room.arrivals + 1;
  const seat: Seat = {
    account,
    name,
    connected: true,
    queue: EMPTY_QUEUE,
    movedAt: room.tick,
    arrival: arrivals,
    returns: 0,
    history: NO_HISTORY,
    seen: null,
  };

  const played = playedLoadout(loadout, setup.content);
  const spawns = placesFor(room, [{ index: free, arrival: arrivals, returns: 0 }], setup);
  const started = playedBy(room, {
    index: free,
    loadout: played.loadout,
    setup,
    spawn: spawns[free],
  });

  return {
    room: {
      ...started,
      arrivals,
      seats: room.seats.map((each, at) => (at === free ? seat : each)),
    },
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
    playedBy(room, { index: seat, loadout: standIn(setup), setup, spawn: null }),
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
 * started again, placed as one who comes back is. Whoever keeps the room's physics worlds makes
 * that seat's again.
 */
export interface PlayerReset {
  kind: 'reset';
  seat: number;
  /** Her movement as the step left it, before she was put back. */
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
  /**
   * What each input each seat used was judged by, in the order they were used (none for a free seat,
   * nor for an input her page did not send): for the log.
   */
  looks: (readonly Look[])[];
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

/** What a seat's inputs of a tick were judged by, and the last moment they used. */
interface SeatLooks {
  looks: Look[];
  seen: number | null;
}

/**
 * What the inputs seat `index` used in `tick` are judged by: everyone else where its player saw them.
 * Only inputs her page sent: what she does for want of one was made by nobody who saw anything.
 */
function looksOf(
  { seats, match }: Pick<Room, 'seats' | 'match'>,
  { index, tick, taken }: { index: number; tick: number; taken: TakenInput | null },
): SeatLooks {
  let seen = seats[index]?.seen ?? null;
  if (taken?.use !== 'fresh') {
    return { looks: [], seen };
  }
  const others = seats.flatMap((seat, at): Seeable[] =>
    seat && at !== index
      ? [{ seat: at, history: seat.history, up: isAlive(match.seats[at].vitals) }]
      : [],
  );
  const looks = taken.inputs.map((input) => {
    const looked = lookBack(input.seen, { tick, last: seen, others });
    seen = looked.last;

    return looked.look;
  });

  return { looks, seen };
}

/** Those of `room` who come back in this step, and what their places are rolled from. */
function returning({ seats, match }: Room): Placed[] {
  return seats.flatMap((seat, index) =>
    seat && comesBack(match.seats[index].vitals, STEP)
      ? [{ index, arrival: seat.arrival, returns: seat.returns + 1 }]
      : [],
  );
}

/** One tick of `room`: the match stepped once, the tick counted, and the state encoded once. */
export function stepRoom(room: Room, { setup, bodies }: StepRoomParams): RoomStep {
  const tick = room.tick + 1;
  const played = matchSetupOf(room, setup);
  const taken = room.seats.map(
    (seat) => seat && (seat.connected ? takeInput(seat.queue) : takeNone(seat.queue)),
  );
  const judged = taken.map((each, index) => looksOf(room, { index, tick, taken: each }));
  const back = returning(room);
  const step = stepMatch(room.match, {
    inputs: taken.map((each, index) => (each ? inputsOf(each, room.match.seats[index]) : [])),
    spawns: back.length > 0 ? placesFor(room, back, setup) : undefined,
    dt: STEP,
    setup: played,
    ports: { laser: NO_LASER_PORT, bodies },
  });

  const events: RoomEvent[] = [];
  let { match } = step;
  const broken: Placed[] = [];
  for (const [index, seat] of room.seats.entries()) {
    if (seat && !isSeatSound({ match, index }, played.shared.level)) {
      const { player } = match.seats[index];
      const input = taken[index]?.inputs.at(-1) ?? null;
      events.push({ kind: 'reset', seat: index, player, input });
      broken.push({ index, arrival: seat.arrival, returns: seat.returns + 1 });
    }
  }
  if (broken.length > 0) {
    const fresh = createMatchState(played, placesFor({ ...room, match }, broken, setup));
    for (const { index } of broken) {
      match = restarted(match, index, fresh);
    }
  }
  const again = new Set([...back, ...broken].map(({ index }) => index));
  const seats = room.seats.map((seat, index) => {
    const used = taken[index];
    if (!seat || !used) {
      return null;
    }
    const asked = used.use === 'fresh' && used.inputs.some(asksAnything);

    const { player, vitals } = match.seats[index];
    const started = again.has(index);

    return {
      ...seat,
      queue: used.queue,
      movedAt: asked ? tick : seat.movedAt,
      returns: seat.returns + Number(started),
      history: remembered(started ? NO_HISTORY : seat.history, tick, {
        position: player.position,
        up: isAlive(vitals),
      }),
      seen: judged[index].seen,
    };
  });
  const next: Room = { ...room, tick, seats, match };

  return {
    room: next,
    state: encodeMessage(stateOf(next, step.events)),
    uses: taken.map((each) => each && each.use),
    looks: judged.map(({ looks }) => looks),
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
