import { z } from 'zod';
import { ROOM_CODE_SHAPE } from '@/modules/game/lib/online/roomCodes';
import type { PlayerState } from '@/modules/game/lib/physics';

/**
 * The online game's protocol, version 1: JSON text frames over one WebSocket, with full names.
 * What each side sends, and the readers that check every message that arrives. The server
 * (Phase 3) reads what clients send with `readClientMessage`; the site (Phase 4) reads what the
 * server sends with `readServerMessage`. The plan is `docs/engineering/two-player-online-
 * multiplayer.md` in videogame-api ("The protocol").
 *
 * Nothing in it assumes two players: seats are a list, and the room says how many it has.
 */

/** The protocol's version: `hello`'s and `welcome`'s `v`. */
export const PROTOCOL_VERSION = 1;

/**
 * The most a client's frame may hold, in bytes. The server closes a socket that sends a longer
 * one (Phase 3 sets it on the socket); the reader refuses a text longer than it too.
 */
export const MAX_CLIENT_FRAME = 2048;

/**
 * The most an angle (`yaw`, `pointing`) may be, either way: a full turn. The client sends angles
 * in (-π, π] (`wrapAngle`, `headingToward`); the margin keeps a client that does not wrap one
 * from being taken for a broken one, and anything past it is nonsense.
 */
export const ANGLE_LIMIT = 2 * Math.PI;

/** The most a ping's `at` may be: milliseconds since the page opened, for 30 years. */
export const MAX_PING_AT = 1e12;

/** Why the server closed a connection: each reason's close code, sent with an `error` first. */
export const CLOSE_CODES = {
  bad_message: 4000,
  unauthorized: 4001,
  version_mismatch: 4002,
  room_not_found: 4003,
  room_full: 4004,
  replaced: 4005,
  idle: 4006,
  flooding: 4007,
  too_slow: 4008,
  auth_timeout: 4009,
  server_full: 4010,
  room_closed: 4011,
  room_failed: 4012,
} as const;

export type CloseReason = keyof typeof CLOSE_CODES;

/** The close code of a server that is restarting: WebSocket's own "service restart". */
export const RESTARTING = 1012;

/** A level's id, as the API takes it and the game names its files: `yard`, `level-2`. */
export const LEVEL_SHAPE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** A move along one axis: back, none or forward (left, none or right). */
export type Axis = -1 | 0 | 1;

/**
 * What a player asks of one step: everything `applyControls` reads, and its place in the
 * player's sequence. Never where she is.
 */
export interface PlayerInput {
  /** One more than the last input's. The server ignores one that goes backwards. */
  seq: number;
  forward: Axis;
  strafe: Axis;
  turn: Axis;
  /** True only on the step the jump key went down. */
  jump: boolean;
  /** The camera's yaw as the step began, before its `turn`: the server applies the turn. */
  yaw: number;
  /** The heading toward what the crosshair is on (`headingToward`), or `null` for none. */
  pointing: number | null;
}

/** The versions a client and a server must share, or the server closes with `version_mismatch`. */
export interface Versions {
  /** A hash of the rules' source files the server runs (`rulesHash`). */
  rules: string;
  /** A hash of all the shipped content (`contentHash`). */
  content: string;
}

interface HelloBase extends Versions {
  t: 'hello';
  v: number;
}

/** Make a room on `level`, with a ticket that makes one (its `room` is `null`). */
export interface MakeRoomHello extends HelloBase {
  ticket: string;
  room: null;
  level: string;
}

/** Join the room `room`, with a ticket for it. */
export interface JoinRoomHello extends HelloBase {
  ticket: string;
  room: string;
}

/** Return to a seat held in `room`, with the `resume` token its `welcome` gave. */
export interface ResumeHello extends HelloBase {
  resume: string;
  room: string;
}

/** The first message, within 5 s of connecting. */
export type HelloMessage = MakeRoomHello | JoinRoomHello | ResumeHello;

