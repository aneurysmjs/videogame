/**
 * The game server's counting rules, pure: how fast a client sends and how often it reports, how
 * often an address says `hello`, which ticks ran late, and how many ticks the loop owes. The
 * server holds their state and calls them with the time; the tests call them with made-up times.
 */

/**
 * How many of something a connection may send, as a token bucket: one more every `every` ms, for as
 * long as it likes, and up to `burst` saved for when a stall lets them go together.
 */
export interface BucketRule {
  /** Ms for one more to be allowed… */
  every: number;
  /** …up to this many at once. */
  burst: number;
}

/**
 * The client's messages and the plan's `flooding`: 120 a second, twice the input rate, for as long
 * as it likes, and 600 saved, 10 s of inputs. The bucket starts full, and a page sending its 60
 * inputs a second (and a pong a second, and a report every 5) keeps it so; a stall of about 10 s,
 * whose backlog then comes at once, spends what it saved and is no flood. A real one empties it
 * within seconds, at 240 a second in 5 (the plan's decision 59). Each message takes one, whatever
 * it is. A page sends at most 15 inputs at once, after a frame of 0.25 s (`MAX_FRAME_TIME`).
 */
export const FLOOD: BucketRule = { every: 1000 / 120, burst: 600 };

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

/**
 * A page reports every 5 s and at each change of visibility, never twice in a second
 * (`lib/onlineClient/report.ts`); the server takes one a second, and three in hand for those a
 * stall bunched. The rest are dropped and counted, and close nothing (the plan's decision 54).
 */
export const REPORTS: BucketRule = { every: 1000, burst: 3 };

/** What a connection may still send of one bucket's, as of `at`. */
export interface Allowance {
  left: number;
  at: number;
}

/** What one more's coming does: whether it is taken, and what the connection may send after. */
export interface Take {
  taken: boolean;
  allowance: Allowance;
}

/** One more, at `now`, from a connection allowed `allowance` (`null`: none yet, a full bucket). */
export function take(allowance: Allowance | null, now: number, rule: BucketRule): Take {
  const grown =
    allowance === null
      ? rule.burst
      : Math.min(rule.burst, allowance.left + (now - allowance.at) / rule.every);

  return grown >= 1
    ? { taken: true, allowance: { left: grown - 1, at: now } }
    : { taken: false, allowance: { left: grown, at: now } };
}
