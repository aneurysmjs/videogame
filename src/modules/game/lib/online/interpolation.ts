import type { Vec3 } from '@/modules/game/lib/level';
import type { SentSeat, StateMessage } from '@/modules/game/lib/online/protocol';
import { nearerFirst, SLIDE, slide, lerpVec } from '@/modules/game/lib/online/slide';
import { wrapAngle } from '@/modules/game/lib/orbit';
import type { PlayerState } from '@/modules/game/lib/physics';

/**
 * How the site draws an online match: a little in the past, sliding between the two states either
 * side of that moment, so movement is smooth when states arrive unevenly. Everything is drawn this
 * way but the player's own character, whose moves are predicted (`lib/onlineClient/prediction.ts`).
 * Pure, and the site's alone: the server never imports it (`CLIENT_ONLY`).
 *
 * - **States go into a buffer at their tick** (`bufferState`), whenever they come: a burst, or one
 *   arriving late, is placed by its tick.
 * - **Which moment is drawn comes from a clock the site keeps** (`advanceClock`): its estimate of
 *   the server's tick, on real time, aiming to sit a few ticks behind the newest state
 *   (`delayTicks`). To get there it runs a few percent fast or slow, so a late state or a burst
 *   never shows as a jerk. Only when it is behind by more than 10 ticks does it jump, forward.
 * - **When the buffer runs dry**, each player carries on along her velocity for at most 100 ms,
 *   then stops; the clock stops with her. So the clock is never far ahead, and never jumps back:
 *   a jump back would play her last steps again, each time the buffer ran dry.
 * - **A jump of a few metres** (a return to a seat, a reset) is drawn at once, never slid.
 * - **Facing turns the short way round.**
 * - **What flies is drawn on from the state that has it** (`momentAt`), as single-player draws a
 *   shot on from its last step: a step ahead of the players, who are drawn between their last two.
 */
export const INTERPOLATION = {
  /** Ticks the clock sits behind the newest state, past one state's interval: 50 ms at 60. */
  margin: 2,
  /** The most the clock runs fast or slow to catch up: a few percent. */
  skew: 0.05,
  /** How much faster or slower a tick of error makes it run, up to `skew`. */
  gain: 0.02,
  /** Behind by more than this, in ticks, the clock jumps rather than catch up. */
  jumpBeyond: 10,
  /** How far past the newest state a player carries on along her velocity: 100 ms at 60. */
  coastTicks: 6,
  /** A move between two states longer than this, in metres, is drawn at once. */
  snapDistance: SLIDE.snapDistance,
  /** The most states the buffer keeps: two seconds at 60. */
  keep: 120,
} as const;

/** What `welcome` says of time: ticks a second, and states a second. */
export interface Rates {
  tickRate: number;
  sendRate: number;
}

/**
 * How far behind the newest state the clock sits, in ticks: one state's interval and a margin.
 * 3 ticks (50 ms) at 60 states a second; 4 (67 ms) at 30.
 */
export function delayTicks({ tickRate, sendRate }: Rates): number {
  return tickRate / sendRate + INTERPOLATION.margin;
}

/** The states received, by tick, oldest first. */
export interface StateBuffer {
  states: readonly StateMessage[];
}

export const EMPTY_BUFFER: StateBuffer = { states: [] };

/**
 * `buffer` with `state` in it, at its tick: after every older one. A state whose tick is there
 * already, or older than every state kept once the buffer is full, changes nothing.
 */
export function bufferState(buffer: StateBuffer, state: StateMessage): StateBuffer {
  const { states } = buffer;
  const at = states.findIndex((each) => each.tick >= state.tick);
  if (at >= 0 && states[at].tick === state.tick) {
    return buffer;
  }
  const placed = at < 0 ? [...states, state] : [...states.slice(0, at), state, ...states.slice(at)];
  if (placed.length <= INTERPOLATION.keep) {
    return { states: placed };
  }
  const kept = placed.slice(placed.length - INTERPOLATION.keep);

  return kept.includes(state) ? { states: kept } : buffer;
}

/** The newest state's tick, or `null` with none. */
function newestTick(buffer: StateBuffer): number | null {
  const { states } = buffer;

  return states.length > 0 ? states[states.length - 1].tick : null;
}

