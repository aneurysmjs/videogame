import { describe, expect, it } from 'vitest';
import type { Vec3 } from '@/modules/game/lib/level';
import { encodeMessage, readClientMessage } from '@/modules/game/lib/online/protocol';
import type { Correction } from '@/modules/game/lib/onlineClient/prediction';
import {
  type CorrectionNote,
  corrected,
  frameDrawn,
  inputSent,
  marked,
  pongHeard,
  type ReportWindow,
  reportOf,
  socketOpened,
  startReport,
  stateRead,
  visibilityChanged,
} from '@/modules/game/lib/onlineClient/report';

/** A frame's length at 60 a second, in ms. */
const FRAME = 1000 / 60;

interface PlayParams {
  from: number;
  frames: number;
  /** Each frame's input asks to move. */
  moving?: boolean;
  ahead?: number;
}

const ORIGIN: Vec3 = { x: 0, y: 0, z: 0 };

type Fix = Pick<Correction, 'kind' | 'size' | 'snapped'> & Partial<Correction>;

/** A correction at `at`, of her at the origin with no input pending unless `fix` says. */
function note(fix: Fix, at = 0): CorrectionNote {
  return { correction: { position: ORIGIN, pending: 0, ...fix }, at };
}

/** `frames` frames from `from`, each sending an input after the window's last. */
function play(window: ReportWindow, { from, frames, moving = true, ahead = 50 }: PlayParams) {
  let played = window;
  for (let frame = 0; frame < frames; frame++) {
    played = frameDrawn(played, { at: from + frame * FRAME, ahead });
    played = inputSent(played, { seq: played.seq + 1, moving, menu: false });
  }
  return played;
}

