import { z } from 'zod';
import type { Backblasts } from '@/modules/game/lib/backblast';
import type { Loadout } from '@/modules/game/lib/content';
import type { Explosion, Explosions } from '@/modules/game/lib/explosions';
import type { WeaponKey } from '@/modules/game/lib/inventory';
import { ROOM_CODE_SHAPE } from '@/modules/game/lib/online/roomCodes';
import type { Trigger } from '@/modules/game/lib/shooting';
import type { AimRay } from '@/modules/game/lib/step/input';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import type { FiredBySeat, SeatState } from '@/modules/game/lib/step/matchState';

/**
 * The online game's protocol, version 5: JSON text frames over one WebSocket, with full names.
 * What each side sends, and the readers that check every message that arrives. The server
 * (Phase 3) reads what clients send with `readClientMessage`; the site (Phase 4) reads what the
 * server sends with `readServerMessage`. The plan is `docs/engineering/two-player-online-
 * multiplayer.md` in videogame-api ("The protocol").
 *
 * Nothing in it assumes two players: seats are a list, and the room says how many it has.
 *
 * Version 2 (the plan's Phase 8) adds what the server learns of each page: every `input` says when
 * the page sent it, on the page's own clock (`at`), and every few seconds the page sends a `report`
 * of what it drew and what it saw. No rule reads either: they are for the server's log.
 *
 * Version 3 (the plan's Phase 9) adds to each `report` where and when its largest network
 * correction came, and how many times the player marked a glitch (key G), from when.
 *
 * Version 4 (Phase 4 of the several players plan, `docs/engineering/several-players-in-the-rules.md`
 * there) is the whole match, which the server now steps: an `input` carries the trigger, the aim and
 * the weapon keys; a `hello` carries the loadout she picked, and the `welcome` and the roster what
 * each seat plays; a `state` carries each seat's whole part of the match, what everyone has fired,
 * the blasts going off, and what the tick caused (its events).
 *
 * Version 5 (Phase 1 of `docs/engineering/combat-between-players.md` there) is what combat between
 * players needs: an `input` says which moment of the match its page was drawing (`seen`), and a
 * `state`'s events have two more kinds, a player hurt by a player and one brought down. Nothing
 * sends those two yet.
 */

/** The protocol's version: `hello`'s and `welcome`'s `v`. */
export const PROTOCOL_VERSION = 5;

/**
 * The most a client's frame may hold, in bytes. The server closes a socket that sends a longer
 * one (Phase 3 sets it on the socket); the reader refuses a text longer than it too.
 */
export const MAX_CLIENT_FRAME = 2048;

/**
 * The most an angle (`yaw`) may be, either way: a full turn. The client sends angles
 * in (-π, π] (`wrapAngle`); the margin keeps a client that does not wrap one
 * from being taken for a broken one, and anything past it is nonsense.
 */
export const ANGLE_LIMIT = 2 * Math.PI;

/** What an input's aim may be, and how much a loadout may name: past it, a broken client. */
export const INPUT_BOUNDS = {
  /** Where the camera is, in metres either way: a level is some tens of metres across. */
  origin: 1_000,
  /** How far past the camera the aim starts, in metres. */
  near: 100,
  /**
   * The least and the most the aim's direction may measure. The page sends a unit vector, and the
   * server makes it one again (`gameInputOf`): this only refuses one that points nowhere.
   */
  direction: { least: 0.1, most: 10 },
  /** The ids a loadout's list may hold, and the letters of each. Her rules allow far fewer. */
  slots: 16,
  id: 64,
} as const;

/** The most a ping's `at` may be: milliseconds since the page opened, for 30 years. */
export const MAX_PING_AT = 1e12;

/** The most an input's `seen` may be: a tick no room lives to see (half a year). */
export const MAX_SEEN = 1e9;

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
 * What a player asks of one step: what the step reads of her (`GameInput`, which `gameInputOf`
 * makes of it), and its place in her sequence. Never where she is, nor what she hits.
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
  /** The run key is held. */
  run: boolean;
  /** The left button, as the page's step read it. */
  trigger: Required<Trigger>;
  /** The line from her camera through the crosshair. */
  aim: AimRay;
  /** The weapon key pressed since the last step, or `null`. */
  pick: WeaponKey | null;
  /** Q, R and F, each pressed since the last step. */
  swap: boolean;
  reload: boolean;
  detonate: boolean;
  /**
   * The moment of the match she saw as she aimed: the tick, to two decimals, the others were drawn
   * at in the frame before this step (`seenMoment`). `null` before her page has drawn a state. The
   * server holds it within bounds (`heldSeen`).
   */
  seen: number | null;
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
  /** What she would play with: the server checks it (`playedLoadout`). */
  loadout: Loadout;
}