/** `buffer` without the states older than the one just before `tick`, which drawing still needs. */
export function pruneBuffer(buffer: StateBuffer, tick: number): StateBuffer {
  const { states } = buffer;
  const after = states.findIndex((each) => each.tick > tick);
  const keepFrom = after < 0 ? states.length - 1 : after - 1;

  return keepFrom > 0 ? { states: states.slice(keepFrom) } : buffer;
}

/** The site's estimate of the server's tick to draw, fractional; `null` before any state. */
export interface ViewClock {
  tick: number | null;
}

export const START_VIEW_CLOCK: ViewClock = { tick: null };

export interface AdvanceClockParams {
  buffer: StateBuffer;
  /** Real seconds since the clock last moved: a frame's time. */
  elapsed: number;
  rates: Rates;
}

/**
 * The clock a frame later. It runs on real time, a few percent fast or slow to sit `delayTicks`
 * behind the newest state, jumps there when it is behind by more than `jumpBeyond`, and never
 * runs past where a player stops carrying on (`coastTicks` past the newest state). Ahead, it only
 * runs slow: it is ahead only when states stopped coming, and going back would replay them.
 */
export function advanceClock(
  clock: ViewClock,
  { buffer, elapsed, rates }: AdvanceClockParams,
): ViewClock {
  const newest = newestTick(buffer);
  if (newest === null) {
    return clock;
  }
  const target = newest - delayTicks(rates);
  if (clock.tick === null) {
    return { tick: target };
  }
  const ticks = elapsed * rates.tickRate;
  const error = target - (clock.tick + ticks);
  if (error > INTERPOLATION.jumpBeyond) {
    return { tick: target };
  }
  const speed =
    1 + Math.min(INTERPOLATION.skew, Math.max(-INTERPOLATION.skew, error * INTERPOLATION.gain));

  return { tick: Math.min(clock.tick + ticks * speed, newest + INTERPOLATION.coastTicks) };
}

/** What of a seat is slid between two states: the rest is as one of them has it. */
type Slid = Pick<SentSeat, 'connected' | 'player'>;

/** A seat as drawn. */
export interface DrawnSeat {
  connected: boolean;
  player: PlayerState;
  /** She moved too far between the two states to slide: nothing of hers is drawn between them. */
  jumped: boolean;
}

/**
 * Between two seats' states, `t` of the way: sliding, unless she jumped too far to slide. Where she
 * is comes from `slide`, which the server asks too, to judge a shot by where she was drawn.
 */
function between(a: Slid, b: Slid, t: number): DrawnSeat {
  const from = a.player;
  const to = b.player;
  const nearer = nearerFirst(t) ? a : b;
  const { position, jumped } = slide(from.position, to.position, t);
  if (jumped) {
    return { connected: nearer.connected, player: nearer.player, jumped: true };
  }

  return {
    connected: nearer.connected,
    jumped: false,
    player: {
      ...nearer.player,
      position,
      velocity: lerpVec(from.velocity, to.velocity, t),
      facing: wrapAngle(from.facing + wrapAngle(to.facing - from.facing) * t),
    },
  };
}

/** A seat `ticks` past its last state: along her velocity for at most `coastTicks`, then still. */
function coasting(seat: Slid, { ticks, tickRate }: CoastParams): DrawnSeat {
  const { player } = seat;
  if (ticks <= 0) {
    return { connected: seat.connected, player, jumped: false };
  }
  const seconds = Math.min(ticks, INTERPOLATION.coastTicks) / tickRate;
  const stopped = ticks >= INTERPOLATION.coastTicks;
  const position = {
    x: player.position.x + player.velocity.x * seconds,
    y: Math.max(0, player.position.y + player.velocity.y * seconds),
    z: player.position.z + player.velocity.z * seconds,
  };

  return {
    connected: seat.connected,
    jumped: false,
    player: {
      ...player,
      position,
      velocity: stopped ? { x: 0, y: 0, z: 0 } : player.velocity,
    },
  };
}

interface CoastParams {
  /** Ticks past the state. */
  ticks: number;
  tickRate: number;
}

export interface SampleParams {
  /** The clock's tick (`ViewClock`). */
  tick: number;
  tickRate: number;
}

/**
 * Every seat as drawn at `tick`, `null` where a seat is free: between the two states either side
 * of it, or carrying on past the newest. Before the oldest state, as the oldest has them. An
 * empty buffer has no seats.
 */
