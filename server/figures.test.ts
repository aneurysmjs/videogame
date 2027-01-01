import { describe, expect, it } from 'vitest';
import type { ReportMessage } from '@/modules/game/lib/online/protocol';
import {
  EMPTY_FOLD,
  inputRead,
  keptRecent,
  medianOf,
  minuteFields,
  NO_RTTS,
  RECENT_FOR,
  recentFields,
  reportSkipped,
  reportTaken,
  rttMeasured,
  rttTaken,
  stayFields,
  windowFields,
} from './figures';

const REPORT: ReportMessage = {
  t: 'report',
  seq: 300,
  ms: 5000,
  frames: 300,
  frameMostMs: 34,
  stepsLost: 2,
  hiddenMs: 100,
  hides: 1,
  inputs: 300,
  moving: 241,
  menu: 7,
  rules: [0, 0],
  network: [4, 12.34],
  match: [0, 0],
  networkAt: { ms: 2310, x: -13.3, y: 0, z: -13.4, pending: 21 },
  snaps: 1,
  aheadMs: 183,
  aheadMostMs: 250,
  rttMs: 121,
  rttMostMs: 188,
  stateGapMostMs: 67,
  marks: 1,
  markMs: 2600,
};

describe('a seat’s figures', () => {
  it('give the middle round trip, past a second to 10 ms', () => {
    const rtts = [120, 80, 100, 1234, 95].reduce(rttMeasured, NO_RTTS);

    expect(medianOf(rtts)).toBe(100);
    expect(rtts).toMatchObject({ count: 5, least: 80, most: 1234 });
    expect(medianOf([1234, 1236, 1500].reduce(rttMeasured, NO_RTTS))).toBe(1240);
    expect(medianOf(NO_RTTS)).toBeNull();
  });

  it('keep a median over hours in a few entries', () => {
    let rtts = NO_RTTS;
    for (let second = 0; second < 4 * 3600; second++) {
      rtts = rttMeasured(rtts, 100 + (second % 40));
    }

    expect(Object.keys(rtts.buckets)).toHaveLength(40);
    expect(medianOf(rtts)).toBe(119);
  });

  it('add up the page’s reports, and the most of each most', () => {
    const fold = [
      REPORT,
      { ...REPORT, frameMostMs: 600, network: [1, 50] as [number, number] },
    ].reduce(reportTaken, EMPTY_FOLD);

    expect(minuteFields(fold)).toMatchObject({
      frameMostMs: 600,
      hiddenMs: 200,
      network: [5, 50],
      rules: [0, 0],
      snaps: 2,
      marks: 2,
      reports: 2,
    });
    expect(stayFields(fold)).toMatchObject({
      pageInputs: 600,
      pageMoving: 482,
      menu: 14,
      stepsLost: 4,
      hides: 2,
      aheadMostMs: 250,
      pageRttMostMs: 188,
    });
  });

  it('count the reports dropped and refused apart', () => {
    const fold = reportSkipped(
      reportSkipped(reportSkipped(EMPTY_FOLD, 'dropped'), 'refused'),
      'dropped',
    );

    expect(minuteFields(fold)).toMatchObject({ reports: 0, reportsDropped: 2, reportsRefused: 1 });
  });

  it('give the server’s own figures for the inputs a report covers', () => {
    let fold = inputRead(EMPTY_FOLD, {
      arrival: { arrivals: { last: null, spans: [] }, held: 0, sendGap: null, arrivalGap: null },
      moving: true,
    });
    fold = inputRead(fold, {
      arrival: {
        arrivals: { last: null, spans: [] },
        held: 612.4,
        sendGap: 16.7,
        arrivalGap: 631.2,
      },
      moving: false,
    });
    fold = rttTaken(rttTaken(fold, 118), 412);

    expect(windowFields(fold)).toEqual({
      received: 2,
      receivedMoving: 1,
      upHeldMostMs: 612,
      sendGapMostMs: 17,
      arrivalGapMostMs: 631,
      serverRttMostMs: 412,
    });
    expect(minuteFields(fold)).toMatchObject({
      rttLeastMs: 118,
      rttMedianMs: 118,
      rttMostMs: 412,
      upHeldMostMs: 612,
    });
  });

  it('keep ten minutes of what the reports said, for an idle close', () => {
    let recent = keptRecent([], { at: 0, inputs: 300, moving: 300, menu: 0, hidden: 0 });
    for (let at = 5000; at <= RECENT_FOR + 5000; at += 5000) {
      recent = keptRecent(recent, { at, inputs: 300, moving: 0, menu: 300, hidden: 0 });
    }

    // The one report that asked to move is more than ten minutes old.
    expect(recentFields(recent, RECENT_FOR + 5000)).toEqual({
      reports: 120,
      inputs: 36_000,
      moving: 0,
      menu: 36_000,
      hiddenMs: 0,
    });
  });
});