/** Join the room `room`, with a ticket for it. */
export interface JoinRoomHello extends HelloBase {
  ticket: string;
  room: string;
  /** What she would play with. A seat she holds already keeps the one she has. */
  loadout: Loadout;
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
  /**
   * When the page sent it, in whole ms on the page's own clock (`performance.now()`): only told
   * apart from the page's other inputs, never from the server's clock. The server reads, from the
   * gaps between them, a page that stopped sending from a network that held its inputs back.
   */
  at: number;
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

/** The corrections of one kind in a report: how many, and the largest, in cm. */
export type CorrectionTally = [count: number, largestCm: number];

/** Where and when a correction came: to find what she ran into, in the level. */
export interface CorrectionMoment {
  /** When, in ms since the report began. */
  ms: number;
  /** Where she was predicted before it, in metres, to a tenth. */
  x: number;
  y: number;
  z: number;
  /** The inputs sent that the state had not used yet: how far ahead of the server she was. */
  pending: number;
}

/**
 * What a page saw since its last report, every few seconds (`lib/onlineClient/report.ts`): for the
 * server's log, never for a rule. Every number is in `REPORT_BOUNDS`, which the page keeps to.
 */
export interface ReportMessage {
  t: 'report';
  /** The last input the page sent before it: the report covers the inputs since the last one's. */
  seq: number;
  /** How long it covers, in ms of the page's clock. */
  ms: number;
  /** Frames drawn, and the longest pause between two while the page was shown, in ms. */
  frames: number;
  frameMostMs: number;
  /** Steps the page's clock skipped after a pause past its most (0.25 s): inputs never made. */
  stepsLost: number;
  /** How long the page was hidden, in ms, and how many times it was hidden. */
  hiddenMs: number;
  hides: number;
  /** Inputs sent; of them, those that asked to move (as the server's idle rule reads them)… */
  inputs: number;
  moving: number;
  /** …and those sent still because a menu was open. */
  menu: number;
  /** What the server's states set right of her, by why (`lib/onlineClient/prediction.ts`). */
  rules: CorrectionTally;
  network: CorrectionTally;
  /** …and what the match did to her that she does not predict: a blast's throw, going down. */
  match: CorrectionTally;
  /** Where and when the largest of the network's corrections came, or `null` for none. */
  networkAt: CorrectionMoment | null;
  /** Corrections too far to draw away: she was moved at once. */
  snaps: number;
  /** How far ahead of the server's answer she was, in ms, now and at most; `null` before the game. */
  aheadMs: number | null;
  aheadMostMs: number | null;
  /** The page's own round trip (`ping`), last and largest, in ms; `null` before a `pong`. */
  rttMs: number | null;
  rttMostMs: number | null;
  /** The longest wait between two states the page read, in ms. */
  stateGapMostMs: number;
  /** How many times the player marked a glitch (key G), and the first mark, in ms since it began. */
  marks: number;
  markMs: number | null;
}

export type ClientMessage =
  | HelloMessage
  | InputMessage
  | PingMessage
  | LeaveMessage
  | ReportMessage;

/** A seat as the roster shows it: who sits in it, and whether they are connected. */
export interface RosterSeat {
  /** The player's handle, or `null` for none ("Player 2"). */
  name: string | null;
  connected: boolean;
  /** What its player plays with: who she is, her weapons and her drones. */
  loadout: Loadout;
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
  /**
   * Whether the loadout you asked for is not one you may play: you play your seat's in `seats`,
   * the character's own, instead.
   */
  loadoutRefused: boolean;
  /** The token that returns you to this seat, within 30 s of a drop. */
  resume: string;
}

/**
 * A seat's part of the match as a `state` carries it: all of it but where its last step began,
 * which is the state before, and what its drones stopped of the enemies' fire: there are none.
 */
export type SentPlayer = Omit<SeatState, 'before' | 'interceptions'>;

/** A seat as a `state` carries it. */
export interface SentSeat extends SentPlayer {
  connected: boolean;
  /** The `seq` of the input the last step used, or `null` before the first. */
  ack: number | null;
}

/** An explosion without whom it could reach: that is for a debug view no page online has. */
export type SentExplosion = Omit<Explosion, 'among'>;

/** What everyone has in the world, by seat, and the blasts still drawn. */
export interface SentWorld extends FiredBySeat {
  explosions: Omit<Explosions, 'going'> & { going: readonly SentExplosion[] };
  backblasts: Backblasts;
}

/**
 * Every tick: the whole room, so any state can be skipped or lost without harm but for its events
 * (a sound, a flash): what matters of them is in the state too.
 */
export interface StateMessage extends SentWorld {
  t: 'state';
  tick: number;
  /** Every seat, `null` where it is free. */
  seats: (SentSeat | null)[];
  /** What this tick caused, in the order it happened, everyone's: each page hears them itself. */
  events: readonly MatchEvent[];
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

/**
 * A `report` the reader refused, and the fields that broke it (only names, never what they held).
 * Unlike every other bad message, it closes nothing: a report never moves her, so the server drops
 * it, counts it, and the match goes on.
 */
export interface ReportRefusal {
  ok: false;
  reason: 'bad_report';
  fields: string[];
}

/** A client's message as the server reads it. */
export type ClientRead = ReadMessage<ClientMessage> | ReadRefusal | ReportRefusal;

/** The most each kind of number in a `report` may be. */
export const REPORT_BOUNDS = {
  /** A count: frames, inputs, corrections, steps. */
  count: 100_000,
  /** A time, in ms: an hour. */
  ms: 3_600_000,
  /** A correction's length, in cm: a kilometre. */
  cm: 100_000,
  /** A place, in metres either way: a kilometre. */
  metres: 1_000,
} as const;

const axis = z.union([z.literal(-1), z.literal(0), z.literal(1)]);
const angle = z.number().min(-ANGLE_LIMIT).max(ANGLE_LIMIT);
const { origin: farthest, near: nearest, direction: pointed, slots, id: letters } = INPUT_BOUNDS;
const place = z.number().min(-farthest).max(farthest);
const part = z.number().min(-pointed.most).max(pointed.most);
const aimRay = z.strictObject({
  origin: z.strictObject({ x: place, y: place, z: place }),
  direction: z.strictObject({ x: part, y: part, z: part }).refine(({ x, y, z: along }) => {
    const size = Math.hypot(x, y, along);

    return size >= pointed.least && size <= pointed.most;
  }),
  near: z.number().min(0).max(nearest),
});
const weaponKey = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
const ids = z.array(z.string().max(letters)).max(slots);
/** A loadout by its shape alone: whether she may play it is the room's to say (`takeSeat`). */
const loadout: z.ZodType<Loadout> = z.strictObject({
  character: z.string().max(letters),
  weapons: ids,
  drones: ids,
});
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
  z.strictObject({
    ...helloBase,
    ticket,
    room: z.null(),
    level: z.string().regex(LEVEL_SHAPE),
    loadout,
  }),
  z.strictObject({ ...helloBase, ticket, room: roomCode, loadout }),
  z.strictObject({ ...helloBase, resume, room: roomCode }),
  z.strictObject({
    t: z.literal('input'),
    seq: z.int().min(0),
    forward: axis,
    strafe: axis,
    turn: axis,
    jump: z.boolean(),
    yaw: angle,
    run: z.boolean(),
    trigger: z.strictObject({ held: z.boolean(), pressed: z.boolean(), released: z.boolean() }),
    aim: aimRay,
    pick: weaponKey.nullable(),
    swap: z.boolean(),
    reload: z.boolean(),
    detonate: z.boolean(),
    seen: z.number().min(0).max(MAX_SEEN).nullable(),
    at: z.number().min(0).max(MAX_PING_AT),
  }),
  z.strictObject({ t: z.literal('ping'), at: z.number().min(0).max(MAX_PING_AT) }),
  z.strictObject({ t: z.literal('leave') }),
]);

