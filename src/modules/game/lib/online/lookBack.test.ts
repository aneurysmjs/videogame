import { describe, expect, it } from 'vitest';
import type { Vec3 } from '@/modules/game/lib/level';
import {
  heldSeen,
  type History,
  LOOK_BACK,
  lookBack,
  NO_HISTORY,
  remembered,
  stoodAt,
} from '@/modules/game/lib/online/lookBack';
import { playerBox } from '@/modules/game/lib/physics';

/** Along x, a decimetre a tick. */
const along = (tick: number): Vec3 => ({ x: tick / 10, y: 0, z: 0 });

/** The history of one who walked from tick `from` to `to`, up but for `down`. */
function walked(from: number, to: number, down: (tick: number) => boolean = () => false): History {
  let history = NO_HISTORY;
  for (let tick = from; tick <= to; tick++) {
    history = remembered(history, tick, { position: along(tick), up: !down(tick) });
  }

  return history;
}

describe('where a player has been', () => {
  it('is kept for the last ticks alone', () => {
    const history = walked(1, 100);

    expect(history.tick).toBe(100);
    expect(history.stood).toHaveLength(LOOK_BACK.keep);
    expect(history.stood.at(-1)?.position).toEqual(along(100));
    expect(LOOK_BACK.keep).toBeGreaterThan(LOOK_BACK.most);
  });

  it('is found at a tick, and between two of them', () => {
    const history = walked(1, 100);

    expect(stoodAt(history, 90)?.position).toEqual(along(90));
    expect(stoodAt(history, 90.25)?.position.x).toBeCloseTo(9.025, 10);
    expect(stoodAt(history, 100)?.position).toEqual(along(100));
  });

  it('is nowhere before it begins, after it ends, or with none', () => {
    const history = walked(95, 100);

    expect(stoodAt(history, 94.9)).toBeNull();
    expect(stoodAt(history, 100.1)).toBeNull();
    expect(stoodAt(NO_HISTORY, 3)).toBeNull();
  });

  it('is not slid over a jump: she is at the nearer end', () => {
    const far = { x: 50, y: 0, z: 0 };
    const history = remembered(walked(1, 10), 11, { position: far, up: true });

    expect(stoodAt(history, 10.4)?.position).toEqual(along(10));
    expect(stoodAt(history, 10.6)?.position).toEqual(far);
  });
});

describe('the moment an input is judged at', () => {
  it('is the one sent, within its bounds', () => {
    expect(heldSeen(85.37, { tick: 100, last: 84 })).toEqual({ seen: 85.37, held: null });
    expect(heldSeen(70, { tick: 100, last: null })).toEqual({ seen: 70, held: null });
    expect(heldSeen(99, { tick: 100, last: 99 })).toEqual({ seen: 99, held: null });
  });

  it('is at most half a second back', () => {
    expect(heldSeen(20, { tick: 100, last: null })).toEqual({ seen: 70, held: 'past' });
    expect(heldSeen(20, { tick: 100, last: 80 })).toEqual({ seen: 80, held: 'past' });
  });

  it('never goes back, nor past the last tick stepped', () => {
    expect(heldSeen(84, { tick: 100, last: 85.5 })).toEqual({ seen: 85.5, held: 'back' });
    expect(heldSeen(1e9, { tick: 100, last: 85 })).toEqual({ seen: 99, held: 'ahead' });
    expect(heldSeen(99.01, { tick: 100, last: 85 })).toEqual({ seen: 99, held: 'ahead' });
    expect(heldSeen(99, { tick: 100, last: 85 })).toEqual({ seen: 99, held: null });
  });
});

describe('looking back', () => {
  const other = { seat: 1, history: walked(1, 99), up: true };

  it('gives the box of each who was up then and is now', () => {
    const { look, last } = lookBack(88.5, { tick: 100, last: null, others: [other] });
    const { position } = stoodAt(other.history, 88.5) ?? {};

    expect(last).toBe(88.5);
    expect(look).toMatchObject({ asked: 11.5, held: null });
    expect(look.boxes).toEqual([{ seat: 1, box: playerBox(position ?? along(0)) }]);
  });

  it('finds nobody who is down, was down, or had not started', () => {
    const at = (each: typeof other) =>
      lookBack(88, { tick: 100, last: null, others: [each] }).look.boxes;

    expect(at({ ...other, up: false })).toEqual([]);
    expect(at({ ...other, history: walked(1, 99, (tick) => tick < 90) })).toEqual([]);
    expect(at({ ...other, history: walked(95, 99) })).toEqual([]);
  });

  it('says how far back was asked, whatever it was held to', () => {
    const { look, last } = lookBack(40, { tick: 100, last: null, others: [other] });

    expect(look).toMatchObject({ asked: 60, held: 'past' });
    expect(last).toBe(70);
  });

  it('sees nobody before the page has drawn a state, and keeps the last moment', () => {
    expect(lookBack(null, { tick: 100, last: 80, others: [other] })).toEqual({
      look: { asked: null, held: null, boxes: [] },
      last: 80,
    });
  });
});