describe('the page’s report', () => {
  it('says what five steady seconds held', () => {
    let window = startReport({ at: 0, hidden: false });
    window = play(window, { from: 0, frames: 300, ahead: 183 });
    window = pongHeard(window, 121);
    window = stateRead(window, 10);
    window = stateRead(window, 77);
    const { message } = reportOf(window, 5003);

    expect(message).toEqual({
      t: 'report',
      seq: 300,
      ms: 5003,
      frames: 300,
      frameMostMs: 17,
      stepsLost: 0,
      hiddenMs: 0,
      hides: 0,
      inputs: 300,
      moving: 300,
      menu: 0,
      rules: [0, 0],
      network: [0, 0],
      match: [0, 0],
      networkAt: null,
      snaps: 0,
      aheadMs: 183,
      aheadMostMs: 183,
      rttMs: 121,
      rttMostMs: 121,
      stateGapMostMs: 67,
      marks: 0,
      markMs: null,
    });
    expect(readClientMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });

  it('reads a frozen frame from the frames’ own times, and the steps the clock skipped after it', () => {
    let window = startReport({ at: 0, hidden: false });
    window = frameDrawn(window, { at: 100, ahead: 50 });
    window = frameDrawn(window, { at: 700, ahead: 50 });
    window = frameDrawn(window, { at: 717, ahead: 50 });
    const { message } = reportOf(window, 1000);

    expect(message.frameMostMs).toBe(600);
    // Past 0.25 s, the clock skips ahead: 350 ms of steps are never run.
    expect(message.stepsLost).toBe(21);
  });

  it('counts the time hidden, and not the pause around it as a frame’s', () => {
    let window = startReport({ at: 0, hidden: false });
    window = play(window, { from: 0, frames: 60 });
    window = visibilityChanged(window, { at: 1000, hidden: true });
    window = inputSent(window, { seq: window.seq + 1, moving: false, menu: false });
    window = visibilityChanged(window, { at: 9000, hidden: false });
    window = play(window, { from: 9010, frames: 60 });
    const { message } = reportOf(window, 10_000);

    expect(message).toMatchObject({ hiddenMs: 8000, hides: 1, frames: 120, stepsLost: 0 });
    expect(message.frameMostMs).toBeLessThan(20);
    expect(message).toMatchObject({ inputs: 121, moving: 120 });
  });

  it('does not count the frames a browser still runs while the page is hidden', () => {
    let window = startReport({ at: 0, hidden: false });
    window = play(window, { from: 0, frames: 60 });
    window = visibilityChanged(window, { at: 1000, hidden: true });
    // A second apart, then twice as far each time, as one browser ran them; the last comes as the
    // page is shown, before the page hears that it is.
    for (const at of [2000, 3000, 5000, 8999]) {
      window = frameDrawn(window, { at, ahead: 0 });
    }
    window = visibilityChanged(window, { at: 9000, hidden: false });
    window = play(window, { from: 9010, frames: 60 });
    const { message } = reportOf(window, 10_000);

    expect(message).toMatchObject({ hiddenMs: 8000, hides: 1, frames: 120, stepsLost: 0 });
    expect(message.frameMostMs).toBeLessThan(20);
  });

  it('carries a page still hidden into the next report', () => {
    let window = startReport({ at: 0, hidden: false });
    window = visibilityChanged(window, { at: 2000, hidden: true });
    const first = reportOf(window, 5000);
    const second = reportOf(first.window, 10_000);
    window = visibilityChanged(second.window, { at: 12_000, hidden: false });
    const third = reportOf(window, 15_000);

    expect(first.message).toMatchObject({ hiddenMs: 3000, hides: 1, frames: 0 });
    expect(second.message).toMatchObject({ ms: 5000, hiddenMs: 5000, hides: 0 });
    expect(third.message).toMatchObject({ hiddenMs: 2000, hides: 0 });
  });

  it('starts hidden when the page is', () => {
    const { message } = reportOf(startReport({ at: 0, hidden: true }), 5000);

    expect(message).toMatchObject({ hiddenMs: 5000, hides: 0 });
  });

  it('counts the inputs sent still because a menu was open', () => {
    let window = startReport({ at: 0, hidden: false });
    for (let seq = 1; seq <= 10; seq++) {
      window = inputSent(window, { seq, moving: false, menu: seq > 4 });
    }

    expect(reportOf(window, 1000).message).toMatchObject({ seq: 10, inputs: 10, menu: 6 });
  });

  it('counts corrections by why, the largest in cm, and the snaps', () => {
    let window = startReport({ at: 0, hidden: false });
    window = corrected(window, note({ kind: 'network', size: 0.1234, snapped: false }));
    window = corrected(window, note({ kind: 'network', size: 0.05, snapped: false }));
    window = corrected(window, note({ kind: 'network', size: 3.5, snapped: true }));
    window = corrected(window, note({ kind: 'rules', size: 0.00012, snapped: false }));

    expect(reportOf(window, 1000).message).toMatchObject({
      network: [3, 350],
      rules: [1, 0.01],
      snaps: 1,
    });
  });

  it('says where and when the network’s largest correction came, to a tenth of a metre', () => {
    let window = startReport({ at: 1000, hidden: false });
    const first = { x: 1, y: 0, z: 2 };
    window = corrected(
      window,
      note({ kind: 'network', size: 0.3, snapped: false, position: first, pending: 4 }, 1200),
    );
    const beside = { x: -13.254, y: -0.04, z: -13.396 };
    window = corrected(
      window,
      note({ kind: 'network', size: 3.57, snapped: true, position: beside, pending: 83 }, 3400),
    );
    // Smaller, or the rules': neither is the one asked about.
    window = corrected(
      window,
      note({ kind: 'network', size: 1, snapped: false, pending: 9 }, 3500),
    );
    window = corrected(window, note({ kind: 'rules', size: 9, snapped: true, pending: 1 }, 3600));
    const { message } = reportOf(window, 6000);

    expect(message).toMatchObject({
      network: [3, 357],
      networkAt: { ms: 2400, x: -13.3, y: 0, z: -13.4, pending: 83 },
    });
    expect(readClientMessage(encodeMessage(message))).toEqual({ ok: true, message });
  });

  it('counts the glitches the player marked, and when the first was', () => {
    let window = startReport({ at: 1000, hidden: false });
    window = marked(window, 2600);
    window = marked(window, 4100);

    expect(reportOf(window, 6000).message).toMatchObject({ marks: 2, markMs: 1600 });
  });

  it('starts each report afresh, keeping what goes on across two', () => {
    let window = startReport({ at: 0, hidden: false });
    window = play(window, { from: 0, frames: 30, ahead: 100 });
    window = pongHeard(window, 90);
    window = corrected(window, note({ kind: 'network', size: 0.2, snapped: false }, 300));
    window = marked(window, 350);
    window = stateRead(window, 400);
    const first = reportOf(window, 500);
    window = frameDrawn(first.window, { at: 600, ahead: 80 });
    window = stateRead(window, 650);
    const { message } = reportOf(window, 1000);

    expect(message).toMatchObject({
      seq: 30,
      ms: 500,
      frames: 1,
      // The pause from the last report's last frame is this one's.
      frameMostMs: Math.round(600 - 29 * FRAME),
      inputs: 0,
      network: [0, 0],
      match: [0, 0],
      networkAt: null,
      marks: 0,
      markMs: null,
      aheadMs: 80,
      aheadMostMs: 80,
      // The last round trip stays; none was measured in this one.
      rttMs: 90,
      rttMostMs: null,
      stateGapMostMs: 250,
    });
  });

  it('does not count a new socket’s wait for its first state as a gap between states', () => {
    let window = stateRead(startReport({ at: 0, hidden: false }), 100);
    window = inputSent(window, { seq: 40, moving: false, menu: false });
    window = socketOpened(window);
    window = stateRead(window, 3100);
    const { message } = reportOf(window, 4000);

    expect(message).toMatchObject({ stateGapMostMs: 0, seq: 0 });
  });

  it('has nothing yet before the game and the first pong', () => {
    const { message } = reportOf(startReport({ at: 0, hidden: false }), 5000);

    expect(message).toMatchObject({ aheadMs: null, aheadMostMs: null, rttMs: null });
  });

  it('is always one the server reads, whatever the page measured', () => {
    const odd = [NaN, Infinity, -Infinity, -5, 0, 1e9, 1e15, 0.4999, Number.MAX_VALUE];
    let made = 0;
    for (const value of odd) {
      for (const other of odd) {
        let window = startReport({ at: 0, hidden: false });
        window = frameDrawn(window, { at: value, ahead: value });
        window = frameDrawn(window, { at: other, ahead: null });
        window = inputSent(window, { seq: Math.abs(other), moving: true, menu: true });
        window = visibilityChanged(window, { at: value, hidden: true });
        window = visibilityChanged(window, { at: other, hidden: false });
        const position = { x: value, y: other, z: -value };
        window = corrected(
          window,
          note({ kind: 'network', size: value, snapped: true, position, pending: other }, value),
        );
        window = corrected(window, note({ kind: 'rules', size: other, snapped: false }, other));
        window = marked(window, value);
        window = pongHeard(window, value);
        window = stateRead(window, value);
        window = stateRead(window, other);
        const { message } = reportOf(window, other);
        const read = readClientMessage(encodeMessage(message));
        expect(read.ok, `${value}, ${other}: ${JSON.stringify(read)}`).toBe(true);
        made += 1;
      }
    }
    expect(made).toBe(odd.length ** 2);
  });
});
