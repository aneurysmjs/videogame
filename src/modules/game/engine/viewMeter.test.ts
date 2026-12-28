import { describe, expect, it } from 'vitest';
import { createViewMeter } from '@/modules/game/engine/viewMeter';

/** A clock in ms that goes on by what it is told. */
function clock() {
  let at = 100;

  return {
    now: () => at,
    pass(ms: number) {
      at += ms;
    },
  };
}

describe('createViewMeter', () => {
  it('times what is done between a begin and its end, under the name given, in seconds', () => {
    const time = clock();
    const meter = createViewMeter(time.now);

    meter.begin();
    time.pass(2);
    meter.end('drones');
    // What happens between two views is nobody's.
    time.pass(50);
    meter.begin();
    time.pass(0.5);
    meter.end('shots');

    const taken = meter.take();
    expect(taken.drones).toBeCloseTo(0.002);
    expect(taken.shots).toBeCloseTo(0.0005);
    expect(Object.keys(taken)).toEqual(['drones', 'shots']);
  });

  it('adds up the times of one name over a frame: every player’s views of it together', () => {
    const time = clock();
    const meter = createViewMeter(time.now);

    for (const ms of [1, 2, 4]) {
      meter.begin();
      time.pass(ms);
      meter.end('drones');
    }

    expect(meter.take().drones).toBeCloseTo(0.007);
  });

  it('starts over once taken: a frame’s times are its own', () => {
    const time = clock();
    const meter = createViewMeter(time.now);

    meter.begin();
    time.pass(3);
    meter.end('drones');
    meter.take();

    expect(meter.take()).toEqual({});
    meter.begin();
    time.pass(1);
    meter.end('shots');
    expect(meter.take()).toEqual({ shots: expect.closeTo(0.001) });
  });
});
