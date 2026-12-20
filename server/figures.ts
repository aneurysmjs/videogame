import type { CorrectionTally, ReportMessage } from '@/modules/game/lib/online/protocol';
import type { Arrival } from './arrivals';

/**
 * What the server keeps of one seat for its log, pure: the page's reports added up, and the
 * server's own figures for the same seat (how its inputs came, its round trip). A seat keeps one
 * of these for the report in progress, one for the minute's line and one for its whole stay, each
 * added to the same way, and each written out by its own function below.
 *
 * The plan's decisions 52 to 56 (the API repo's `docs/engineering/two-player-online-multiplayer.md`).
 */

/**
 * Round trips measured: how many fell on each whole ms (past a second, on each 10 ms), enough for a
 * median over hours with as many entries as a round trip takes values.
 */
export interface Rtts {
  count: number;
  least: number | null;
  most: number | null;
  buckets: Readonly<Record<number, number>>;
}

export const NO_RTTS: Rtts = { count: 0, least: null, most: null, buckets: {} };

/** The bucket a round trip falls in: its ms, or past a second its 10 ms. */
function bucketOf(ms: number): number {
  return ms < 1000 ? Math.round(ms) : Math.round(ms / 10) * 10;
}

export function rttMeasured(rtts: Rtts, ms: number): Rtts {
  const bucket = bucketOf(ms);

  return {
    count: rtts.count + 1,
    least: rtts.least === null ? ms : Math.min(rtts.least, ms),
    most: rtts.most === null ? ms : Math.max(rtts.most, ms),
    buckets: { ...rtts.buckets, [bucket]: (rtts.buckets[bucket] ?? 0) + 1 },
  };
}

/** The middle round trip, to its bucket, or `null` for none. */
export function medianOf({ count, buckets }: Rtts): number | null {
  if (count === 0) {
    return null;
  }
  const half = Math.ceil(count / 2);
  let seen = 0;
  for (const bucket of Object.keys(buckets)
    .map(Number)
    .sort((a, b) => a - b)) {
    seen += buckets[bucket];
    if (seen >= half) {
      return bucket;
    }
  }

  return null;
}

export interface Fold {
  /** Reports taken, dropped for coming too often, and refused for their shape. */
  reports: number;
  reportsDropped: number;
  reportsRefused: number;
  /** What the reports taken said, added up or the most of. */
  pageInputs: number;
  pageMoving: number;
  menu: number;
  frameMost: number;
  stepsLost: number;
  hidden: number;
  hides: number;
  rules: CorrectionTally;
  network: CorrectionTally;
  snaps: number;
  /** Times the player marked a glitch (key G). */
  marks: number;
  aheadMost: number | null;
  pageRttMost: number | null;
  stateGapMost: number;
  /** The server's own: inputs read, of them those asking to move, and how they came. */
  received: number;
  moving: number;
  heldMost: number;
  sendGapMost: number;
  arrivalGapMost: number;
  /** The round trips the server measured with its pings. */
  rtts: Rtts;
}

export const EMPTY_FOLD: Fold = {
  reports: 0,
  reportsDropped: 0,
  reportsRefused: 0,
  pageInputs: 0,
  pageMoving: 0,
  menu: 0,
  frameMost: 0,
  stepsLost: 0,
  hidden: 0,
  hides: 0,
  rules: [0, 0],
  network: [0, 0],
  snaps: 0,
  marks: 0,
  aheadMost: null,
  pageRttMost: null,
  stateGapMost: 0,
  received: 0,
  moving: 0,
  heldMost: 0,
  sendGapMost: 0,
  arrivalGapMost: 0,
  rtts: NO_RTTS,
};

function addTally(
  [count, largest]: CorrectionTally,
  [more, larger]: CorrectionTally,
): CorrectionTally {
  return [count + more, Math.max(largest, larger)];
}

/** The most of two figures, either of which may be missing. */
function mostOf(a: number | null, b: number | null): number | null {
  return a === null ? b : b === null ? a : Math.max(a, b);
}

/** A report taken. */
export function reportTaken(fold: Fold, report: ReportMessage): Fold {
  return {
    ...fold,
    reports: fold.reports + 1,
    pageInputs: fold.pageInputs + report.inputs,
    pageMoving: fold.pageMoving + report.moving,
    menu: fold.menu + report.menu,
    frameMost: Math.max(fold.frameMost, report.frameMostMs),
    stepsLost: fold.stepsLost + report.stepsLost,
    hidden: fold.hidden + report.hiddenMs,
    hides: fold.hides + report.hides,
    rules: addTally(fold.rules, report.rules),
    network: addTally(fold.network, report.network),
    snaps: fold.snaps + report.snaps,
    marks: fold.marks + report.marks,
    aheadMost: mostOf(fold.aheadMost, report.aheadMostMs),
    pageRttMost: mostOf(fold.pageRttMost, report.rttMostMs),
    stateGapMost: Math.max(fold.stateGapMost, report.stateGapMostMs),
  };
}

/** A report not taken: it came too soon after others, or its shape was wrong. */
export type ReportSkip = 'dropped' | 'refused';

export function reportSkipped(fold: Fold, why: ReportSkip): Fold {
  return why === 'dropped'
    ? { ...fold, reportsDropped: fold.reportsDropped + 1 }
    : { ...fold, reportsRefused: fold.reportsRefused + 1 };
}

