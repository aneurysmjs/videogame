import { STEP } from '@/modules/game/lib/clock';
import { applyControls, type ControlIntent } from '@/modules/game/lib/controls';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import {
  EMPTY_QUEUE,
  type InputQueue,
  type InputUse,
  queueInput,
  type TakenInput,
  takeInput,
} from '@/modules/game/lib/online/inputQueue';
import {
  encodeMessage,
  type PlayerInput,
  PROTOCOL_VERSION,
  type RosterMessage,
  type RosterSeat,
  type SeatState,
  type WelcomeMessage,
} from '@/modules/game/lib/online/protocol';
import { createPlayerState, type PlayerState, stepPlayer } from '@/modules/game/lib/physics';

/**
 * One match, as plain data: its code, its level, its tick and its seats. No socket and no timer
 * is in it, and nothing but JSON's values, so a room can be logged, compared, and one day handed
 * to another process. The server keeps rooms and their sockets; every rule of a room is here.
 *
 * **One tick** (`stepRoom`), 60 times a second: each seat's next input from its queue (two while
 * it catches up after a stall, none while it waits for hers, `lib/online/inputQueue.ts`), and for
 * each, `applyControls` and `stepPlayer` against the level's blocks, with the shipped tuning's
 * speed: the calls single-player makes, with the same arguments. Every number that comes out must
 * be finite and inside the level, or that player goes back to her spawn. Then the tick is counted
 * and the room's state encoded once: the same bytes for every seat.
 *
 * - **Seats are a list**, as many as the room has. Nothing assumes two.
 * - **Players pass through each other**, in this milestone (the plan's decision 6): each seat
 *   steps against the level's blocks alone.
 * - **A dropped seat is kept**: she stands still until her player returns, or the server frees it.
 */

/** Ticks a second: one step of the rules each, as single-player's clock runs them. */
export const TICK_RATE = Math.round(1 / STEP);

/** States a second (the plan's decision 10): one every tick. `welcome` tells the client. */
export const SEND_RATE = TICK_RATE;

/** What a room is played on, the same for its whole life: worked out once, when it is made. */
export interface RoomSetup {
  /** What players collide with: the level's floor and blocks. */
  level: Colliders;
  /** Where each seat starts, by its index (`spawnsOf`). */
  spawns: readonly Vec3[];
  /** How fast she runs: the shipped tuning's (`CharacterTuning.speed`). */
  speed: number;
}

/** A seat with someone in it. */
export interface Seat {
  /** The account it belongs to: the ticket's `sub`. */
  account: string;
  /** The player's handle, or `null` for none. */
  name: string | null;
  /** Whether its player's connection is open. A dropped seat is kept, and she stands still. */
  connected: boolean;
  player: PlayerState;
  queue: InputQueue;
  /** The tick of the last input that asked to move, turn or jump: how long she has been idle. */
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
}

export interface CreateRoomParams {
  code: string;
  level: string;
  /** How many seats: 2 in this milestone. */
  seats: number;
}

/** A room as it is made: no one in it yet, at tick 0. */
export function createRoom({ code, level, seats }: CreateRoomParams): Room {
  return { code, level, tick: 0, seats: Array.from({ length: seats }, () => null) };
}

/** Where seat `index` starts. */
function spawnOf(setup: RoomSetup, index: number): Vec3 {
  return setup.spawns[index] ?? setup.spawns[0];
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
  setup: RoomSetup;
}

export interface SeatTaken {
  room: Room;
  /** The seat's index: `welcome`'s `you`. */
  seat: number;
  /** Whether it is a seat the account held already, as it was left. */
  returning: boolean;
}

/**
 * Seat `account` in `room`: in the seat it holds already, connected again where she stands, or
 * else in the first free seat, at its spawn. `null` when the room is full.
 */