/** One step's input, sent once per step of the client's 60 a second. */
export interface InputMessage extends PlayerInput {
  t: 'input';
}

/** Every 2 s, to show the delay: `at` comes back in a `pong`. */
export interface PingMessage {
  t: 'ping';
  at: number;
}

/** The player pressed Exit, or the page is closing. */
export interface LeaveMessage {
  t: 'leave';
}

export type ClientMessage = HelloMessage | InputMessage | PingMessage | LeaveMessage;

/** A seat as the roster shows it: who sits in it, and whether they are connected. */
export interface RosterSeat {
  /** The player's handle, or `null` for none ("Player 2"). */
  name: string | null;
  connected: boolean;
}

/** After a good `hello`. */
export interface WelcomeMessage {
  t: 'welcome';
  v: number;
  /** The room's code. */
  room: string;
  /** The level it is played on. */
  level: string;
  /** Every seat, `null` where it is free: as many as the room has. */
  seats: (RosterSeat | null)[];
  /** Which of them is yours. */
  you: number;
  /** The room's tick as it welcomed you. */
  tick: number;
  /** Ticks a second. */
  tickRate: number;
  /** States a second: the client reads it, so the server can change it without a new client. */
  sendRate: number;
  /** Whether this is a return to a seat you held. */
  returning: boolean;
  /** The token that returns you to this seat, within 30 s of a drop. */
  resume: string;
}

/** A seat as a `state` carries it. */
export interface SeatState {
  connected: boolean;
  /** The `seq` of the input the last step used, or `null` before the first. */
  ack: number | null;
  player: PlayerState;
}

/** Every tick: the whole room, so any state can be skipped or lost without harm. */
export interface StateMessage {
  t: 'state';
  tick: number;
  /** Every seat, `null` where it is free. */
  seats: (SeatState | null)[];
}

/** Whenever someone joins, leaves, drops or returns: every seat, the whole list each time. */
export interface RosterMessage {
  t: 'roster';
  seats: (RosterSeat | null)[];
}

/** After a `ping`, with its `at`. */
export interface PongMessage {
  t: 'pong';
  at: number;
}

/** Just before the server closes the connection, with the close code's reason. */
export interface ErrorMessage {
  t: 'error';
  code: CloseReason;
}

export type ServerMessage =
  | WelcomeMessage
  | StateMessage
  | RosterMessage
  | PongMessage
  | ErrorMessage;

/** A message as read: what it is, or why it was refused (the server closes with that reason). */
export type Read<M> = ReadMessage<M> | ReadRefusal;

export interface ReadMessage<M> {
  ok: true;
  message: M;
}

export interface ReadRefusal {
  ok: false;
  reason: 'bad_message' | 'version_mismatch';
}

const axis = z.union([z.literal(-1), z.literal(0), z.literal(1)]);
const angle = z.number().min(-ANGLE_LIMIT).max(ANGLE_LIMIT);
/** A hash as a build makes it: compared, not parsed, so another length is a mismatch, not a bug. */
const version = z.string().regex(/^[0-9a-z]{1,64}$/);
const roomCode = z.string().regex(ROOM_CODE_SHAPE);
const ticket = z.string().min(1).max(MAX_CLIENT_FRAME);
const resume = z.string().min(1).max(128);
const helloBase = {
  t: z.literal('hello'),
  v: z.literal(PROTOCOL_VERSION),
  rules: version,
  content: version,
};

const clientMessage: z.ZodType<ClientMessage> = z.union([
  z.strictObject({ ...helloBase, ticket, room: z.null(), level: z.string().regex(LEVEL_SHAPE) }),
  z.strictObject({ ...helloBase, ticket, room: roomCode }),
  z.strictObject({ ...helloBase, resume, room: roomCode }),
  z.strictObject({
    t: z.literal('input'),
    seq: z.int().min(0),
    forward: axis,
    strafe: axis,
    turn: axis,
    jump: z.boolean(),
    yaw: angle,
    pointing: angle.nullable(),
  }),
  z.strictObject({ t: z.literal('ping'), at: z.number().min(0).max(MAX_PING_AT) }),
  z.strictObject({ t: z.literal('leave') }),
]);

