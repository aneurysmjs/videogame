import type { CharacterDefinition } from '@/modules/game/lib/content';
import type { Vec3 } from '@/modules/game/lib/level';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * The main character as the editor tunes it, and how her model is animated: walking, running or
 * backing up while she moves over the ground, standing while she doesn't, jumping in the air.
 * Pure: the engine (`engine/character.ts`) plays the clips this decides on.
 */

export interface CharacterTuning {
  /**
   * Her health, in points: what she has at the start and each time she comes back, and what she
   * heals up to (`lib/vitals.ts`). The same points as an enemy's and a weapon's damage.
   */
  health: number;
  /** How fast she runs, in m/s, while the run key (Shift) is held. The physics reads it every step. */
  speed: number;
  /** How fast she walks, in m/s: without the run key. Below `runFrom`, so her walk plays. */
  walkSpeed: number;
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
  /**
   * A beat of slow motion when her laser cuts an enemy down (R7, `beatScale` in `lib/clock.ts`):
   * how fast the game runs at its deepest (1: no beat), and how long it lasts, in real seconds.
   */
  beatSpeed: number;
  beatLength: number;
}

/**
 * Every character's settings, by her id (`CharacterDefinition.id`), all with the same rows
 * (`TUNING_FIELDS.characters`): a new character needs no new group.
 */
export type CharacterTunings = Record<string, CharacterTuning>;

/** The character played, and the tuning she is played with (a `GameSetup` is one). */
export interface CharacterTuningOfParams {
  tuning: Pick<Tuning, 'characters'>;
  character: Pick<CharacterDefinition, 'id' | 'tuning'>;
}

/**
 * The settings of the character played, as tuned now (`Tuning.characters`): her file's own where
 * the tuning has none for her. What the step reads her numbers from, and the HUD her health.
 */
export function characterTuningOf({ tuning, character }: CharacterTuningOfParams): CharacterTuning {
  return tuning.characters[character.id] ?? character.tuning;
}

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
  /**
   * How far through the jump her pose gets while her drones lift her (`liftedAir`; 0 is leaving
   * the ground, 0.5 the top). This early in a jump her legs are still straight under her: she
   * stands on the drones. Left to the jump itself they tuck up on the way, away from the drones
   * under her soles, and nothing seems to push her.
   */
  liftAir: 0.2,
} as const;

/** How she moves over the ground, each with a clip of its own. */
export type Movement = 'walk' | 'run' | 'back';

/** What plays on the ground, one at a time: a way of moving, or standing. */
export type GroundPart = Movement | 'idle';
export const GROUND_PARTS: readonly GroundPart[] = ['idle', 'walk', 'run', 'back'];

/** Every part a model's clips play: on the ground, in the air, going down, throwing a grenade. */
export type ClipPart = GroundPart | 'jump' | 'death' | 'throw';
export const CLIP_PARTS: readonly ClipPart[] = [...GROUND_PARTS, 'jump', 'death', 'throw'];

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

