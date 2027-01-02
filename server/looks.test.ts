import { describe, expect, it } from 'vitest';
import type { Look } from '@/modules/game/lib/online/lookBack';
import { clearLooks, countLook, lookFields, newLookTally } from './looks';

const look = (change: Partial<Look> = {}): Look => ({
  asked: 12,
  held: null,
  boxes: [],
  ...change,
});
const BOX = { seat: 1, box: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } } };

const NONE = {
  inputs: 0,
  unseeing: 0,
  withTarget: 0,
  medianMs: null,
  p95Ms: null,
  mostMs: null,
  past: 0,
  back: 0,
  ahead: 0,
};

describe('the looks a seat asked for', () => {
  it('gives the middle, 95 in 100 and the furthest, in ms', () => {
    const tally = newLookTally();
    for (let asked = 1; asked <= 100; asked++) {
      countLook(tally, look({ asked: asked * 0.6 }));
    }

    expect(lookFields(tally)).toMatchObject({
      inputs: 100,
      medianMs: 500,
      p95Ms: 950,
      mostMs: 1000,
    });
  });

  it('counts those held, by why, and those somebody was there for', () => {
    const tally = newLookTally();
    countLook(tally, look({ asked: 40, held: 'past', boxes: [BOX] }));
    countLook(tally, look({ held: 'back' }));
    countLook(tally, look({ asked: -5, held: 'ahead' }));
    countLook(tally, look({ boxes: [BOX] }));

    expect(lookFields(tally)).toMatchObject({ past: 1, back: 1, ahead: 1, withTarget: 2 });
  });

  it('leaves an input that had seen nothing out of the times', () => {
    const tally = newLookTally();
    countLook(tally, look({ asked: null }));

    expect(lookFields(tally)).toEqual({ ...NONE, inputs: 1, unseeing: 1 });
  });

  it('keeps the furthest whole, past the last bucket', () => {
    const tally = newLookTally();
    countLook(tally, look({ asked: 600 }));

    expect(lookFields(tally)).toMatchObject({ medianMs: 2000, mostMs: 10_000 });
  });

  it('counts again from nothing once cleared', () => {
    const tally = newLookTally();
    countLook(tally, look({ held: 'past', boxes: [BOX] }));
    clearLooks(tally);

    expect(lookFields(tally)).toEqual(NONE);
  });
});