const vec3 = z.object({ x: z.number(), y: z.number(), z: z.number() });
const playerState = z.object({
  position: vec3,
  velocity: vec3,
  grounded: z.boolean(),
  facing: z.number(),
  jumpBuffer: z.number(),
  airTime: z.number(),
  airJumps: z.int().min(0),
});
const rosterSeat = z.object({ name: z.string().nullable(), connected: z.boolean() }).nullable();
const tick = z.int().min(0);
const rate = z.number().positive().max(1000);

// The server's messages are read as objects, not strict ones: a later server may add to them
// (a team for each seat, scores, the flags) without changing what is there.
const serverMessage: z.ZodType<ServerMessage> = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('welcome'),
    v: z.literal(PROTOCOL_VERSION),
    room: roomCode,
    level: z.string().regex(LEVEL_SHAPE),
    seats: z.array(rosterSeat).min(1),
    you: z.int().min(0),
    tick,
    tickRate: rate,
    sendRate: rate,
    returning: z.boolean(),
    resume,
  }),
  z.object({
    t: z.literal('state'),
    tick,
    seats: z.array(
      z
        .object({ connected: z.boolean(), ack: z.int().min(0).nullable(), player: playerState })
        .nullable(),
    ),
  }),
  z.object({ t: z.literal('roster'), seats: z.array(rosterSeat).min(1) }),
  z.object({ t: z.literal('pong'), at: z.number() }),
  z.object({
    t: z.literal('error'),
    code: z.enum(Object.keys(CLOSE_CODES) as [CloseReason, ...CloseReason[]]),
  }),
]);

const BAD_MESSAGE: ReadRefusal = { ok: false, reason: 'bad_message' };
const VERSION_MISMATCH: ReadRefusal = { ok: false, reason: 'version_mismatch' };

/** `text` as JSON, or `undefined` when it is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Whether `value` says it is a `t` message of another version of the protocol: a number in `v`
 * that is not ours. Read before the message's shape, which a later version may have changed.
 */
function otherVersion(value: unknown, t: string): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const { t: kind, v } = value as Record<string, unknown>;

  return kind === t && typeof v === 'number' && v !== PROTOCOL_VERSION;
}

interface ReadParams<M> {
  first: string;
  schema: z.ZodType<M>;
}

function read<M>(text: string, { first, schema }: ReadParams<M>): Read<M> {
  const value = parseJson(text);
  if (otherVersion(value, first)) {
    return VERSION_MISMATCH;
  }
  const parsed = schema.safeParse(value);

  return parsed.success ? { ok: true, message: parsed.data } : BAD_MESSAGE;
}

/**
 * A client's message, as the server reads it: one of the four, exactly as the protocol has it,
 * or `bad_message`. A `hello` of another protocol version is `version_mismatch`, whatever else
 * it holds. Every number must be finite and in its range: JSON's `1e999` is `Infinity`, and is
 * refused. Comparing `rules` and `content` with the server's is `sameVersions`.
 */
export function readClientMessage(text: string): Read<ClientMessage> {
  if (text.length > MAX_CLIENT_FRAME) {
    return BAD_MESSAGE;
  }

  return read(text, { first: 'hello', schema: clientMessage });
}

/**
 * A server's message, as the site reads it: one of the five, or `bad_message`. Fields it does not
 * know are dropped, not refused. A `welcome` of another protocol version is `version_mismatch`.
 */
export function readServerMessage(text: string): Read<ServerMessage> {
  return read(text, { first: 'welcome', schema: serverMessage });
}

/** Whether a `hello`'s versions are the server's own. */
export function sameVersions(hello: Versions, ours: Versions): boolean {
  return hello.rules === ours.rules && hello.content === ours.content;
}

/** A message as the frame's text. */
export function encodeMessage(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message);
}