export function sampleSeats(
  buffer: StateBuffer,
  { tick, tickRate }: SampleParams,
): (DrawnSeat | null)[] {
  const { states } = buffer;
  if (states.length === 0) {
    return [];
  }
  const after = states.findIndex((each) => each.tick > tick);
  if (after === 0) {
    return states[0].seats.map(
      (seat) => seat && { connected: seat.connected, player: seat.player, jumped: false },
    );
  }
  if (after < 0) {
    const newest = states[states.length - 1];
    return newest.seats.map(
      (seat) => seat && coasting(seat, { ticks: tick - newest.tick, tickRate }),
    );
  }
  const a = states[after - 1];
  const b = states[after];
  const t = (tick - a.tick) / (b.tick - a.tick);
  const count = Math.max(a.seats.length, b.seats.length);

  return Array.from({ length: count }, (_, index) => {
    const from = a.seats[index] ?? null;
    const to = b.seats[index] ?? null;
    if (from && to) {
      return between(from, to, t);
    }
    // A seat taken or freed between the two: as the nearer state has it.
    const nearer = nearerFirst(t) ? from : to;
    return nearer && { connected: nearer.connected, player: nearer.player, jumped: true };
  });
}

/**
 * The moment to say she saw (`PlayerInput.seen`) in a frame drawn from `buffer` at `tick`, as it is
 * sent: to two decimals, a hundredth of a tick. Before its oldest state a buffer is drawn as that
 * state is, so that is the moment seen; past its newest, the clock's own.
 */
export function seenMoment({ states }: StateBuffer, tick: number): number | null {
  return states.length === 0 ? null : Math.round(Math.max(tick, states[0].tick) * 100) / 100;
}

/** The states a moment is drawn from. */
export interface Moment {
  /** The states either side of it, and how far it is from the first to the second, 0 to 1. */
  from: StateMessage;
  to: StateMessage;
  share: number;
  /**
   * The state what flies is drawn on from, and what is not slid is drawn as (the weapon in her
   * hands, her health): the newest up to a tick past the moment, which is the second of the two
   * while there is a state a tick.
   */
  latest: StateMessage;
  /** Ticks what flies is drawn on past `latest`. */
  ahead: number;
}

/** How far into the states a moment reaches: what `latest` may be, and whose events are due. */
function reachOf(tick: number): number {
  return tick + 1;
}

/** The states `tick` is drawn from, or `null` with an empty buffer. */
export function momentAt({ states }: StateBuffer, tick: number): Moment | null {
  if (states.length === 0) {
    return null;
  }
  const after = states.findIndex((each) => each.tick > tick);
  const to = states[after < 0 ? states.length - 1 : after];
  const from = after > 0 ? states[after - 1] : to;
  const reach = reachOf(tick);
  const past = states.findIndex((each) => each.tick > reach);
  const latest = states[past < 0 ? states.length - 1 : Math.max(0, past - 1)];

  return {
    from,
    to,
    share: from === to ? 1 : (tick - from.tick) / (to.tick - from.tick),
    latest,
    ahead: Math.max(0, Math.min(reach - latest.tick, INTERPOLATION.coastTicks + 1)),
  };
}

export interface DueParams {
  /** The tick of the last state whose events were played. */
  after: number;
  /** The clock's tick. */
  tick: number;
}

/** The states whose events are due at `tick`, and have not been played: oldest first. */
export function dueStates({ states }: StateBuffer, { after, tick }: DueParams): StateMessage[] {
  const reach = reachOf(tick);

  return states.filter((each) => each.tick > after && each.tick <= reach);
}

/**
 * `buffer` with each of `gone` free in every state, and nothing of theirs in the world: whoever was
 * there is drawn no more, nor is what they fired with weapons the seat has no longer.
 */
export function withoutSeats(buffer: StateBuffer, gone: readonly number[]): StateBuffer {
  if (gone.length === 0) {
    return buffer;
  }
  /** What each seat has in flight, with nothing in those of `gone`. */
  const kept = <T extends { flying: readonly unknown[] }>(bySeat: readonly T[]): T[] =>
    bySeat.map((each, seat) => (gone.includes(seat) ? { ...each, flying: [] } : each));

  return {
    states: buffer.states.map((state) => ({
      ...state,
      seats: state.seats.map((each, seat) => (gone.includes(seat) ? null : each)),
      rockets: kept(state.rockets),
      grenades: kept(state.grenades),
      planted: kept(state.planted),
    })),
  };
}
