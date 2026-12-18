/**
 * How a hitscan shot's tracer looks, as a pure function of how far it went and how long ago it was
 * fired: a streak that runs from the muzzle to what the shot hit, then goes into it. The shot hit
 * in the step it was fired; this is only looked at (`engine/tracers.ts`), and the step keeps a
 * tracer `SHOOTING.tracerLifetime`, long enough for it to have run.
 */

export const TRACER_LOOK = {
  /** Seconds its head takes from the muzzle to the hit, however far that is. */
  run: 0.05,
  /** How long it is drawn, of how far it goes: it covers about as much ground a frame as it runs. */
  share: 1 / 3,
} as const;

/** Where a tracer's streak is: its tail and its head, in metres along its line from the muzzle. */
export interface Streak {
  tail: number;
  head: number;
}

export interface TracerStreakParams {
  /** Metres from the muzzle to what it hit (or to its range). */
  length: number;
  /** Seconds since it was fired. */
  age: number;
  /** The shortest it is drawn, in metres: its weapon's `shot.length`. */
  least: number;
}

/**
 * Where a tracer's streak is drawn: its head runs from the muzzle to the hit in `TRACER_LOOK.run`,
 * its tail behind it by a third of the way, or by `least` if longer, and it ends in what was hit.
 * `null` once it has gone in, or for a shot that hit at the muzzle.
 */
export function tracerStreak({ length, age, least }: TracerStreakParams): Streak | null {
  const travelled = (length * age) / TRACER_LOOK.run;
  const head = Math.min(length, travelled);
  const tail = Math.max(0, travelled - Math.max(least, length * TRACER_LOOK.share));

  return tail < head ? { tail, head } : null;
}
