import { describe, expect, it } from 'vitest';
import { EMPTY_METER, metered, rateAt } from '@/modules/game/lib/onlineClient/meter';

describe('what came in over the last second', () => {
  it('counts the messages and their bytes', () => {
    const meter = [100, 200, 300].reduce(
      (each, at) => metered(each, { at, bytes: 600 }),
      EMPTY_METER,
    );
    expect(rateAt(meter, 400)).toEqual({ count: 3, bytes: 1800 });
  });

  it('forgets what is older than a second', () => {
    const meter = [0, 500, 1_200].reduce(
      (each, at) => metered(each, { at, bytes: 10 }),
      EMPTY_METER,
    );
    expect(meter.samples.map(({ at }) => at)).toEqual([500, 1_200]);
    expect(rateAt(meter, 1_600)).toEqual({ count: 1, bytes: 10 });
    expect(rateAt(meter, 5_000)).toEqual({ count: 0, bytes: 0 });
  });

  it('counts nothing before anything came', () => {
    expect(rateAt(EMPTY_METER, 0)).toEqual({ count: 0, bytes: 0 });
  });
});
