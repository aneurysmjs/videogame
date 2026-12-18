/**
 * The game server's counting rules, pure: how fast a client sends, how often an address says
 * `hello`, which ticks ran late, and how many ticks the loop owes. The server holds their state and
 * calls them with the time; the tests call them with made-up times.
 */

/** A client's messages, counted in windows of a fixed length. */
export interface RateWindow {
  /** When the window began, in milliseconds. */
  start: number;
  /** Messages in it so far. */
  count: number;
  /** Windows in a row, ending just before this one, that went past the rate. */
  over: number;
}

/** No message yet. */
export const NO_MESSAGES: RateWindow = { start: Number.NEGATIVE_INFINITY, count: 0, over: 0 };

export interface RateRule {
  /** A window's length, in milliseconds. */
  window: number;
  /** The most messages a window may hold before it counts as past the rate. */
  rate: number;
  /** Windows in a row past the rate, this one included, that make a flood. */
  held: number;
}

/**
 * The client's messages and the plan's `flooding`: more than twice the input rate (120 a second)
 * for 2 s. A message sent before or after a quiet window starts the count again, so a burst after
 * a stall is not a flood.
 */
export const FLOOD: RateRule = { window: 1000, rate: 120, held: 2 };

/** `windowed` with one more message, sent at `now`. */
export function countMessage(windowed: RateWindow, now: number, rule: RateRule): RateWindow {
  if (now < windowed.start + rule.window) {
    return { ...windowed, count: windowed.count + 1 };
  }
  // The window before this one counts only if it ended where this one begins.
  const adjacent = now < windowed.start + 2 * rule.window;
  const over = adjacent && windowed.count > rule.rate ? windowed.over + 1 : 0;

  return { start: now, count: 1, over };
}

/** Whether the client is flooding: past the rate in this window and the `held - 1` before it. */
export function isFlooding(windowed: RateWindow, rule: RateRule): boolean {
  return windowed.count > rule.rate && windowed.over >= rule.held - 1;
}

export interface JoinRule {
  /** How far back joins count, in milliseconds. */
  window: number;
  /** The most `hello`s an address may send in that time. */
  most: number;
}

/**
 * The `hello`s one address may send: 30 a minute, returns and reconnects among them (decided
 * 2026-12-15). With a room's code worth about 33 million guesses, it keeps a guesser to a few.
 */
export const JOINS: JoinRule = { window: 60_000, most: 30 };

export interface Join {
  /** The `hello`s still in the window, this one included when it was let through. */
  times: number[];
  allowed: boolean;
}

/** One more `hello` from an address whose recent ones were at `times`. */
export function join(times: readonly number[], now: number, rule: JoinRule): Join {
  const recent = times.filter((time) => time > now - rule.window);
  if (recent.length >= rule.most) {
    return { times: recent, allowed: false };
  }

  return { times: [...recent, now], allowed: true };
}

/** Whether a tick that ran `lateness` ms after its time was late: more than one tick behind. */
export function isLate(lateness: number, step: number): boolean {
  return lateness > step;
}

/**
 * The last ticks, late or not, for deciding whether the server sheds load: it takes no new rooms
 * while more than `most` of the last `ticks` ran late (decided 2026-12-15: more than 3 of the last
 * 300, 1% of 5 s).
 */
export interface LateRule {
  ticks: number;
  most: number;
}

export const SHED: LateRule = { ticks: 300, most: 3 };

/** The last ticks' lateness, oldest dropped first: a ring, filled as ticks run. */
export interface LateTicks {
  late: boolean[];
  /** Where the next tick goes. */
  next: number;
  /** How many of `late` are true. */
  count: number;
}

export function createLateTicks(size: number): LateTicks {
  return { late: Array.from({ length: size }, () => false), next: 0, count: 0 };
}

/** Record one tick in `ticks`, changing it in place: the loop runs 60 times a second. */
export function recordTick(ticks: LateTicks, late: boolean): void {
  const at = ticks.next;
  ticks.count += Number(late) - Number(ticks.late[at]);
  ticks.late[at] = late;
  ticks.next = (at + 1) % ticks.late.length;
}

/** Whether the server sheds load: too many of the last ticks ran late. */
export function isShedding(ticks: LateTicks, rule: LateRule): boolean {
  return ticks.count > rule.most;
}

export interface TicksDueParams {
  /** When tick 0 was due, in milliseconds. */
  start: number;
  /** Ticks run since. */
  done: number;
  now: number;
  /** A tick's length, in milliseconds. */
  step: number;
}

/** How many ticks are due at `now`: zero or more. */
export function ticksDue({ start, done, now, step }: TicksDueParams): number {
  return Math.max(0, Math.floor((now - start) / step) - done);
}

/** How often the event loop's delay is sampled, ms (`monitorEventLoopDelay`'s resolution). */
export const LOOP_RESOLUTION = 10;

/**
 * A reading of Node's loop-delay histogram as the delay alone, ms. Node records the whole time
 * between its samples, so an idle loop reads the resolution itself: 10 ms, not 0.
 */
export const loopDelayMs = (nanoseconds: number): number =>
  Math.max(0, nanoseconds / 1e6 - LOOP_RESOLUTION);

/** How many reports a connection may send: about one a second, with a few in hand. */
export interface ReportRule {
  /** Ms for one more report to be allowed… */
  every: number;
  /** …up to this many at once: reports a stalled link let go together. */
  burst: number;
}

/**
 * A page reports every 5 s and at each change of visibility, never twice in a second
 * (`lib/onlineClient/report.ts`); the server takes one a second, and three in hand for those a
 * stall bunched. The rest are dropped and counted, and close nothing (the plan's decision 54).
 */
export const REPORTS: ReportRule = { every: 1000, burst: 3 };

/** The reports a connection may still send, as of `at`. */
export interface ReportAllowance {
  left: number;
  at: number;
}

/** What a report's coming does: whether it is taken, and what the connection may send after. */
export interface ReportTake {
  taken: boolean;
  allowance: ReportAllowance;
}

/** One more report, at `now`, from a connection allowed `allowance` (`null`: none sent yet). */
export function takeReport(
  allowance: ReportAllowance | null,
  now: number,
  rule: ReportRule,
): ReportTake {
  const grown =
    allowance === null
      ? rule.burst
      : Math.min(rule.burst, allowance.left + (now - allowance.at) / rule.every);

  return grown >= 1
    ? { taken: true, allowance: { left: grown - 1, at: now } }
    : { taken: false, allowance: { left: grown, at: now } };
}
