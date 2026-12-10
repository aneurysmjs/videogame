import type { Vec3 } from '@/modules/game/lib/level';

/**
 * The main character as the editor tunes it, and how her model is animated: walking, running or
 * backing up while she moves over the ground, standing while she doesn't, jumping in the air.
 * Pure: the engine (`engine/character.ts`) plays the clips this decides on.
 */

export interface CharacterTuning {
  /** How fast she runs, in m/s. The physics reads it every step. */
  speed: number;
  /** How tall the model is drawn, in metres. Only the look: her collider stays `PLAYER_SIZE`. */
  height: number;
  /** From this speed (m/s) she runs; below it she walks. */
  runFrom: number;
  /**
   * Ground one loop of the walk covers, in metres. Each moving clip plays faster or slower so
   * that, at any speed, her feet keep pace with the ground instead of skating over it.
   */
  stride: number;
  /** Ground one loop of the run covers, in metres. */
  runStride: number;
  /** Ground one loop of the walk backward covers, in metres. */
  backStride: number;
  /** Degrees the model is turned about its feet, for one exported facing another way. */
  turn: number;
}

export const CHARACTER_TUNING: CharacterTuning = {
  speed: 6,
  height: 1.8,
  runFrom: 3.5,
  stride: 1.4,
  runStride: 2.8,
  backStride: 1.2,
  turn: 0,
};

export const GAIT = {
  /** Slower than this over the ground (m/s) and she is standing, not walking. */
  walkingSpeed: 0.5,
  /**
   * Moving at least this much the opposite way to where she faces (as a share of her speed: 0.6
   * is within about 50° of straight back) and she walks backward.
   */
  backward: 0.6,
  /** A moving clip is never played slower or faster than this, however slow or fast she goes. */
  minRate: 0.25,
  maxRate: 3,
} as const;

/** How she moves over the ground, each with a clip of its own. */
export type Movement = 'walk' | 'run' | 'back';

/**
 * What the model should be doing. `moving`: how she moves over the ground (`null` standing), and
 * `rate` the playing rate of that clip (1 is as recorded, 0 holds still). In the air, `air` says
 * how far through the jump she is: 0 leaving the ground, 0.5 at the top, 1 back down at the
 * height she left (and below); `null` on the ground.
 */
export interface Gait {
  moving: Movement | null;
  rate: number;
  air: number | null;
}

/**
 * Walk, run, back up, stand or jump, from how the player moves. `facing` is where she faces
 * (radians, 0 is +z). `cycles` is how long one loop of each moving clip lasts, in seconds, `null`
 * for one the model doesn't have (no run: she walks faster; no walk backward: she walks).
 * `jumpSpeed` is how fast a jump leaves the ground: the way through the jump is read from the
 * vertical speed (all of it up, none, all of it down), so the animation is at its top when she
 * is, however high or long the jump. In the air she holds the stride she left the ground with;
 * down, she stands.
 */
export function gaitOf({
  velocity,
  facing,
  grounded,
  alive,
  cycles,
  tuning,
  jumpSpeed,
}: {
  velocity: Vec3;
  facing: number;
  grounded: boolean;
  alive: boolean;
  cycles: Record<Movement, number | null>;
  tuning: Pick<CharacterTuning, 'runFrom' | 'stride' | 'runStride' | 'backStride'>;
  jumpSpeed: number;
}): Gait {
  if (!alive) {
    return { moving: null, rate: 0, air: null };
  }

  const speed = Math.hypot(velocity.x, velocity.z);
  const ahead = velocity.x * Math.sin(facing) + velocity.z * Math.cos(facing);
  const moving: Movement | null =
    speed < GAIT.walkingSpeed
      ? null
      : ahead <= -GAIT.backward * speed && cycles.back !== null
        ? 'back'
        : speed >= tuning.runFrom && cycles.run !== null
          ? 'run'
          : 'walk';

  if (!grounded) {
    const air = Math.min(1, Math.max(0, (1 - velocity.y / jumpSpeed) / 2));
    return { moving, rate: 0, air };
  }

  if (moving === null) {
    return { moving: null, rate: 0, air: null };
  }

  const stride = { walk: tuning.stride, run: tuning.runStride, back: tuning.backStride }[moving];
  // Loops per second the ground asks for, over loops per second the clip plays at rate 1.
  const rate = (speed / stride) * (cycles[moving] ?? 1);

  return { moving, rate: Math.min(GAIT.maxRate, Math.max(GAIT.minRate, rate)), air: null };
}

