import { describe, expect, it } from 'vitest';
import { chance } from '@/modules/game/lib/hash';
import {
  advanceClock,
  bufferState,
  delayTicks,
  dueStates,
  EMPTY_BUFFER,
  INTERPOLATION,
  momentAt,
  pruneBuffer,
  sampleSeats,
  START_VIEW_CLOCK,
  type StateBuffer,
  type ViewClock,
  withoutSeats,
} from '@/modules/game/lib/online/interpolation';
import type { SentSeat, StateMessage } from '@/modules/game/lib/online/protocol';
import { testSeat, testState } from '@/modules/game/lib/onlineClient/testStates';
import { createPlayerState, type PlayerState } from '@/modules/game/lib/physics';

const RATES = { tickRate: 60, sendRate: 60 };
const FRAME = 1 / 60;
/** How fast the walking player goes, in metres a second. */
const SPEED = 6;

/** A player at `x` on the floor, walking along +x at `SPEED`, with `change`. */
function player(x: number, change: Partial<PlayerState> = {}): PlayerState {
  return {
    ...createPlayerState({ x, y: 0, z: 0 }),
    velocity: { x: SPEED, y: 0, z: 0 },
    facing: Math.PI / 2,
    ...change,
  };
}

/** The state of tick `tick`, its seats as given. */
function stateAt(tick: number, ...seats: (SentSeat | null)[]): StateMessage {
  return testState(tick, seats);
}

/** The state of tick `tick` of one player walking along +x from 0 at tick 0. */
function walking(tick: number): StateMessage {
  return stateAt(tick, testSeat(player((tick * SPEED) / 60)));
}

/** `buffer` with every state of `ticks`. */
function buffered(ticks: readonly number[], make = walking): StateBuffer {
  return ticks.reduce((buffer, tick) => bufferState(buffer, make(tick)), EMPTY_BUFFER);
}

/** The first seat's player as drawn at `tick`. */
function drawn(buffer: StateBuffer, tick: number): PlayerState | undefined {
  return sampleSeats(buffer, { tick, tickRate: RATES.tickRate })[0]?.player;
}

describe('delayTicks', () => {
  it('is one state’s interval and a margin: 50 ms at 60 states a second, 67 ms at 30', () => {
    expect(delayTicks(RATES)).toBe(3);
    expect(delayTicks({ tickRate: 60, sendRate: 30 })).toBe(4);
    expect((delayTicks(RATES) / 60) * 1000).toBeCloseTo(50);
  });
});

describe('bufferState', () => {
  it('places each state by its tick, whenever it came', () => {
    const buffer = buffered([3, 1, 2, 5, 4]);

    expect(buffer.states.map((state) => state.tick)).toEqual([1, 2, 3, 4, 5]);
  });

  it('keeps one state a tick', () => {
    const buffer = buffered([1, 2]);

    expect(bufferState(buffer, walking(2))).toBe(buffer);
  });

  it('keeps the newest two seconds, and nothing older once it is full', () => {
    const full = buffered(Array.from({ length: INTERPOLATION.keep + 10 }, (_, at) => at + 1));

    expect(full.states).toHaveLength(INTERPOLATION.keep);
    expect(full.states[0].tick).toBe(11);
    expect(bufferState(full, walking(5))).toBe(full);
  });
});

describe('pruneBuffer', () => {
  it('drops what is older than the state just before the tick drawn', () => {
    const buffer = buffered([1, 2, 3, 4, 5]);

    expect(pruneBuffer(buffer, 3.5).states.map((state) => state.tick)).toEqual([3, 4, 5]);
    expect(pruneBuffer(buffer, 9).states.map((state) => state.tick)).toEqual([5]);
    expect(pruneBuffer(buffer, 0.5)).toBe(buffer);
  });
});

