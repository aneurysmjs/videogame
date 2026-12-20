import { MAX_FRAME_TIME, STEP } from '@/modules/game/lib/clock';
import type { Vec3 } from '@/modules/game/lib/level';
import {
  type CorrectionMoment,
  type CorrectionTally,
  REPORT_BOUNDS,
  type ReportMessage,
} from '@/modules/game/lib/online/protocol';
import type { Correction, CorrectionKind } from '@/modules/game/lib/onlineClient/prediction';

/**
 * What a page saw of its match, gathered between two reports to the game server: the frames it
 * drew, the time it was hidden, the inputs it sent, what the server's states set right of her (and
 * where the largest of the network's came), how far ahead she was, the round trip, the waits
 * between states, and the glitches the player marked (key G). Pure: the connection
 * (`infra/playConnection.ts`) and the game (`engine/createOnlineGame.ts`) feed it what happens,
 * with when it happened on the page's own clock, and `reportOf` makes the `report` it sends.
 *
 * Every figure is the page's own, for the server's log: no rule reads it (the plan's decisions 51
 * to 54, 61 and 62, in the API repo's `docs/engineering/two-player-online-multiplayer.md`).
 */

/** How often the page reports, in ms. */
export const REPORT_EVERY = 5_000;

/**
 * The least time between two reports, in ms: one at a change of visibility so soon after another
 * goes when that second is up. The server takes about one a second (`server/rates.ts`).
 */
export const REPORT_FLOOR = 1_000;

/** The corrections of one kind so far: how many, and the largest, in metres. */
interface Tally {
  count: number;
  largest: number;
}

const NO_TALLY: Tally = { count: 0, largest: 0 };

/** Where and when a correction came, on the page's clock. */
interface Moment {
  /** When, on the page's clock (ms). */
  at: number;
  position: Vec3;
  pending: number;
}

/** What a page saw since its last report. */
export interface ReportWindow {
  /** When it began, on the page's clock (ms). */
  since: number;
  frames: number;
  /** The last frame's time, or `null`: none yet, or the page was hidden since. */
  lastFrame: number | null;
  frameMost: number;
  stepsLost: number;
  /** Ms hidden so far, not counting a stretch still going on… */
  hidden: number;
  /** …which began then, or `null` while shown. */
  hiddenSince: number | null;
  hides: number;
  /** The last input's `seq` on this socket. */
  seq: number;
  inputs: number;
  moving: number;
  menu: number;
  rules: Tally;
  network: Tally;
  /** Where and when the largest of `network` came, or `null` for none. */
  networkAt: Moment | null;
  snaps: number;
  /** How far ahead she was last seen, and at most, in ms; `null` before the game. */
  ahead: number | null;
  aheadMost: number | null;
  /** The last round trip, from any window, and the largest in this one, in ms. */
  rtt: number | null;
  rttMost: number | null;
  /** When the last state came, on this socket, or `null`. */
  lastState: number | null;
  stateGapMost: number;
  /** Glitches the player marked, and when the first was, on the page's clock (ms), or `null`. */
  marks: number;
  markAt: number | null;
}

export interface StartReportParams {
  /** Now, on the page's clock. */
  at: number;
  /** Whether the page is hidden now. */
  hidden: boolean;
}

/** A window that begins at `at`, with nothing in it. */
export function startReport({ at, hidden }: StartReportParams): ReportWindow {
  return {
    since: at,
    frames: 0,
    lastFrame: null,
    frameMost: 0,
    stepsLost: 0,
    hidden: 0,
    hiddenSince: hidden ? at : null,
    hides: 0,
    seq: 0,
    inputs: 0,
    moving: 0,
    menu: 0,
    rules: NO_TALLY,
    network: NO_TALLY,
    networkAt: null,
    snaps: 0,
    ahead: null,
    aheadMost: null,
    rtt: null,
    rttMost: null,
    lastState: null,
    stateGapMost: 0,
    marks: 0,
    markAt: null,
  };
}

/** The most of two figures, either of which may be missing. */
function most(a: number | null, b: number): number {
  return a === null ? b : Math.max(a, b);
}

/** A frame drawn, and how far ahead her prediction was in it. */
export interface FrameNote {
  /** The frame's time on the page's clock (the animation frame's timestamp), in ms. */
  at: number;
  /** How far ahead of the server's answer she is, in ms, or `null` before her first state. */
  ahead: number | null;
}