/**
 * The moments in a jump clip, in seconds: when the feet leave the ground (`takeoff`, after any
 * crouch to spring from), when they meet it again (`landing`), and its end (`duration`).
 */
export interface JumpPhases {
  takeoff: number;
  landing: number;
  duration: number;
}

/**
 * Find a jump clip's takeoff and landing from how high its hips are over time (`heights` at
 * `times`): standing height is where it starts, the takeoff is the last moment at or below that
 * before the highest point, the landing the first one after. `null` if the hips never rise
 * clearly above standing height, which is no jump.
 */
export function jumpPhases({
  times,
  heights,
}: {
  times: readonly number[];
  heights: readonly number[];
}): JumpPhases | null {
  if (times.length < 3 || times.length !== heights.length) {
    return null;
  }

  const rest = heights[0];
  const peak = heights.indexOf(Math.max(...heights));

  if (heights[peak] - rest < Math.abs(rest) * 0.05) {
    return null;
  }

  let takeoff = 0;
  for (let index = 0; index < peak; index += 1) {
    if (heights[index] <= rest) {
      takeoff = index;
    }
  }

  let landing = times.length - 1;
  for (let index = times.length - 1; index > peak; index -= 1) {
    if (heights[index] <= rest) {
      landing = index;
    }
  }

  return { takeoff: times[takeoff], landing: times[landing], duration: times[times.length - 1] };
}

/**
 * Where to hold the jump clip: in the air, the part between takeoff and landing, as far through
 * as the jump is (`Gait.air`); back on the ground, the landing, `sinceLanding` seconds in.
 */
export function jumpTime({
  phases,
  air,
  sinceLanding,
}: {
  phases: JumpPhases;
  air: number | null;
  sinceLanding: number;
}): number {
  if (air !== null) {
    return phases.takeoff + (phases.landing - phases.takeoff) * air;
  }

  return Math.min(phases.duration, phases.landing + sinceLanding);
}

/**
 * Whether the jump clip should show (1) or give way to the ground's clips (0): all through the
 * air, and after landing until the clip ends, unless she lands `moving`, when the walk or run
 * takes over at once.
 */
export function jumpShows({
  phases,
  air,
  sinceLanding,
  moving,
}: {
  phases: JumpPhases;
  air: number | null;
  sinceLanding: number;
  moving: boolean;
}): 0 | 1 {
  if (air !== null) {
    return 1;
  }

  return !moving && phases.landing + sinceLanding < phases.duration ? 1 : 0;
}

/**
 * A looping clip kept on the spot. `values` is one coordinate of where its hips are at `times`:
 * what they travel from the first key to the last is taken out evenly along the clip, so it ends
 * where it began. A "Walk_Backward" recorded walking across the floor travels a stride every
 * loop, then jumps back to its start; the game moves her already. The sway within the stride
 * stays, and a clip recorded on the spot comes back as it was.
 */
export function stayInPlace({
  times,
  values,
}: {
  times: readonly number[];
  values: readonly number[];
}): number[] {
  const last = times.length - 1;
  const span = last > 0 ? times[last] - times[0] : 0;

  if (span <= 0) {
    return [...values];
  }

  const travel = values[last] - values[0];
  return values.map((value, key) => value - (travel * (times[key] - times[0])) / span);
}

/**
 * Which of `names` to use for a part (the walk, the idle…): the first name that matches the first
 * pattern, else the first that matches the second, and so on, so a plain "Walking" wins over
 * "Groovy_Walk" whatever order they come in. Its index, or `null` if nothing matches.
 */
export function pickClip(names: readonly string[], patterns: readonly RegExp[]): number | null {
  for (const pattern of patterns) {
    const index = names.findIndex((name) => pattern.test(name));
    if (index !== -1) {
      return index;
    }
  }

  return null;
}

/**
 * Ease `current` toward `target`, covering most of the gap in about `seconds`, whatever the frame
 * rate. Used to blend between standing and walking rather than snap.
 */
export function easeToward({
  current,
  target,
  frameTime,
  seconds,
}: {
  current: number;
  target: number;
  frameTime: number;
  seconds: number;
}): number {
  return target + (current - target) * Math.exp(-frameTime / seconds);
}

/** A clip's name as people read it: "Fall_Dead_from_Abdominal_Injury" → "Fall Dead from Abdominal Injury". */
export function clipLabel(name: string): string {
  return name.replaceAll('_', ' ').trim();
}