export function takeSeat(room: Room, { account, name, setup }: TakeSeatParams): SeatTaken | null {
  const held = seatOf(room, account);
  if (held !== null) {
    return { room: returnToSeat(room, held), seat: held, returning: true };
  }
  const free = room.seats.indexOf(null);
  if (free < 0) {
    return null;
  }
  const seat: Seat = {
    account,
    name,
    connected: true,
    player: createPlayerState(spawnOf(setup, free)),
    queue: EMPTY_QUEUE,
    movedAt: room.tick,
  };

  return {
    room: { ...room, seats: room.seats.map((each, at) => (at === free ? seat : each)) },
    seat: free,
    returning: false,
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

/** Seat `index`'s player left, or did not come back in time: the seat is free. */
export function leaveSeat(room: Room, index: number): Room {
  return withSeat(room, index, () => null);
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

/** A seat's player came out of a step with a number not finite, or outside the level. */
export interface PlayerReset {
  kind: 'reset';
  seat: number;
  /** Her state as the step left it, before she was put back on her spawn. */
  player: PlayerState;
  /** The input the step used. */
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

/** No keys: what a seat with no input, or no connection, steps with. */
const STILL: ControlIntent = { forward: 0, strafe: 0, turn: 0, jump: false };

/** Whether `input` asks for anything: a move, a turn or a jump. */
export function asksToMove(input: PlayerInput): boolean {
  return input.forward !== 0 || input.strafe !== 0 || input.turn !== 0 || input.jump;
}

function isVecSound(v: Vec3): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

/** Whether every number of `player` is finite, and she stands inside `level`. */
export function isSound(player: PlayerState, level: Colliders): boolean {
  const { position, velocity, facing, jumpBuffer, airTime, airJumps } = player;

  return (
    isVecSound(position) &&
    isVecSound(velocity) &&
    [facing, jumpBuffer, airTime, airJumps].every(Number.isFinite) &&
    Math.abs(position.x) <= level.halfExtent &&
    Math.abs(position.z) <= level.halfExtent &&
    position.y >= 0
  );
}

interface SeatStep {
  seat: Seat;
  use: InputUse;
  resets: PlayerReset[];
}

interface StepSeatParams {
  index: number;
  setup: RoomSetup;
  /** The tick this step makes. */
  tick: number;
}

interface MoveParams {
  input: PlayerInput | null;
  setup: RoomSetup;
}

/** One step of `player` with `input` (none: she stands), as single-player takes it. */
function moved(player: PlayerState, { input, setup }: MoveParams): PlayerState {
  const controlled = applyControls(input ?? STILL, {
    aim: { cameraYaw: input?.yaw ?? 0, heading: player.facing },
    pointing: input?.pointing ?? null,
    dt: STEP,
  });

  return stepPlayer(player, {
    input: controlled.move,
    level: setup.level,
    dt: STEP,
    speed: setup.speed,
  });
}

/**
 * One tick of a seat: a step for each input its queue gives (two while it catches up, one
 * otherwise, and a step standing still when none has ever come), each checked as it comes out.
 * While she waits for her inputs she is not stepped at all: her page steps her by them, and the
 * server, taking them later, keeps to the same path.
 */
function stepSeat(seat: Seat, { index, setup, tick }: StepSeatParams): SeatStep {
  const taken: TakenInput = seat.connected
    ? takeInput(seat.queue)
    : { queue: seat.queue, inputs: [], use: 'still' };
  const steps = taken.use === 'wait' ? [] : taken.inputs.length > 0 ? taken.inputs : [null];
  const resets: PlayerReset[] = [];
  const player = steps.reduce((from, input) => {
    const next = moved(from, { input, setup });
    if (isSound(next, setup.level)) {
      return next;
    }
    resets.push({ kind: 'reset', seat: index, player: next, input });
    return createPlayerState(spawnOf(setup, index));
  }, seat.player);
  const asked = taken.use === 'fresh' && taken.inputs.some(asksToMove);

  return {
    seat: { ...seat, player, queue: taken.queue, movedAt: asked ? tick : seat.movedAt },
    use: taken.use,
    resets,
  };
}

/** A seat as the `state` message carries it. */
function seatState(seat: Seat | null): SeatState | null {
  return (
    seat && { connected: seat.connected, ack: seat.queue.last?.seq ?? null, player: seat.player }
  );
}

/** One tick of `room`: every seat stepped, the tick counted, and the state encoded once. */
export function stepRoom(room: Room, setup: RoomSetup): RoomStep {
  const tick = room.tick + 1;
  const events: RoomEvent[] = [];
  const uses: (InputUse | null)[] = [];
  const seats = room.seats.map((seat, index) => {
    if (!seat) {
      uses.push(null);
      return null;
    }
    const stepped = stepSeat(seat, { index, setup, tick });
    uses.push(stepped.use);
    events.push(...stepped.resets);

    return stepped.seat;
  });
  const next: Room = { ...room, tick, seats };

  return {
    room: next,
    state: encodeMessage({ t: 'state', tick, seats: seats.map(seatState) }),
    uses,
    events,
  };
}

/** Every seat as the roster shows it. */
function rosterSeats(room: Room): (RosterSeat | null)[] {
  return room.seats.map((seat) => seat && { name: seat.name, connected: seat.connected });
}

/** The room's `roster` message: sent whenever someone joins, leaves, drops or returns. */
export function rosterOf(room: Room): RosterMessage {
  return { t: 'roster', seats: rosterSeats(room) };
}

export interface WelcomeParams {
  /** The seat taken (`SeatTaken`). */
  seat: number;
  returning: boolean;
  /** The token that returns its player to it: random, made by the server. */
  resume: string;
}

/** The `welcome` for the player just seated in `room`. */
export function welcomeOf(room: Room, { seat, returning, resume }: WelcomeParams): WelcomeMessage {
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
    resume,
  };
}
