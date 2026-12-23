import { describe, expect, it } from 'vitest';
import { DEFAULT_TUNING } from '@/modules/game/infra/content';
import type { Tuning } from '@/modules/game/lib/tuning';
import {
  type AccountDraft,
  type DraftMark,
  markAnswered,
  sameDraft,
  settleDraft,
} from '@/modules/studio/lib/tuningDraft';

/** The default tuning, its drones taking turns `n` quarters of a second apart: a draft told by `n`. */
const gapped = (n: number): Tuning => ({
  ...DEFAULT_TUNING,
  squad: { ...DEFAULT_TUNING.squad, volleyGap: n / 4 },
});

const MINE = gapped(3);
const THEIRS = gapped(7);
const EARLIER = '2026-12-17T12:00:00+00:00';
const LATER = '2026-12-17T12:05:00+00:00';

const account = (tuning: Tuning | null, updatedAt: string | null = tuning && LATER) =>
  ({ tuning, updatedAt }) satisfies AccountDraft;
const NONE = account(null);

const mark = (state: DraftMark['state'], base: string | null = EARLIER, uid = 'u1'): DraftMark => ({
  uid,
  state,
  base,
});

describe('settleDraft', () => {
  describe('a change this browser never sent', () => {
    it('goes up, over the account’s copy', () => {
      expect(
        settleDraft({ uid: 'u1', local: MINE, mark: mark('unsent'), answer: account(THEIRS) }),
      ).toEqual({ tuning: MINE, mark: mark('unsent', LATER) });
    });

    it('goes up as a draft thrown away, when this browser holds none', () => {
      expect(
        settleDraft({ uid: 'u1', local: null, mark: mark('unsent'), answer: account(THEIRS) }),
      ).toEqual({ tuning: null, mark: mark('unsent', LATER) });
    });
  });

  describe('a change sent as the page closed, its answer never heard', () => {
    it('arrived, when the account’s copy is this browser’s', () => {
      expect(
        settleDraft({ uid: 'u1', local: MINE, mark: mark('closing'), answer: account(MINE) }),
      ).toEqual({ tuning: MINE, mark: mark('synced', LATER) });
    });

    it('arrived, when it threw the draft away and the account has none', () => {
      expect(settleDraft({ uid: 'u1', local: null, mark: mark('closing'), answer: NONE })).toEqual({
        tuning: null,
        mark: mark('synced', null),
      });
    });

    it('did not arrive, and goes up, when the account’s copy is as this browser last heard', () => {
      expect(
        settleDraft({
          uid: 'u1',
          local: MINE,
          mark: mark('closing', EARLIER),
          answer: account(THEIRS, EARLIER),
        }),
      ).toEqual({ tuning: MINE, mark: mark('unsent', EARLIER) });
    });

    it('did not arrive at an account that had none, and still has none: it goes up', () => {
      expect(
        settleDraft({ uid: 'u1', local: MINE, mark: mark('closing', null), answer: NONE }),
      ).toEqual({ tuning: MINE, mark: mark('unsent', null) });
    });

    it('gives way to a copy saved since from elsewhere', () => {
      expect(
        settleDraft({
          uid: 'u1',
          local: MINE,
          mark: mark('closing', EARLIER),
          answer: account(THEIRS, LATER),
        }),
      ).toEqual({ tuning: THEIRS, mark: mark('synced', LATER) });
    });

    it('gives way to a draft thrown away since from elsewhere', () => {
      expect(
        settleDraft({ uid: 'u1', local: MINE, mark: mark('closing', EARLIER), answer: NONE }),
      ).toEqual({ tuning: null, mark: mark('synced', null) });
    });
  });

  describe('a draft in step with the account when this browser last heard', () => {
    it('is replaced by the account’s copy', () => {
      expect(
        settleDraft({ uid: 'u1', local: MINE, mark: mark('synced'), answer: account(THEIRS) }),
      ).toEqual({ tuning: THEIRS, mark: mark('synced', LATER) });
    });

    it('is dropped when the account has none: it was thrown away elsewhere', () => {
      expect(settleDraft({ uid: 'u1', local: MINE, mark: mark('synced'), answer: NONE })).toEqual({
        tuning: null,
        mark: mark('synced', null),
      });
    });
  });

  describe('a draft never synced (no mark)', () => {
    it('gives way to the account’s copy', () => {
      expect(settleDraft({ uid: 'u1', local: MINE, mark: null, answer: account(THEIRS) })).toEqual({
        tuning: THEIRS,
        mark: mark('synced', LATER),
      });
    });

    it('goes up to an account that has none', () => {
      expect(settleDraft({ uid: 'u1', local: MINE, mark: null, answer: NONE })).toEqual({
        tuning: MINE,
        mark: mark('unsent', null),
      });
    });

    it('is nothing to send when this browser holds none either', () => {
      expect(settleDraft({ uid: 'u1', local: null, mark: null, answer: NONE })).toEqual({
        tuning: null,
        mark: mark('synced', null),
      });
    });
  });

  describe('a draft another admin left in this browser', () => {
    for (const state of ['synced', 'unsent', 'closing'] as const) {
      it(`never goes up as this admin’s (theirs ${state})`, () => {
        const theirs = mark(state, EARLIER, 'u2');

        expect(settleDraft({ uid: 'u1', local: MINE, mark: theirs, answer: NONE })).toEqual({
          tuning: null,
          mark: mark('synced', null),
        });
        expect(
          settleDraft({ uid: 'u1', local: MINE, mark: theirs, answer: account(THEIRS) }),
        ).toEqual({ tuning: THEIRS, mark: mark('synced', LATER) });
      });
    }
  });
});

describe('sameDraft', () => {
  it('holds none and none to be the same, and none and a draft not', () => {
    expect(sameDraft(null, null)).toBe(true);
    expect(sameDraft(null, MINE)).toBe(false);
    expect(sameDraft(MINE, null)).toBe(false);
  });

  it('compares what they hold, not which object it is, nor a slider’s float noise', () => {
    expect(sameDraft(MINE, gapped(3))).toBe(true);
    expect(sameDraft(MINE, THEIRS)).toBe(false);
    expect(
      sameDraft(MINE, {
        ...MINE,
        squad: { ...MINE.squad, volleyGap: MINE.squad.volleyGap + 1e-14 },
      }),
    ).toBe(true);
  });
});

describe('markAnswered', () => {
  it('is synced when this browser still holds what was sent', () => {
    expect(
      markAnswered({ mark: mark('unsent'), sent: MINE, held: gapped(3), updatedAt: LATER }),
    ).toEqual(mark('synced', LATER));
  });

  it('is still to be sent when the draft was changed while the send was on its way', () => {
    expect(
      markAnswered({ mark: mark('unsent'), sent: MINE, held: THEIRS, updatedAt: LATER }),
    ).toEqual(mark('unsent', LATER));
  });

  it('is never synced by an answer to an older send after a newer one’s', () => {
    expect(
      markAnswered({ mark: mark('synced'), sent: THEIRS, held: MINE, updatedAt: LATER }),
    ).toEqual(mark('unsent', LATER));
  });

  it('stays `closing` while a newer draft sent as the page was hidden is unheard', () => {
    expect(
      markAnswered({ mark: mark('closing'), sent: THEIRS, held: MINE, updatedAt: LATER }),
    ).toEqual(mark('closing', LATER));
  });
});