const count = z.int().min(0).max(REPORT_BOUNDS.count);
const ms = z.int().min(0).max(REPORT_BOUNDS.ms);
const tally = z.tuple([count, z.number().min(0).max(REPORT_BOUNDS.cm)]);
const metres = z.number().min(-REPORT_BOUNDS.metres).max(REPORT_BOUNDS.metres);
const moment = z.strictObject({ ms, x: metres, y: metres, z: metres, pending: count });

const reportMessage: z.ZodType<ReportMessage> = z.strictObject({
  t: z.literal('report'),
  seq: z.int().min(0),
  ms,
  frames: count,
  frameMostMs: ms,
  stepsLost: count,
  hiddenMs: ms,
  hides: count,
  inputs: count,
  moving: count,
  menu: count,
  rules: tally,
  network: tally,
  match: tally,
  networkAt: moment.nullable(),
  snaps: count,
  aheadMs: ms.nullable(),
  aheadMostMs: ms.nullable(),
  rttMs: ms.nullable(),
  rttMostMs: ms.nullable(),
  stateGapMostMs: ms,
  marks: count,
  markMs: ms.nullable(),
});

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
const rosterSeat = z
  .object({
    name: z.string().nullable(),
    connected: z.boolean(),
    loadout: z.object({
      character: z.string(),
      weapons: z.array(z.string()),
      drones: z.array(z.string()),
    }),
  })
  .nullable();
/**
 * A seat of a state. Her movement is read whole, since her page steps on from it; of the rest only
 * that it is there: sixty times a second, and the two sides run the same rules (`sameVersions`).
 */