/** Ms of pause past which the page's clock skips steps rather than run them all (`tick`). */
const SKIP_AFTER = MAX_FRAME_TIME * 1000;

/**
 * A frame drawn at `at`. A pause between two frames past the clock's most (0.25 s) loses the steps
 * past it: the clock skips ahead, and those inputs are never made.
 *
 * A frame while the page is hidden is not counted: some browsers still run a hidden page's
 * animation frames, a second apart and then twice as far each time, and the pauses between them
 * are the browser's, not a frozen page's. The first frame after the page is shown starts the
 * count again.
 */
export function frameDrawn(window: ReportWindow, { at, ahead }: FrameNote): ReportWindow {
  if (window.hiddenSince !== null) {
    return window;
  }
  const pause = window.lastFrame === null ? 0 : Math.max(0, at - window.lastFrame);
  const lost = pause > SKIP_AFTER ? Math.floor((pause - SKIP_AFTER) / (STEP * 1000)) : 0;

  return {
    ...window,
    frames: window.frames + 1,
    lastFrame: at,
    frameMost: Math.max(window.frameMost, pause),
    stepsLost: window.stepsLost + lost,
    ahead,
    aheadMost: ahead === null ? window.aheadMost : most(window.aheadMost, ahead),
  };
}

/** An input sent: its `seq`, whether it asked to move, and whether a menu was open. */
export interface InputNote {
  seq: number;
  moving: boolean;
  menu: boolean;
}

export function inputSent(window: ReportWindow, { seq, moving, menu }: InputNote): ReportWindow {
  return {
    ...window,
    seq,
    inputs: window.inputs + 1,
    moving: window.moving + Number(moving),
    menu: window.menu + Number(menu),
  };
}

/** The page shown or hidden, at `at`. */
export interface VisibilityNote {
  at: number;
  hidden: boolean;
}

/**
 * The page hidden or shown. A hidden page draws nothing, so the pause around it is not a frame's:
 * the next frame after it starts the count again.
 */
export function visibilityChanged(
  window: ReportWindow,
  { at, hidden }: VisibilityNote,
): ReportWindow {
  if (hidden === (window.hiddenSince !== null)) {
    return window;
  }
  if (hidden) {
    return { ...window, hiddenSince: at, hides: window.hides + 1, lastFrame: null };
  }

  return {
    ...window,
    hidden: window.hidden + Math.max(0, at - (window.hiddenSince ?? at)),
    hiddenSince: null,
    lastFrame: null,
  };
}

/** A correction a state made of her, at `at` on the page's clock. */
export interface CorrectionNote {
  correction: Correction;
  at: number;
}

/**
 * A correction a state made of her: counted by its kind, and its length kept if the largest; for
 * the network's largest, where and when it came too.
 */
export function corrected(window: ReportWindow, { correction, at }: CorrectionNote): ReportWindow {
  const { kind, size, snapped, position, pending } = correction;
  const was = window[kind];
  const tally: Record<CorrectionKind, Tally> = { rules: window.rules, network: window.network };
  tally[kind] = { count: was.count + 1, largest: Math.max(was.largest, size) };
  const largest = kind === 'network' && (window.networkAt === null || size > was.largest);

  return {
    ...window,
    ...tally,
    networkAt: largest ? { at, position, pending } : window.networkAt,
    snaps: window.snaps + Number(snapped),
  };
}

/** The player marked a glitch (key G), at `at` on the page's clock. */
export function marked(window: ReportWindow, at: number): ReportWindow {
  return { ...window, marks: window.marks + 1, markAt: window.markAt ?? at };
}

/** A `pong`: the round trip it measured, in ms. */
export function pongHeard(window: ReportWindow, rtt: number): ReportWindow {
  return { ...window, rtt, rttMost: most(window.rttMost, rtt) };
}

/** A state read at `at`. */
export function stateRead(window: ReportWindow, at: number): ReportWindow {
  const gap = window.lastState === null ? 0 : Math.max(0, at - window.lastState);

  return { ...window, lastState: at, stateGapMost: Math.max(window.stateGapMost, gap) };
}

/**
 * A new socket: its inputs count from 1 again, and the wait for its first state is the
 * reconnection's, not a gap between states.
 */
