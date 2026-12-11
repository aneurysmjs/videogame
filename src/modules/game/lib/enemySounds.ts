import { gaitOf } from '@/modules/game/lib/character';
import type {
  Enemy,
  EnemyMood,
  EnemyTuning,
  EnemyTunings,
  EnemyType,
} from '@/modules/game/lib/enemies';
import { chance } from '@/modules/game/lib/hash';
import type { Vec3 } from '@/modules/game/lib/level';

/**
 * The sounds each type of enemy makes, as the editor sets them, and when they play: pure, so
 * the engine only plays what this says, where it says. Two kinds:
 * - **animation sounds**: one per animation an enemy plays (idle, walk, run, walk backward,
 *   death). It plays as the animation starts, and the walk, run and walk backward again each time
 *   they come round (a loop of the walk covers the type's stride, as the clip is played at), so
 *   a footstep keeps pace with the feet.
 * - **behaviour sounds**: any number per type, each with when it may play (any time, or only
 *   patrolling, searching or fighting) and how often (every `min` to `max` seconds of that). The
 *   gaps look random, but come from the game's seed (`lib/hash.ts`), so a game can be replayed.
 *
 * Sounds are files in `assets/sounds/`, by name (`enemy-type-2_voice-1.mp3`); an empty name is no
 * sound. Nothing plays for an enemy that is down, but its death sound as it falls.
 */

/** The animations an enemy plays, in the order the editor lists them. */
export const ANIMATION_PARTS = ['idle', 'walk', 'run', 'back', 'death'] as const;

export type AnimationPart = (typeof ANIMATION_PARTS)[number];

/** When a behaviour sound may play: any time it is up, or only in that mood. */
export const BEHAVIOURS = ['always', 'patrol', 'search', 'chase'] as const satisfies readonly (
  | 'always'
  | EnemyMood
)[];

export type Behaviour = (typeof BEHAVIOURS)[number];

export interface AnimationSound {
  /** The file in `assets/sounds/`, or `''` for none. */
  file: string;
  /** 0 silent, 1 the recording as it is, up close. */
  volume: number;
}

export interface BehaviourSound {
  file: string;
  when: Behaviour;
  /** Seconds between two plays, at least and at most, counting only time spent `when`. */
  min: number;
  max: number;
  volume: number;
}

export interface EnemyTypeSounds {
  animations: Record<AnimationPart, AnimationSound>;
  behaviours: BehaviourSound[];
}

/** Each type of enemy's sounds. Defaults: `ENEMY_SOUNDS`. */
export type EnemySounds = Record<EnemyType, EnemyTypeSounds>;

/** What the editor allows, and what it adds. */
export const SOUND_LIMITS = {
  volume: { min: 0, max: 1, step: 0.05 },
  /** Seconds, for a behaviour sound's interval. */
  every: { min: 1, max: 120, step: 1 },
  /** Behaviour sounds one type can have. */
  behaviours: 8,
} as const;

/** A behaviour sound as the editor adds it, before a file is picked. */
export const NEW_BEHAVIOUR: BehaviourSound = {
  file: '',
  when: 'always',
  min: 20,
  max: 45,
  volume: 0.6,
};

const NO_ANIMATION_SOUNDS = Object.fromEntries(
  ANIMATION_PARTS.map((part) => [part, { file: '', volume: 0.6 }]),
) as Record<AnimationPart, AnimationSound>;

export const ENEMY_SOUNDS: EnemySounds = {
  enemyType1: { animations: NO_ANIMATION_SOUNDS, behaviours: [] },
  // The runner says something now and then: rarely, so a voice is an event, not chatter.
  enemyType2: {
    animations: NO_ANIMATION_SOUNDS,
    behaviours: [{ ...NEW_BEHAVIOUR, file: 'enemy-type-2_voice-1.mp3' }],
  },
};

/** Where one enemy is in its sounds: kept from one step to the next. */
export interface EnemySoundTrack {
  /** The life it is for: an enemy that comes back starts afresh. */
  lives: number;
  /** The animation it plays, and how far round its loop it is (0 to 1). */
  part: AnimationPart | null;
  loop: number;
  /** For each behaviour sound: seconds of that behaviour until it plays, and how often it has. */
  waits: number[];
  counts: number[];
}

/** A sound to play now: which file, how loud up close, and where. */
export interface EnemySoundCue {
  file: string;
  volume: number;
  at: Vec3;
}

interface GapOfParams {
  seed: number;
  enemy: Enemy;
  index: number;
  count: number;
}

/** Seconds until behaviour sound `index` plays for the `count + 1`th time: within its interval. */
function gapOf(sound: BehaviourSound, { seed, enemy, index, count }: GapOfParams): number {
  // The last number keeps these rolls apart from the type's (`rollType`), which uses three.
  const roll = chance([seed, enemy.id, enemy.lives, index, count, 0x736e64]);

  return sound.min + (sound.max - sound.min) * roll;
}