/** An input read: how it came (`inputArrived`), and whether it asked to move. */
export interface InputRead {
  arrival: Arrival;
  moving: boolean;
}

export function inputRead(fold: Fold, { arrival, moving }: InputRead): Fold {
  return {
    ...fold,
    received: fold.received + 1,
    moving: fold.moving + Number(moving),
    heldMost: Math.max(fold.heldMost, arrival.held),
    sendGapMost: Math.max(fold.sendGapMost, arrival.sendGap ?? 0),
    arrivalGapMost: Math.max(fold.arrivalGapMost, arrival.arrivalGap ?? 0),
  };
}

/** A round trip the server measured, in ms. */
export function rttTaken(fold: Fold, ms: number): Fold {
  return { ...fold, rtts: rttMeasured(fold.rtts, ms) };
}

/** A time for a line: whole ms, or `null` for none. */
function wholeMs(ms: number | null): number | null {
  return ms === null ? null : Math.round(ms);
}

/** The server's round trip in a line: the least, the median and the most, in ms. */
export interface RttFields {
  rttLeastMs: number | null;
  rttMedianMs: number | null;
  rttMostMs: number | null;
}

function rttFields(rtts: Rtts): RttFields {
  return {
    rttLeastMs: wholeMs(rtts.least),
    rttMedianMs: medianOf(rtts),
    rttMostMs: wholeMs(rtts.most),
  };
}

/** A seat's figures in the minute's line (`bySeat`): the headline of each, beside the queue's. */
export interface MinuteFields extends RttFields {
  upHeldMostMs: number;
  sendGapMostMs: number;
  frameMostMs: number;
  hiddenMs: number;
  network: CorrectionTally;
  rules: CorrectionTally;
  snaps: number;
  marks: number;
  reports: number;
  reportsDropped: number;
  reportsRefused: number;
}

export function minuteFields(fold: Fold): MinuteFields {
  return {
    ...rttFields(fold.rtts),
    upHeldMostMs: Math.round(fold.heldMost),
    sendGapMostMs: Math.round(fold.sendGapMost),
    frameMostMs: fold.frameMost,
    hiddenMs: fold.hidden,
    network: fold.network,
    rules: fold.rules,
    snaps: fold.snaps,
    marks: fold.marks,
    reports: fold.reports,
    reportsDropped: fold.reportsDropped,
    reportsRefused: fold.reportsRefused,
  };
}

/** A seat's whole stay, in its end line: every figure. */
export interface StayFields extends MinuteFields {
  received: number;
  moving: number;
  arrivalGapMostMs: number;
  pageInputs: number;
  pageMoving: number;
  menu: number;
  stepsLost: number;
  hides: number;
  aheadMostMs: number | null;
  pageRttMostMs: number | null;
  stateGapMostMs: number;
}

export function stayFields(fold: Fold): StayFields {
  return {
    ...minuteFields(fold),
    received: fold.received,
    moving: fold.moving,
    arrivalGapMostMs: Math.round(fold.arrivalGapMost),
    pageInputs: fold.pageInputs,
    pageMoving: fold.pageMoving,
    menu: fold.menu,
    stepsLost: fold.stepsLost,
    hides: fold.hides,
    aheadMostMs: fold.aheadMost,
    pageRttMostMs: fold.pageRttMost,
    stateGapMostMs: fold.stateGapMost,
  };
}

/** The server's own figures for the inputs a report covers, beside the page's in its line. */
export interface WindowFields {
  received: number;
  receivedMoving: number;
  upHeldMostMs: number;
  sendGapMostMs: number;
  arrivalGapMostMs: number;
  serverRttMostMs: number | null;
}

export function windowFields(fold: Fold): WindowFields {
  return {
    received: fold.received,
    receivedMoving: fold.moving,
    upHeldMostMs: Math.round(fold.heldMost),
    sendGapMostMs: Math.round(fold.sendGapMost),
    arrivalGapMostMs: Math.round(fold.arrivalGapMost),
    serverRttMostMs: wholeMs(fold.rtts.most),
  };
}

/** What a report said of the player's keys and the page, kept for the ten minutes before an idle close. */
export interface RecentReport {
  /** When the server took it, on its own clock. */
  at: number;
  inputs: number;
  moving: number;
  menu: number;
  hidden: number;
}

/** How long reports are kept for an idle close: its ten minutes. */
export const RECENT_FOR = 10 * 60_000;

/** `recent` with `report` taken at `at`, and those older than `RECENT_FOR` let go. */
export function keptRecent(recent: readonly RecentReport[], report: RecentReport): RecentReport[] {
  return [...recent.filter(({ at }) => at > report.at - RECENT_FOR), report];
}

/** What the page said in the ten minutes before an idle close, added up. */
export interface RecentFields {
  reports: number;
  inputs: number;
  moving: number;
  menu: number;
  hiddenMs: number;
}

export function recentFields(recent: readonly RecentReport[], at: number): RecentFields {
  const kept = recent.filter((report) => report.at > at - RECENT_FOR);

  return {
    reports: kept.length,
    inputs: kept.reduce((sum, report) => sum + report.inputs, 0),
    moving: kept.reduce((sum, report) => sum + report.moving, 0),
    menu: kept.reduce((sum, report) => sum + report.menu, 0),
    hiddenMs: kept.reduce((sum, report) => sum + report.hidden, 0),
  };
}
