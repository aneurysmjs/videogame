import { describe, expect, it } from 'vitest';
import {
  LAG_PROFILES,
  type LagProfile,
  oneWay,
  releaseTime,
  seededRandom,
  stallEnd,
  startWeather,
  type Weather,
  weatherAt,
} from '@/modules/game/lib/onlineClient/lag';

interface Held {
  at: number;
  release: number;
  weather: Weather;
}

/** A message every `every` ms for `seconds`, one way through `profile`: when each came and went. */
/** A stretch of the link, quiet or rough, from its first message to its last, in ms. */
interface Stretch {
  rough: boolean;
  from: number;
  to: number;
}

function sendThrough(profile: LagProfile, seconds: number, every = 1000 / 60): Held[] {
  const random = seededRandom(3);
  let weather = startWeather({ profile, at: 0, random });
  let last = 0;
  const held: Held[] = [];
  for (let at = 0; at < seconds * 1000; at += every) {
    weather = weatherAt(weather, { profile, at, random });
    last = releaseTime(last, { at, hold: oneWay(weather, { profile, random }) });
    held.push({ at, release: last, weather });
  }

  return held;
}

describe('a slow link', () => {
  it('holds every message for half the round trip, when it is steady', () => {
    for (const { at, release } of sendThrough(LAG_PROFILES.steady, 5)) {
      expect(release - at).toBeCloseTo(75, 9);
    }
  });

  it('holds each a little more at random, and never lets one pass the one ahead of it', () => {
    const profile: LagProfile = { delay: 100, jitter: 60, rough: null };
    const held = sendThrough(profile, 10);
    const waits = held.map(({ at, release }) => release - at);
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(50);
    // Held for 50 to 80 ms, or longer only behind one held longer.
    expect(Math.max(...waits)).toBeLessThanOrEqual(80);
    for (let index = 1; index < held.length; index++) {
      expect(held[index].release).toBeGreaterThanOrEqual(held[index - 1].release);
    }
    // Some came in a burst: let go with the one ahead.
    expect(held.some((each, index) => index > 0 && each.release === held[index - 1].release)).toBe(
      true,
    );
  });

  it('lets a message held behind a longer one go with it', () => {
    expect(releaseTime(300, { at: 100, hold: 60 })).toBe(300);
    expect(releaseTime(100, { at: 100, hold: 60 })).toBe(160);
  });

  it('has rough patches on a phone’s connection, as its ping showed', () => {
    const { phone } = LAG_PROFILES;
    const held = sendThrough(phone, 300);
    const stretches: Stretch[] = [];
    for (const { at, weather } of held) {
      const current = stretches.at(-1);
      if (current && current.rough === weather.rough) {
        current.to = at;
      } else {
        stretches.push({ rough: weather.rough, from: at, to: at });
      }
    }
    // It starts quiet, then takes turns.
    expect(stretches[0].rough).toBe(false);
    expect(stretches.filter((each) => each.rough).length).toBeGreaterThanOrEqual(8);
    // Every whole stretch lasts what the profile says (the last is cut short by the end).
    for (const { rough, from, to } of stretches.slice(1, -1)) {
      const [least, most] = rough
        ? (phone.rough?.lasting ?? [0, 0])
        : (phone.rough?.quiet ?? [0, 0]);
      expect((to - from) / 1000).toBeGreaterThanOrEqual(least - 0.05);
      expect((to - from) / 1000).toBeLessThanOrEqual(most + 0.05);
    }
    const roughTrips = held
      .filter(({ weather }) => weather.rough)
      .map(({ weather }) => weather.patchDelay * 2);
    expect(Math.min(...roughTrips)).toBeGreaterThanOrEqual(204);
    expect(Math.max(...roughTrips)).toBeLessThanOrEqual(742);
    // While quiet, the round trip is 106 to 139 ms.
    const quiet = held.filter(
      ({ weather, at }, index) =>
        !weather.rough && index > 60 && !held[index - 60].weather.rough && at > 0,
    );
    for (const { at, release } of quiet) {
      expect((release - at) * 2).toBeGreaterThanOrEqual(106);
      expect((release - at) * 2).toBeLessThanOrEqual(139 + 1e-9);
    }
  });

  it('gives the same run for the same seed', () => {
    const one = seededRandom(42);
    const two = seededRandom(42);
    const values = Array.from({ length: 100 }, () => one());
    expect(values).toEqual(Array.from({ length: 100 }, () => two()));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...values)).toBeLessThan(1);
  });

  it('stalls: nothing goes during one, then everything at its end, in order', () => {
    const stalls = { lasting: 1500, every: 20_000, both: false };
    // Before the first stall, and between two, a message goes at once.
    expect(stallEnd(0, stalls)).toBe(0);
    expect(stallEnd(19_999, stalls)).toBe(19_999);
    expect(stallEnd(21_500, stalls)).toBe(21_500);
    // In one, it waits for its end: so does every message after it, through releaseTime.
    expect(stallEnd(20_000, stalls)).toBe(21_500);
    expect(stallEnd(21_499, stalls)).toBe(21_500);
    expect(stallEnd(40_700, stalls)).toBe(41_500);
    const sent = [20_000, 20_500, 21_000, 21_499, 21_600];
    let last = 0;
    const released = sent.map((at) => {
      last = releaseTime(last, { at: stallEnd(at, stalls), hold: 50 });
      return last;
    });
    expect(released).toEqual([21_550, 21_550, 21_550, 21_550, 21_650]);
  });
});