const sentSeat = z.looseObject({
  connected: z.boolean(),
  ack: z.int().min(0).nullable(),
  player: playerState,
  heading: z.number(),
  vitals: z.looseObject({ health: z.number() }),
  armed: weaponKey,
  weapons: z.looseObject({}),
  drones: z.array(z.looseObject({})),
});
const seatIndex = z.int().min(0);
/** The events a player's combat makes, by kind: read whole, where the rest are taken as they are. */
const combatEvents: Partial<Record<string, z.ZodType>> = {
  playerHit: z.looseObject({
    seat: seatIndex,
    by: seatIndex,
    weapon: z.string(),
    damage: z.number(),
    at: vec3,
  }),
  playerDown: z.looseObject({ seat: seatIndex, by: seatIndex, weapon: z.string() }),
};
const matchEvent = z
  .looseObject({ kind: z.string() })
  .refine((event) => combatEvents[event.kind]?.safeParse(event).success ?? true);
const inFlight = z.looseObject({});
const going = z.looseObject({ going: z.array(z.looseObject({})) });
const tick = z.int().min(0);
const rate = z.number().positive().max(1000);

// The server's messages are read as objects, not strict ones: a later server may add to them
// (a team for each seat, scores, the flags) without changing what is there.
const serverMessage = z.discriminatedUnion('t', [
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
    loadoutRefused: z.boolean(),
    resume,
  }),
  z.object({
    t: z.literal('state'),
    tick,
    seats: z.array(sentSeat.nullable()),
    rockets: z.array(inFlight),
    grenades: z.array(inFlight),
    planted: z.array(inFlight),
    explosions: going,
    backblasts: going,
    events: z.array(matchEvent),
  }),
  z.object({ t: z.literal('roster'), seats: z.array(rosterSeat).min(1) }),
  z.object({ t: z.literal('pong'), at: z.number() }),
  z.object({
    t: z.literal('error'),
    code: z.enum(Object.keys(CLOSE_CODES) as [CloseReason, ...CloseReason[]]),
  }),
  // What a state's loose objects hold is the server's own `MatchState`, whose types say it.
]) as unknown as z.ZodType<ServerMessage>;

const BAD_MESSAGE: ReadRefusal = { ok: false, reason: 'bad_message' };
const VERSION_MISMATCH: ReadRefusal = { ok: false, reason: 'version_mismatch' };

/** How many of a refused report's fields are named, and the shape a name must have to be. */
const NAMED_FIELDS = 8;
const FIELD_NAME = /^[A-Za-z]{1,32}$/;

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

/** `value`, parsed from a frame's JSON, read as one of `schema`'s messages. */
function readValue<M>(value: unknown, { first, schema }: ReadParams<M>): Read<M> {
  if (otherVersion(value, first)) {
    return VERSION_MISMATCH;
  }
  const parsed = schema.safeParse(value);

  return parsed.success ? { ok: true, message: parsed.data } : BAD_MESSAGE;
}

function read<M>(text: string, params: ReadParams<M>): Read<M> {
  return readValue(parseJson(text), params);
}

/** Whether `value` is an object that says it is a `t` message. */
function isKind(value: unknown, t: string): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>).t === t
  );
}

/**
 * The fields a refused report broke: its own keys, and those of the protocol's that are wrong (a
 * key of its own inside one of them breaks that one).
 */
function brokenFields(issues: readonly z.core.$ZodIssue[]): string[] {
  const names = issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys' && issue.path.length === 0
      ? issue.keys
      : [String(issue.path[0] ?? 'report')],
  );

  return [...new Set(names.map((name) => (FIELD_NAME.test(name) ? name : '?')))].slice(
    0,
    NAMED_FIELDS,
  );
}

/**
 * A client's message, as the server reads it: one of the five, exactly as the protocol has it,
 * or `bad_message`. A `hello` of another protocol version is `version_mismatch`, whatever else
 * it holds. Every number must be finite and in its range: JSON's `1e999` is `Infinity`, and is
 * refused. A `report` that is not exactly as the protocol has it is `bad_report`, with the fields
 * that broke it, and closes nothing. Comparing `rules` and `content` with the server's is
 * `sameVersions`.
 */
export function readClientMessage(text: string): ClientRead {
  if (text.length > MAX_CLIENT_FRAME) {
    return BAD_MESSAGE;
  }
  const value = parseJson(text);
  if (isKind(value, 'report')) {
    const parsed = reportMessage.safeParse(value);

    return parsed.success
      ? { ok: true, message: parsed.data }
      : { ok: false, reason: 'bad_report', fields: brokenFields(parsed.error.issues) };
  }

  return readValue(value, { first: 'hello', schema: clientMessage });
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