export interface GaitOfParams {
  velocity: Vec3;
  facing: number;
  grounded: boolean;
  alive: boolean;
  cycles: Record<Movement, number | null>;
  tuning: Pick<CharacterTuning, 'runFrom' | 'stride' | 'runStride' | 'backStride'>;
  jumpSpeed: number;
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
}: GaitOfParams): Gait {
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

export interface LiftedAirParams {
  /** How fast she is going up now. */
  rising: number;
  /** How fast the jump she is being lifted on left (`MOVEMENT.airJumpSpeed`). */
  liftSpeed: number;
}

/**
 * How far through the jump she is shown while her drones lift her, in place of `Gait.air`: from
 * 0 as they take her to `GAIT.liftAir` as she stops rising, so she stands on them all the way
 * up. The view lets her catch up with the jump once they let go.
 */
export function liftedAir({ rising, liftSpeed }: LiftedAirParams): number {
  return GAIT.liftAir * Math.min(1, Math.max(0, 1 - rising / liftSpeed));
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

export interface JumpPhasesParams {
  times: readonly number[];
  heights: readonly number[];
}

/**
 * Find a jump clip's takeoff and landing from how high its hips are over time (`heights` at
 * `times`): standing height is where it starts, the takeoff is the last moment at or below that
 * before the highest point, the landing the first one after. `null` if the hips never rise
 * clearly above standing height, which is no jump.
 */
export function jumpPhases({ times, heights }: JumpPhasesParams): JumpPhases | null {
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

export interface JumpTimeParams {
  phases: JumpPhases;
  air: number | null;
  sinceLanding: number;
}

/**
 * Where to hold the jump clip: in the air, the part between takeoff and landing, as far through
 * as the jump is (`Gait.air`); back on the ground, the landing, `sinceLanding` seconds in.
 */
export function jumpTime({ phases, air, sinceLanding }: JumpTimeParams): number {
  if (air !== null) {
    return phases.takeoff + (phases.landing - phases.takeoff) * air;
  }

  return Math.min(phases.duration, phases.landing + sinceLanding);
}

export interface JumpShowsParams extends JumpTimeParams {
  moving: boolean;
}

/**
 * Whether the jump clip should show (1) or give way to the ground's clips (0): all through the
 * air, and after landing until the clip ends, unless she lands `moving`, when the walk or run
 * takes over at once.
 */
export function jumpShows({ phases, air, sinceLanding, moving }: JumpShowsParams): 0 | 1 {
  if (air !== null) {
    return 1;
  }

  return !moving && phases.landing + sinceLanding < phases.duration ? 1 : 0;
}

export interface StayInPlaceParams {
  times: readonly number[];
  values: readonly number[];
}

/**
 * A looping clip kept on the spot. `values` is one coordinate of where its hips are at `times`:
 * what they travel from the first key to the last is taken out evenly along the clip, so it ends
 * where it began. A "Walk_Backward" recorded walking across the floor travels a stride every
 * loop, then jumps back to its start; the game moves her already. The sway within the stride
 * stays, and a clip recorded on the spot comes back as it was.
 */
export function stayInPlace({ times, values }: StayInPlaceParams): number[] {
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
 * How each part's clip is recognised by name, best first: a file of many clips (a Meshy "All
 * Added" download has Walking, Running, Groovy_Walk, Walk_Backward…) gives the plainest name the
 * part.
 */
const CLIP_NAMES: Record<ClipPart, readonly RegExp[]> = {
  walk: [/^walk(ing)?$/i, /^(?!.*back).*walk/i],
  run: [/^run(ning)?$/i, /run|jog|sprint/i],
  back: [/^walk_?backwards?$/i, /walk.*back|back.*walk/i],
  idle: [/^idle$/i, /idle/i, /breath/i],
  jump: [/^jump(ing)?$/i, /jump|leap/i],
  death: [/^dead$/i, /^death$/i, /dead|death|dying/i],
  throw: [/^throw(ing)?$/i, /throw|toss/i],
};

/**
 * A clip made with the weapon up says so in its name, as a word of its own: `Run_and_Shoot`,
 * `Walk_Backward_While_Shooting_inplace`.
 */
const WEAPON_UP = /(^|[^a-z])(shoot(ing)?|aim(ing)?|fir(e|ing)|gun|rifle)([^a-z]|$)/i;

/**
 * A character's clips, each under what it was made for: a part, with the weapon down (`down`) or,
 * on the ground, with it up (`up`).
 */
export interface ClipSlots<Clip> {
  down: Partial<Record<ClipPart, Clip>>;
  up: Partial<Record<GroundPart, Clip>>;
}

/**
 * Sort a model's own clips by their names. A part takes the plainest name among the clips made
 * with the weapon down (`Running` for the run, not `Run_and_Shoot`), and on the ground again
 * among those made with it up. A jump, a death or a throw made weapon up will do when there is no other.
 */
export function sortClips<Clip extends { name: string }>(clips: readonly Clip[]): ClipSlots<Clip> {
  const up = clips.filter((clip) => WEAPON_UP.test(clip.name));
  const down = clips.filter((clip) => !WEAPON_UP.test(clip.name));
  const among = (candidates: readonly Clip[], part: ClipPart): Clip | undefined => {
    const found = pickClip(
      candidates.map((clip) => clip.name),
      CLIP_NAMES[part],
    );

    return found === null ? undefined : candidates[found];
  };
  /** Only the parts there is a clip for. */
  const found = <Part extends ClipPart>(
    parts: readonly Part[],
    clipFor: (part: Part) => Clip | undefined,
  ) =>
    Object.fromEntries(
      parts.flatMap((part) => {
        const clip = clipFor(part);

        return clip === undefined ? [] : [[part, clip]];
      }),
    ) as Partial<Record<Part, Clip>>;

  return {
    down: {
      ...found(GROUND_PARTS, (part) => among(down, part)),
      ...found(['jump', 'death', 'throw'], (part) => among(down, part) ?? among(up, part)),
    },
    up: found(GROUND_PARTS, (part) => among(up, part)),
  };
}

/** What marks a clip in a file of its own as made with the weapon up: `aim-run.glb`. */
const AIM_PREFIX = 'aim-';

/**
 * The names a clip in a file of its own can have, without the `.glb`: the file's name says what
 * its clip is for. Each part (`run`), and each part on the ground again with the weapon up
 * (`aim-run`).
 */
export const CLIP_FILES: readonly string[] = [
  ...CLIP_PARTS,
  ...GROUND_PARTS.map((part) => `${AIM_PREFIX}${part}`),
];

/** What a clip in a file of its own is for: a part, and whether it is made with the weapon up. */
export interface ClipFileUse {
  part: ClipPart;
  up: boolean;
}

/** What the clip in a file called `name` is for, or `null` for a name the game plays nothing by. */
export function clipFileUse(name: string): ClipFileUse | null {
  const lower = name.toLowerCase();
  const up = lower.startsWith(AIM_PREFIX);
  const part = (up ? lower.slice(AIM_PREFIX.length) : lower) as ClipPart;
  const parts: readonly ClipPart[] = up ? GROUND_PARTS : CLIP_PARTS;

  return parts.includes(part) ? { part, up } : null;
}

/** Sort clips that came in files of their own (file name → clip) by what each file's name says. */
export function slotClips<Clip>(files: Readonly<Record<string, Clip>>): ClipSlots<Clip> {
  const slots: ClipSlots<Clip> = { down: {}, up: {} };

  for (const [name, clip] of Object.entries(files)) {
    const use = clipFileUse(name);

    if (use?.up) {
      slots.up[use.part as GroundPart] = clip;
    } else if (use) {
      slots.down[use.part] = clip;
    }
  }

  return slots;
}

/**
 * Which of a model's own clips plays what, by its name: keyed as the clips in files of their own
 * are (`walk`, `aim-run`: `CLIP_FILES`). A definition's `clips`: written by `pnpm asset:add` from
 * the names it finds (`mapClips`), and changed by hand where it guessed wrong.
 */
export type ClipMap = Partial<Record<string, string>>;

/** What the name patterns make of a model's clips (`sortClips`), as a `ClipMap`. */
export function mapClips(names: readonly string[]): ClipMap {
  const { down, up } = sortClips(names.map((name) => ({ name })));

  return Object.fromEntries([
    ...CLIP_PARTS.flatMap((part) => (down[part] ? [[part, down[part].name]] : [])),
    ...GROUND_PARTS.flatMap((part) => (up[part] ? [[`${AIM_PREFIX}${part}`, up[part].name]] : [])),
  ]);
}

/**
 * A model's own clips as `map` names them, under the names of the clips in files of their own
 * (`walk` → the clip called `Walking`), for `slotClips`. A name that is no clip of the model is
 * left out.
 */
export function namedClips<Clip extends { name: string }>(
  clips: readonly Clip[],
  map: ClipMap,
): Record<string, Clip> {
  return Object.fromEntries(
    Object.entries(map).flatMap(([slot, name]) => {
      const clip = clips.find((candidate) => candidate.name === name);

      return clip ? [[slot, clip]] : [];
    }),
  );
}

/** Which clip plays what. */
export interface Casting<Clip> {
  /** The clip for each part, `null` for one the character has none for. */
  parts: Record<ClipPart, Clip | null>;
  /**
   * On the ground with the weapon up: the clip made for that, where the character has one beside
   * the part's own. `null`: the part's own clip plays, weapon up or not.
   */
  aimed: Record<GroundPart, Clip | null>;
}

/**
 * Give each part its clip. A part takes the clip made with the weapon down when there is one, and
 * the one made with it up otherwise (a walk backward made shooting is still a walk backward);
 * where there are both, the second plays while the weapon is up.
 */
export function castClips<Clip>({ down, up }: ClipSlots<Clip>): Casting<Clip> {
  const raised: Partial<Record<ClipPart, Clip>> = up;
  const parts = Object.fromEntries(
    CLIP_PARTS.map((part) => [part, down[part] ?? raised[part] ?? null]),
  ) as Casting<Clip>['parts'];
  const aimed = Object.fromEntries(
    GROUND_PARTS.map((part) => [part, down[part] === undefined ? null : (up[part] ?? null)]),
  ) as Casting<Clip>['aimed'];

  return { parts, aimed };
}

export interface EaseTowardParams {
  current: number;
  target: number;
  frameTime: number;
  seconds: number;
}

/**
 * Ease `current` toward `target`, covering most of the gap in about `seconds`, whatever the frame
 * rate. Used to blend between standing and walking rather than snap.
 */
export function easeToward({ current, target, frameTime, seconds }: EaseTowardParams): number {
  return target + (current - target) * Math.exp(-frameTime / seconds);
}

/**
 * A blend's weight this near where it is easing to is there (`blendToward`): a clip showing a
 * ten-thousandth moves a hand a twentieth of a millimetre, a hundredth of a pixel from 3 m.
 */
export const SETTLED = 1e-4;

/**
 * Ease a blend's weight toward `target` as `easeToward` does, and put it there once it is within
 * `SETTLED` of it. Eased alone, a weight only ever nears where it is going, and a clip with any
 * weight at all is worked out in full, every track of it: each clip a character had played went
 * on costing a frame what the one showing does, for two minutes after it stopped showing.
 */
export function blendToward(params: EaseTowardParams): number {
  const eased = easeToward(params);

  return Math.abs(eased - params.target) < SETTLED ? params.target : eased;
}

/** A clip's name as people read it: "Fall_Dead_from_Abdominal_Injury" → "Fall Dead from Abdominal Injury". */
export function clipLabel(name: string): string {
  return name.replaceAll('_', ' ').trim();
}