export function socketOpened(window: ReportWindow): ReportWindow {
  return { ...window, seq: 0, lastState: null };
}

/** A whole number within `0` and `bound`, and 0 for what is not a number. */
function bounded(value: number, bound: number): number {
  return Number.isFinite(value) ? Math.min(bound, Math.max(0, Math.round(value))) : 0;
}

/** A time within its bound, or `null` for none (or for what is not a number). */
function boundedMs(value: number | null): number | null {
  return value === null || !Number.isFinite(value) ? null : bounded(value, REPORT_BOUNDS.ms);
}

/** A place as the report sends it: in metres, to a tenth, within its bound. */
function sentMetres(value: number): number {
  const { metres } = REPORT_BOUNDS;
  // A hair below zero rounds to -0: sent as 0.
  const tenths = Math.round(value * 10) / 10 || 0;

  return Number.isFinite(value) ? Math.min(metres, Math.max(-metres, tenths)) : 0;
}

/** Where and when a correction came, as the report sends it: its time since the report began. */
function sentMoment({ at, position, pending }: Moment, since: number): CorrectionMoment {
  return {
    ms: bounded(at - since, REPORT_BOUNDS.ms),
    x: sentMetres(position.x),
    y: sentMetres(position.y),
    z: sentMetres(position.z),
    pending: bounded(pending, REPORT_BOUNDS.count),
  };
}

/** A tally as the report sends it: the count, and the largest in cm to a hundredth. */
function sentTally({ count, largest }: Tally): CorrectionTally {
  const cm = Number.isFinite(largest) ? Math.round(largest * 10_000) / 100 : 0;

  return [bounded(count, REPORT_BOUNDS.count), Math.min(REPORT_BOUNDS.cm, Math.max(0, cm))];
}

/** The report a window makes, and the window that follows it. */
export interface ReportMade {
  message: ReportMessage;
  window: ReportWindow;
}

/**
 * The report of what `window` saw up to `at`, every figure within `REPORT_BOUNDS` (the server
 * refuses one that is not), and the next window, beginning at `at`: it keeps what goes on across
 * the two (a page still hidden, the last frame and state, the input count, the last round trip).
 */
export function reportOf(window: ReportWindow, at: number): ReportMade {
  const hiddenNow = window.hiddenSince === null ? 0 : Math.max(0, at - window.hiddenSince);
  const message: ReportMessage = {
    t: 'report',
    seq: bounded(window.seq, Number.MAX_SAFE_INTEGER),
    ms: bounded(at - window.since, REPORT_BOUNDS.ms),
    frames: bounded(window.frames, REPORT_BOUNDS.count),
    frameMostMs: bounded(window.frameMost, REPORT_BOUNDS.ms),
    stepsLost: bounded(window.stepsLost, REPORT_BOUNDS.count),
    hiddenMs: bounded(window.hidden + hiddenNow, REPORT_BOUNDS.ms),
    hides: bounded(window.hides, REPORT_BOUNDS.count),
    inputs: bounded(window.inputs, REPORT_BOUNDS.count),
    moving: bounded(window.moving, REPORT_BOUNDS.count),
    menu: bounded(window.menu, REPORT_BOUNDS.count),
    rules: sentTally(window.rules),
    network: sentTally(window.network),
    networkAt: window.networkAt === null ? null : sentMoment(window.networkAt, window.since),
    snaps: bounded(window.snaps, REPORT_BOUNDS.count),
    aheadMs: boundedMs(window.ahead),
    aheadMostMs: boundedMs(window.aheadMost),
    rttMs: boundedMs(window.rtt),
    rttMostMs: boundedMs(window.rttMost),
    stateGapMostMs: bounded(window.stateGapMost, REPORT_BOUNDS.ms),
    marks: bounded(window.marks, REPORT_BOUNDS.count),
    markMs: window.markAt === null ? null : bounded(window.markAt - window.since, REPORT_BOUNDS.ms),
  };
  const next: ReportWindow = {
    ...startReport({ at, hidden: window.hiddenSince !== null }),
    lastFrame: window.lastFrame,
    seq: window.seq,
    ahead: window.ahead,
    rtt: window.rtt,
    lastState: window.lastState,
  };

  return { message, window: next };
}