describe('advanceClock', () => {
  it('waits for a first state, then starts its delay behind it', () => {
    expect(
      advanceClock(START_VIEW_CLOCK, { buffer: EMPTY_BUFFER, elapsed: FRAME, rates: RATES }),
    ).toBe(START_VIEW_CLOCK);
    expect(
      advanceClock(START_VIEW_CLOCK, { buffer: buffered([10]), elapsed: FRAME, rates: RATES }),
    ).toEqual({
      tick: 7,
    });
  });

  it('runs on real time while states come on time', () => {
    let clock: ViewClock = { tick: 7 };
    let buffer = buffered([10]);
    for (let tick = 11; tick <= 200; tick++) {
      buffer = bufferState(buffer, walking(tick));
      clock = advanceClock(clock, { buffer, elapsed: FRAME, rates: RATES });

      expect(clock.tick).toBeCloseTo(tick - 3, 6);
    }
  });

  it('runs a few percent fast to catch up after a burst, and never jumps for one', () => {
    let clock: ViewClock = { tick: 7 };
    let buffer = buffered([10]);
    const steps: number[] = [];
    for (let frame = 11; frame <= 300; frame++) {
      // Every 2 s, 5 states are held back, then come together with the next.
      const held = frame % 120 >= 115;
      const arriving = held
        ? []
        : frame % 120 === 0
          ? [frame - 5, frame - 4, frame - 3, frame - 2, frame - 1, frame]
          : [frame];
      buffer = arriving.reduce((each, tick) => bufferState(each, walking(tick)), buffer);
      const before = clock.tick ?? 0;
      clock = advanceClock(clock, { buffer, elapsed: FRAME, rates: RATES });
      steps.push((clock.tick ?? 0) - before);
    }

    expect(Math.max(...steps)).toBeLessThanOrEqual(1 + INTERPOLATION.skew + 1e-9);
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    // A second after the last burst, it has settled back to within a few milliseconds of its delay.
    expect(Math.abs((clock.tick ?? 0) - (300 - 3))).toBeLessThan(0.25);
  });

  it('jumps forward when it is behind by more than 10 ticks', () => {
    const buffer = buffered([10, 40]);

    expect(advanceClock({ tick: 7 }, { buffer, elapsed: FRAME, rates: RATES })).toEqual({
      tick: 37,
    });
    expect(advanceClock({ tick: 30 }, { buffer, elapsed: FRAME, rates: RATES }).tick).toBeCloseTo(
      31 + INTERPOLATION.skew,
      9,
    );
  });

  it('stops where a player stops carrying on, when states stop coming, and never goes back', () => {
    // Frames of every length, short and long: none takes the clock back over what it drew.
    for (const elapsed of [FRAME, 0.05, 0.25, 1]) {
      let clock: ViewClock = { tick: 7 };
      const buffer = buffered([10]);
      for (let frame = 0; frame < 60; frame++) {
        const before = clock.tick ?? 0;
        clock = advanceClock(clock, { buffer, elapsed, rates: RATES });

        expect(clock.tick, `${elapsed} s frames`).toBeGreaterThanOrEqual(before);
      }

      expect(clock.tick, `${elapsed} s frames`).toBe(10 + INTERPOLATION.coastTicks);
    }
  });

  it('runs slow, not back, when the server’s ticks come late after a hang', () => {
    // The server hung: the clock ran on to where she stops, then the next states came in time
    // from where they left off. It slows until they are ahead of it again.
    let clock: ViewClock = { tick: 16 };
    let buffer = buffered([10]);
    for (let tick = 11; tick <= 400; tick++) {
      buffer = bufferState(buffer, walking(tick));
      const before = clock.tick ?? 0;
      clock = advanceClock(clock, { buffer, elapsed: FRAME, rates: RATES });

      expect(clock.tick).toBeGreaterThanOrEqual(before + 1 - INTERPOLATION.skew - 1e-9);
    }

    expect(clock.tick).toBeCloseTo(400 - 3, 1);
  });
});