interface PartOfParams {
  after: Enemy;
  tuning: EnemyTuning;
  dt: number;
}

/** The animation an enemy plays, and how fast it goes over the floor (m/s). */
interface EnemyPart {
  part: AnimationPart;
  speed: number;
}

/**
 * The animation an enemy plays this step, and how fast it goes over the floor: the same choice
 * the view makes (`gaitOf`, from how far it moved in the step), so a sound goes with its clip.
 */
function partOf(before: Enemy | undefined, { after, tuning, dt }: PartOfParams): EnemyPart {
  if (after.downFor !== null) {
    return { part: 'death', speed: 0 };
  }

  // Coming back is a jump to the start of its patrol, not a walk.
  const walked = before !== undefined && before.downFor === null && before.lives === after.lives;
  const velocity = walked
    ? {
        x: (after.position.x - before.position.x) / dt,
        y: 0,
        z: (after.position.z - before.position.z) / dt,
      }
    : { x: 0, y: 0, z: 0 };
  const gait = gaitOf({
    velocity,
    facing: after.facing,
    grounded: true,
    alive: true,
    cycles: { walk: 1, run: 1, back: 1 },
    // Backing off is the walk played backward (or a walk backward as long): the walk's stride.
    tuning: { ...tuning, backStride: tuning.stride },
    jumpSpeed: 1,
  });

  return { part: gait.moving ?? 'idle', speed: Math.hypot(velocity.x, velocity.z) };
}

interface LoopsPerSecondParams {
  speed: number;
  tuning: EnemyTuning;
}

/** Loops a second of a looping animation at `speed`: one loop covers its stride. */
function loopsPerSecond(part: AnimationPart, { speed, tuning }: LoopsPerSecondParams) {
  if (part === 'walk' || part === 'back') {
    return speed / tuning.stride;
  }

  return part === 'run' ? speed / tuning.runStride : 0;
}

export interface StepEnemySoundsParams {
  before: readonly Enemy[];
  after: readonly Enemy[];
  tuning: EnemyTunings;
  sounds: EnemySounds;
  seed: number;
  dt: number;
}

/** Where each enemy now is in its sounds, and the sounds to play now. */
export interface EnemySoundsStep {
  tracks: EnemySoundTrack[];
  cues: EnemySoundCue[];
}

/**
 * One fixed step of the enemies' sounds: `before` and `after` are the enemies a step apart (the
 * same enemies, in the same order), `tuning` how each type walks and `sounds` what each type
 * plays. Returns where each enemy now is in its sounds, and the sounds to play now.
 *
 * An enemy seen for the first time, or back from a respawn, starts quietly: the game starting
 * doesn't set every enemy off at once.
 */
export function stepEnemySounds(
  tracks: readonly EnemySoundTrack[],
  { before, after, tuning, sounds, seed, dt }: StepEnemySoundsParams,
): EnemySoundsStep {
  const cues: EnemySoundCue[] = [];
  const cue = (sound: AnimationSound, at: Vec3) => {
    if (sound.file !== '' && sound.volume > 0) {
      cues.push({ file: sound.file, volume: sound.volume, at });
    }
  };

  const next = after.map((enemy, index): EnemySoundTrack => {
    const own = sounds[enemy.type];
    const ownTuning = tuning[enemy.type];
    const kept = tracks[index];
    const fresh = kept === undefined || kept.lives !== enemy.lives;
    const { part, speed } = partOf(before[index], { after: enemy, tuning: ownTuning, dt });

    // The animation's sound: as it starts, and each time a looping one comes round.
    let loop = fresh || part !== kept.part ? 0 : kept.loop;
    if (!fresh && part !== kept.part) {
      cue(own.animations[part], enemy.position);
    }
    loop += loopsPerSecond(part, { speed, tuning: ownTuning }) * dt;
    while (loop >= 1) {
      loop -= 1;
      cue(own.animations[part], enemy.position);
    }

    // Its behaviour sounds, while it is up and doing what each is for.
    const waits: number[] = [];
    const counts: number[] = [];
    for (const [k, sound] of own.behaviours.entries()) {
      let count = fresh ? 0 : (kept.counts[k] ?? 0);
      // A shorter interval than it was waiting out applies at once.
      let wait = Math.min(
        fresh || kept.waits[k] === undefined
          ? gapOf(sound, { seed, enemy, index: k, count })
          : kept.waits[k],
        sound.max,
      );

      if (enemy.downFor === null && (sound.when === 'always' || sound.when === enemy.mood)) {
        wait -= dt;
        if (wait <= 0) {
          cue(sound, enemy.position);
          count += 1;
          wait = gapOf(sound, { seed, enemy, index: k, count });
        }
      }

      waits.push(wait);
      counts.push(count);
    }

    return { lives: enemy.lives, part, loop, waits, counts };
  });

  return { tracks: next, cues };
}
