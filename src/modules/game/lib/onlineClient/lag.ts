// Node-safe: imports nothing, so `scripts/play-lag.mts` imports it by its path. Keep it so.

/**
 * A slow network between a page and the game server, as the tests' simulated link and the relay
 * `pnpm server:lag` (`scripts/play-lag.mts`) add it: each message held for half the round trip
 * each way, a little more at random, and let go in the order it came, as TCP delivers. A message
 * held longer holds every one behind it, and they then come in a burst.
 *
 * A profile can also have rough patches: now and then, for some seconds, the round trip is drawn
 * again each second from a wider range, as a phone's connection does. The second player's `ping`
 * in the plan's Phase 5 gave 106 to 139 ms for 11 s, then 204 to 742 ms (`LAG_PROFILES.phone`).
 *
 * A link can also stall (`Stalls`): let nothing through for a while, then everything at once, as
 * TCP does while it waits to send a lost packet again. The live matches of the plan's Phase 6
 * showed stalls of 1 to 1.7 s, then a flood.
 *
 * Pure: time is passed in, in ms, and so is the randomness (`seededRandom`). The site never
 * imports it.
 */

/** Now and then, a stretch of a worse connection. */
export interface RoughPatches {
  /** Seconds between two patches, least and most. */
  quiet: readonly [number, number];
  /** Seconds a patch lasts, least and most. */
  lasting: readonly [number, number];
  /** The round trip through a patch, in ms, least and most: drawn again each second. */
  roundTrip: readonly [number, number];
}

export interface LagProfile {
  /** The round trip added, in ms: half of it each way. */
  delay: number;
  /** Up to this much more round trip, in ms, at random for each message: half of it each way. */
  jitter: number;
  rough: RoughPatches | null;
}

export type LagProfileName = 'steady' | 'phone';

export const LAG_PROFILES: Readonly<Record<LagProfileName, LagProfile>> = {
  /** 150 ms of round trip, the same for every message: Phase 6's Done check. */
  steady: { delay: 150, jitter: 0, rough: null },
  /** The second player's connection: 106 to 139 ms, with patches of 204 to 742 ms. */
  phone: {
    delay: 106,
    jitter: 33,
    rough: { quiet: [10, 20], lasting: [5, 10], roundTrip: [204, 742] },
  },
};

/** The link's state of health at a moment: quiet, or in a rough patch, and until when. */
export interface Weather {
  rough: boolean;
  /** When this stretch ends, in ms. */
  until: number;
  /** One way's delay in a rough patch, in ms, until `redraw`; 0 while quiet. */
  patchDelay: number;
  /** When `patchDelay` is drawn again, in ms. */
  redraw: number;
}

/** A random number from 0 up to 1, as `Math.random` gives. */
export type Random = () => number;

function between([least, most]: readonly [number, number], random: Random): number {
  return least + (most - least) * random();
}

/** Every second, in ms: how often a rough patch draws its round trip again. */
const REDRAW_EVERY = 1_000;

export interface WeatherParams {
  profile: LagProfile;
  /** Now, in ms. */
  at: number;
  random: Random;
}

/** The weather a link starts with at `at`: quiet, until its first patch if it has any. */
export function startWeather({ profile, at, random }: WeatherParams): Weather {
  const { rough } = profile;

  return {
    rough: false,
    until: rough ? at + between(rough.quiet, random) * 1_000 : Number.POSITIVE_INFINITY,
    patchDelay: 0,
    redraw: Number.POSITIVE_INFINITY,
  };
}

/** `weather` brought up to `at`: each patch begun or ended, and its round trip drawn again. */
export function weatherAt(weather: Weather, { profile, at, random }: WeatherParams): Weather {
  const { rough } = profile;
  if (!rough) {
    return weather;
  }
  let now = weather;
  while (at >= now.until || (now.rough && at >= now.redraw)) {
    if (at >= now.until && now.rough) {
      now = {
        rough: false,
        until: now.until + between(rough.quiet, random) * 1_000,
        patchDelay: 0,
        redraw: Number.POSITIVE_INFINITY,
      };
    } else if (at >= now.until) {
      now = {
        rough: true,
        until: now.until + between(rough.lasting, random) * 1_000,
        patchDelay: between(rough.roundTrip, random) / 2,
        redraw: now.until + REDRAW_EVERY,
      };
    } else {
      now = {
        ...now,
        patchDelay: between(rough.roundTrip, random) / 2,
        redraw: now.redraw + REDRAW_EVERY,
      };
    }
  }

  return now;
}

export interface OneWayParams {
  profile: LagProfile;
  random: Random;
}

/** How long one message is held going one way, in ms, in `weather`. */
export function oneWay(weather: Weather, { profile, random }: OneWayParams): number {
  const base = weather.rough ? weather.patchDelay : profile.delay / 2;

  return base + (profile.jitter / 2) * random();
}

export interface ReleaseParams {
  /** When the message came, in ms. */
  at: number;
  /** How long it is to be held, in ms (`oneWay`). */
  hold: number;
}

/**
 * When a message is let go: after its hold, and never before the one ahead of it on the same way
 * (`last`, when that one goes), so the messages keep their order, as TCP keeps it.
 */
export function releaseTime(last: number, { at, hold }: ReleaseParams): number {
  return Math.max(last, at + hold);
}

/** Now and then, the link lets nothing through, then everything at once. */
export interface Stalls {
  /** How long each stall lasts, in ms. */
  lasting: number;
  /** Ms from one stall's start to the next's: the first starts this long after the link opens. */
  every: number;
  /** Whether a stall holds the states coming down too, or only the inputs going up. */
  both: boolean;
}

/**
 * When a message sent at `at` (ms since the link opened) starts on its way: at the end of the
 * stall it falls in, or at once. Its hold (`oneWay`) comes after that.
 */
export function stallEnd(at: number, { lasting, every }: Stalls): number {
  if (at < every) {
    return at;
  }
  const into = at % every;

  return into < lasting ? at - into + lasting : at;
}

/** A seeded stream of random numbers from 0 up to 1 (mulberry32): the same seed, the same run. */
export function seededRandom(seed: number): Random {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}