describe('sampleSeats', () => {
  it('slides between the two states either side of the tick drawn', () => {
    const buffer = buffered([10, 11]);

    expect(drawn(buffer, 10.5)?.position.x).toBeCloseTo((10.5 * SPEED) / 60, 9);
    expect(drawn(buffer, 10)?.position).toEqual(walking(10).seats[0]?.player.position);
  });

  it('turns her the short way round when facing crosses from one side of a turn to the other', () => {
    const buffer = EMPTY_BUFFER;
    const turning = [
      stateAt(1, testSeat(player(0, { facing: Math.PI - 0.1 }))),
      stateAt(2, testSeat(player(0, { facing: -Math.PI + 0.1 }))),
    ].reduce(bufferState, buffer);
    const facing = drawn(turning, 1.5)?.facing ?? 0;

    expect(Math.abs(facing)).toBeCloseTo(Math.PI, 9);
  });

  it('moves her at once, not across the level, when she jumps a few metres', () => {
    const buffer = [stateAt(1, testSeat(player(0))), stateAt(2, testSeat(player(10)))].reduce(
      bufferState,
      EMPTY_BUFFER,
    );

    expect(drawn(buffer, 1.25)?.position.x).toBe(0);
    expect(drawn(buffer, 1.75)?.position.x).toBe(10);
    expect(INTERPOLATION.snapDistance).toBeLessThan(10);
  });

  it('carries her on along her velocity for at most 100 ms past the newest state, then stops', () => {
    const buffer = buffered([9, 10]);
    const atNewest = (10 * SPEED) / 60;

    expect(drawn(buffer, 13)?.position.x).toBeCloseTo(atNewest + (3 * SPEED) / 60, 9);
    expect(drawn(buffer, 13)?.velocity.x).toBe(SPEED);
    expect(drawn(buffer, 16)?.position.x).toBeCloseTo(atNewest + SPEED * 0.1, 9);
    expect(drawn(buffer, 40)?.position.x).toBeCloseTo(atNewest + SPEED * 0.1, 9);
    expect(drawn(buffer, 40)?.velocity).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('never carries her through the floor', () => {
    const falling = buffered([1], (tick) =>
      stateAt(
        tick,
        testSeat(
          player(0, { position: { x: 0, y: 0.05, z: 0 }, velocity: { x: 0, y: -20, z: 0 } }),
        ),
      ),
    );

    expect(drawn(falling, 6)?.position.y).toBe(0);
  });

  it('draws her as the oldest state has her, before it', () => {
    expect(drawn(buffered([10, 11]), 2)).toEqual(walking(10).seats[0]?.player);
  });

  it('draws a seat taken or freed between two states as the nearer has it', () => {
    const ana = testSeat(player(0));
    const ben = testSeat(player(5));
    const buffer = [stateAt(1, ana, null), stateAt(2, ana, ben)].reduce(bufferState, EMPTY_BUFFER);

    expect(sampleSeats(buffer, { tick: 1.25, tickRate: 60 })[1]).toBeNull();
    expect(sampleSeats(buffer, { tick: 1.75, tickRate: 60 })[1]?.player.position.x).toBe(5);
  });

  it('has no seats before any state', () => {
    expect(sampleSeats(EMPTY_BUFFER, { tick: 0, tickRate: 60 })).toEqual([]);
  });
});

describe('drawing a match', () => {
  it('draws a steady walk smoothly while states arrive late, out of order and in bursts', () => {
    // A state is sent every tick, and arrives 0 to 30 ms late; every 2 s the network holds the
    // states of 100 ms back and lets them go together.
    const sentAt = (tick: number) => (tick * 1000) / 60;
    const arrival = (tick: number) => {
      const late = sentAt(tick) + 30 * chance([tick]);
      const stalled = tick % 120 < 6 ? sentAt(tick - (tick % 120) + 6) : 0;
      return Math.max(late, stalled);
    };
    const arrivals = Array.from({ length: 600 }, (_, at) => at + 1).sort(
      (a, b) => arrival(a) - arrival(b),
    );
    let buffer = EMPTY_BUFFER;
    let clock = START_VIEW_CLOCK;
    let next = 0;
    const xs: number[] = [];
    for (let frame = 1; frame <= 590; frame++) {
      const now = (frame * 1000) / 60;
      while (next < arrivals.length && arrival(arrivals[next]) <= now) {
        buffer = bufferState(buffer, walking(arrivals[next]));
        next += 1;
      }
      clock = advanceClock(clock, { buffer, elapsed: FRAME, rates: RATES });
      if (clock.tick !== null) {
        buffer = pruneBuffer(buffer, clock.tick);
        xs.push(drawn(buffer, clock.tick)?.position.x ?? Number.NaN);
      }
    }
    const steps = xs.slice(30).map((x, at) => x - xs[29 + at]);

    expect(steps.every((step) => step >= -1e-9)).toBe(true);
    expect(Math.max(...steps)).toBeLessThanOrEqual((SPEED / 60) * (1 + INTERPOLATION.skew) + 1e-9);
    expect(buffer.states.length).toBeLessThan(20);
  });
});

describe('momentAt', () => {
  it('is between the two states either side, with what flies drawn on from the later', () => {
    const buffer = buffered([1, 2, 3, 4, 5]);
    const moment = momentAt(buffer, 2.25);

    expect([moment?.from.tick, moment?.to.tick, moment?.latest.tick]).toEqual([2, 3, 3]);
    expect(moment?.share).toBeCloseTo(0.25);
    expect(moment?.ahead).toBeCloseTo(0.25);
  });

  it('draws what flies evenly at a state every other tick too', () => {
    const buffer = buffered([2, 4, 6, 8]);
    const reached = [2, 2.5, 3, 3.5, 4].map((tick) => {
      const moment = momentAt(buffer, tick);
      return (moment?.latest.tick ?? 0) + (moment?.ahead ?? 0);
    });

    expect(reached).toEqual([3, 3.5, 4, 4.5, 5]);
    expect(momentAt(buffer, 3)?.share).toBe(0.5);
  });

  it('goes on from the newest state a little past it, and no further', () => {
    const buffer = buffered([1, 2]);

    expect(momentAt(buffer, 3)).toMatchObject({ share: 1, ahead: 2, latest: { tick: 2 } });
    expect(momentAt(buffer, 90)?.ahead).toBe(INTERPOLATION.coastTicks + 1);
  });

  it('is the oldest state before it, and none with no state', () => {
    expect(momentAt(buffered([10, 11]), 2)).toMatchObject({
      from: { tick: 10 },
      to: { tick: 10 },
      latest: { tick: 10 },
      share: 1,
      ahead: 0,
    });
    expect(momentAt(EMPTY_BUFFER, 2)).toBeNull();
  });
});

describe('dueStates', () => {
  it('gives each state once, oldest first, as the moment what flies is drawn at reaches it', () => {
    const buffer = buffered([1, 2, 3, 4, 5]);
    let after = 0;
    const given = [0.5, 1, 1.9, 3.2, 3.3, 9].map((tick) => {
      const ticks = dueStates(buffer, { after, tick }).map((each) => each.tick);
      after = ticks.at(-1) ?? after;
      return ticks;
    });

    expect(given).toEqual([[1], [2], [], [3, 4], [], [5]]);
  });
});

describe('withoutSeats', () => {
  it('has nobody in the seats given, nor anything they fired, and the others as they were', () => {
    const fired = (x: number) => ({
      flying: [{ id: x }],
      nextId: x + 1,
    });
    const state = testState(4, [testSeat(player(0)), testSeat(player(3))], {
      rockets: [fired(1), fired(2)] as unknown as StateMessage['rockets'],
    });
    const { states } = withoutSeats({ states: [state] }, [1]);

    expect(states[0].seats).toEqual([state.seats[0], null]);
    expect(states[0].rockets).toEqual([state.rockets[0], { flying: [], nextId: 3 }]);
  });

  it('is the same buffer when nobody is gone', () => {
    const buffer = buffered([1, 2]);

    expect(withoutSeats(buffer, [])).toBe(buffer);
  });
});
