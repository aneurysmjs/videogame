/**
 * The game's clock: how many fixed steps a frame runs, as a pure function of the frame's time,
 * how fast the game runs (`scale`), and whether it is paused with single steps asked for. The
 * loop in `createGame` keeps a `Clock` and calls `tick` once a frame; everything the rules do
 * happens in the steps it says to run, and what is drawn between steps is placed by `alpha`.
 *
 * Physics runs at a fixed 60 Hz whatever the display's refresh rate, so a jump is the same jump.
 * Slowed down, the steps come less often; they never get shorter, so a fight at quarter speed is
 * the very fight it is at full speed.
 */

/** Seconds of game time one step covers. */
export const STEP = 1 / 60;
/** After a stall (a background tab, a breakpoint) skip ahead rather than replay seconds of play. */
export const MAX_FRAME_TIME = 0.25;
/**
 * How fast the game can be made to run: stopped (0) to full speed (1). Never faster: a frame
 * never runs more steps than it would at full speed.
 */
export const TIME_SCALE = { min: 0, max: 1 } as const;
/** Time short of a step by less than this is a step: what adding up a slowed frame's time loses. */
const SLACK = STEP * 1e-6;

/** Where the clock is between frames. */
export interface Clock {
  /** Game time owed to the rules, in seconds: less than a step once a frame has run its steps. */
  owed: number;
  /** Steps asked for one at a time while paused (`stepOnce`), run at the next frame. */
  queued: number;
}

export const START_CLOCK: Clock = { owed: 0, queued: 0 };

export interface TickParams {
  /** Real seconds since the last frame. */
  frameTime: number;
  /** How fast the game runs: 1 is full speed, 0.25 a quarter (`TIME_SCALE`). */
  scale: number;
  paused: boolean;
}

/** What one frame does: the steps to run, and the time to draw by. */
export interface Tick {
  clock: Clock;
  /** Fixed steps to run this frame, one after another. */
  steps: number;
  /**
   * Game time this frame covers, in seconds: what moves with the game (its animations, the
   * pieces' glow, a muzzle flash). Slowed with it, nothing while paused, one step's worth for a
   * single step.
   */
  elapsed: number;
  /**
   * Real time this frame covers, for what answers the player rather than the game (the camera
   * following and turning): never slowed, nothing while paused.
   */
  real: number;
  /** How far between the last two steps to draw (0 to 1). */
  alpha: number;
}

/** `scale` within `TIME_SCALE`. */
export function clampScale(scale: number): number {
  return Math.min(TIME_SCALE.max, Math.max(TIME_SCALE.min, Number.isFinite(scale) ? scale : 1));
}

/**
 * One frame of the clock. Running, the frame's time (at most `MAX_FRAME_TIME`), times `scale`, is
 * owed to the rules and paid a step at a time. Paused, no time passes and nothing is owed: only
 * the steps asked for with `stepOnce` run, one step of game time each.
 */
export function tick(clock: Clock, { frameTime, scale, paused }: TickParams): Tick {
  if (paused) {
    return {
      clock: { owed: clock.owed, queued: 0 },
      steps: clock.queued,
      elapsed: clock.queued * STEP,
      real: 0,
      alpha: clock.owed / STEP,
    };
  }

  const real = Math.min(Math.max(frameTime, 0), MAX_FRAME_TIME);
  const elapsed = real * clampScale(scale);
  let owed = clock.owed + elapsed;
  let steps = 0;

  while (owed >= STEP - SLACK) {
    owed = Math.max(0, owed - STEP);
    steps += 1;
  }

  // A step asked for while running is dropped: the game is already stepping.
  return { clock: { owed, queued: 0 }, steps, elapsed, real, alpha: owed / STEP };
}

/**
 * A beat of slow motion (R7): how fast the game runs at its deepest, and for how long, as the
 * character's tuning has them (`beatSpeed`, `beatLength`).
 */
export interface BeatTuning {
  beatSpeed: number;
  beatLength: number;
}

/** How a beat goes: the share of its length it holds at its deepest, before easing back. */
export const BEAT = { hold: 0.4 } as const;

/**
 * How fast the game runs `beat` real seconds into a beat of slow motion, against the speed it is
 * set to (the clock's `scale` is multiplied by it): `beatSpeed` while it holds, then easing back
 * to full speed by its end. 1 past its end (`Infinity`: none going), or with none set.
 */
export function beatScale(beat: number, { beatSpeed, beatLength }: BeatTuning): number {
  if (!(beatLength > 0) || beat >= beatLength) {
    return 1;
  }

  const held = beatLength * BEAT.hold;
  const back = Math.min(1, Math.max(0, (beat - held) / (beatLength - held)));
  const eased = back * back * (3 - 2 * back);

  return beatSpeed + (1 - beatSpeed) * eased;
}

/** Ask for one more step, to run at the next frame while paused (running, it is dropped). */
export function stepOnce(clock: Clock): Clock {
  return { ...clock, queued: clock.queued + 1 };
}
