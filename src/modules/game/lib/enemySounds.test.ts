import { describe, expect, it } from 'vitest';
import {
  createEnemies,
  createEnemyWorld,
  type Enemy,
  type EnemyMood,
} from '@/modules/game/lib/enemies';
import {
  type AnimationPart,
  type BehaviourSound,
  type EnemySoundCue,
  type EnemySounds,
  type EnemySoundTrack,
  stepEnemySounds,
} from '@/modules/game/lib/enemySounds';
import { TEST_TUNING, TEST_ROSTER } from '@/modules/game/lib/fixtures';
import type { Level } from '@/modules/game/lib/level';
import { ZERO } from '@/modules/game/lib/vec3';

const TUNINGS = TEST_TUNING.enemies;
const SOLDIER = TUNINGS.enemyType1;
const SOUNDS = TEST_TUNING.enemySounds;

const DT = 1 / 60;

const level: Level = {
  halfExtent: 30,
  spawn: { x: 0, y: 0, z: -20 },
  blocks: [],
  enemies: [
    {
      patrol: [
        { x: 0, y: 0, z: 0 },
        { x: 0, y: 0, z: 10 },
      ],
    },
  ],
};
/** One enemy of the first type, standing at the origin facing +z. */
const [START] = createEnemies(createEnemyWorld(level, TEST_ROSTER, 0)).map((enemy): Enemy => ({
  ...enemy,
  type: 'enemyType1',
  facing: 0,
}));

interface SoundsWithParams {
  parts?: AnimationPart[];
  behaviours?: BehaviourSound[];
}

/** Type 1 with a sound for `part` (`<part>.wav`), and the behaviour sounds given. */
function soundsWith({ parts = [], behaviours = [] }: SoundsWithParams): EnemySounds {
  const animations = { ...SOUNDS.enemyType1.animations };
  for (const part of parts) {
    animations[part] = { file: `${part}.wav`, volume: 0.5 };
  }

  return { ...SOUNDS, enemyType1: { animations, behaviours } };
}

interface ListenParams {
  seconds: number;
  sounds: EnemySounds;
  at: (time: number) => Enemy;
  seed?: number;
}

/** A cue, and when it came (seconds from the start). */
interface HeardCue extends EnemySoundCue {
  time: number;
}

/**
 * Step the sounds of one enemy for `seconds`, as `at(time)` has it each step, and gather the
 * cues, each with when it came.
 */
function listen({ seconds, sounds, at, seed = 1 }: ListenParams): HeardCue[] {
  let tracks: EnemySoundTrack[] = [];
  let before = [at(0)];
  const heard: HeardCue[] = [];

  for (let step = 1; step <= Math.round(seconds / DT); step++) {
    const time = step * DT;
    const after = [at(time)];
    const result = stepEnemySounds(tracks, {
      before,
      after,
      tuning: TUNINGS,
      sounds,
      seed,
      dt: DT,
    });
    tracks = result.tracks;
    heard.push(...result.cues.map((cue) => ({ ...cue, time })));
    before = after;
  }

  return heard;
}

/** The enemy walking along +z at `speed` from the start, after `wait` seconds standing still. */
const walking =
  (speed: number, wait = 0) =>
  (time: number): Enemy => ({
    ...START,
    position: { x: 0, y: 0, z: Math.max(0, time - wait) * speed },
  });

const standing = (mood: EnemyMood) => (): Enemy => ({ ...START, mood });

describe('animation sounds', () => {
  it('plays no step while a blast has it off its feet: it keeps the animation it had', () => {
    /** Standing, then sliding back 2.4 m from 0.5 s on, thrown by a blast or (not) walking. */
    const slid =
      (thrown: boolean) =>
      (time: number): Enemy => {
        const t = time - 0.5;
        return {
          ...START,
          position: { x: 0, y: 0, z: -6 * Math.min(Math.max(t, 0), 0.4) },
          thrown: thrown && t > 0 && t < 0.45 ? { x: 0, y: 0, z: -6 } : ZERO,
        };
      };
    const sounds = soundsWith({ parts: ['idle', 'walk', 'run', 'back'] });

    expect(listen({ seconds: 1.5, sounds, at: slid(false) }).map(({ file }) => file)).toContain(
      'back.wav',
    );
    expect(listen({ seconds: 1.5, sounds, at: slid(true) })).toEqual([]);
  });

  it('plays as an animation starts, and each time a walk comes round', () => {
    const heard = listen({
      seconds: 10.5,
      sounds: soundsWith({ parts: ['walk'] }),
      at: walking(2, 0.5),
    });

    // Starting to walk, then once a stride's loop: 20 m over 1.4 m strides.
    expect(heard[0]).toMatchObject({ file: 'walk.wav', volume: 0.5 });
    expect(heard[0].time).toBeCloseTo(0.5 + DT, 5);
    expect(heard).toHaveLength(1 + Math.floor((2 * 10) / SOLDIER.stride));
  });

  it('keeps pace with a run by its own stride', () => {
    const heard = listen({
      seconds: 10.5,
      sounds: soundsWith({ parts: ['run'] }),
      at: walking(4, 0.5),
    });

    expect(heard.every((cue) => cue.file === 'run.wav')).toBe(true);
    expect(heard).toHaveLength(1 + Math.floor((4 * 10) / SOLDIER.runStride));
  });

  it('plays a standing animation once, as it starts', () => {
    // Walks for a second, then stands for five.
    const heard = listen({
      seconds: 6,
      sounds: soundsWith({ parts: ['idle'] }),
      at: (time) => walking(2)(Math.min(time, 1)),
    });

    expect(heard.map((cue) => cue.file)).toEqual(['idle.wav']);
    expect(heard[0].time).toBeCloseTo(1 + DT, 5);
  });

  it('plays the death as it falls, once', () => {
    const heard = listen({
      seconds: 4,
      sounds: soundsWith({ parts: ['death', 'idle'] }),
      at: (time) => ({ ...START, downFor: time >= 1 ? time - 1 : null }),
    });

    expect(heard.map((cue) => cue.file)).toEqual(['death.wav']);
  });

  it('starts quietly, and plays nothing for an animation without a sound', () => {
    expect(
      listen({ seconds: 2, sounds: soundsWith({ parts: ['idle'] }), at: standing('patrol') }),
    ).toEqual([]);
    expect(listen({ seconds: 10, sounds: soundsWith({}), at: walking(2, 0.5) })).toEqual([]);
  });
});

describe('behaviour sounds', () => {
  const voice: BehaviourSound = {
    file: 'voice.mp3',
    when: 'always',
    min: 20,
    max: 45,
    volume: 0.6,
  };

  it('plays now and then, every min to max seconds', () => {
    const heard = listen({
      seconds: 400,
      sounds: soundsWith({ behaviours: [voice] }),
      at: standing('patrol'),
    });
    const times = heard.map((cue) => cue.time);

    expect(times.length).toBeGreaterThanOrEqual(Math.floor(400 / voice.max));
    expect(times.length).toBeLessThanOrEqual(Math.ceil(400 / voice.min));
    expect(times[0]).toBeLessThanOrEqual(voice.max);
    for (const [k, time] of times.slice(1).entries()) {
      expect(time - times[k]).toBeGreaterThanOrEqual(voice.min - DT);
      expect(time - times[k]).toBeLessThanOrEqual(voice.max + DT);
    }
    expect(heard[0]).toMatchObject({ file: 'voice.mp3', volume: 0.6 });
  });

  it('gaps differ from game to game, and the same game is the same', () => {
    const sounds = soundsWith({ behaviours: [voice] });
    const times = (seed: number) =>
      listen({ seconds: 200, sounds, at: standing('patrol'), seed }).map((cue) => cue.time);

    expect(times(1)).toEqual(times(1));
    expect(times(1)).not.toEqual(times(2));
  });

  it('only counts the time spent doing what it is for', () => {
    const fighting = { ...voice, when: 'chase' as const };
    const sounds = soundsWith({ behaviours: [fighting] });

    expect(listen({ seconds: 200, sounds, at: standing('patrol') })).toEqual([]);
    // Patrolling for 100 s, then fighting: the first comes within `max` of the fight starting.
    const heard = listen({
      seconds: 200,
      sounds,
      at: (time) => standing(time < 100 ? 'patrol' : 'chase')(),
    });
    expect(heard.length).toBeGreaterThan(0);
    expect(heard[0].time).toBeGreaterThan(100);
    expect(heard[0].time).toBeLessThanOrEqual(100 + fighting.max);
  });

  it('says nothing while down', () => {
    const heard = listen({
      seconds: 200,
      sounds: soundsWith({ behaviours: [{ ...voice, min: 1, max: 2 }] }),
      at: (time) => ({ ...START, downFor: time >= 1 ? time - 1 : null }),
    });

    expect(heard.every((cue) => cue.time < 1)).toBe(true);
  });

  it('applies a shorter interval at once', () => {
    let tracks: EnemySoundTrack[] = [];
    const step = (sound: BehaviourSound) => {
      const result = stepEnemySounds(tracks, {
        before: [START],
        after: [START],
        tuning: TUNINGS,
        sounds: soundsWith({ behaviours: [sound] }),
        seed: 1,
        dt: DT,
      });
      tracks = result.tracks;
      return result.cues;
    };

    step({ ...voice, min: 100, max: 120 });
    expect(tracks[0].waits[0]).toBeGreaterThan(99);

    step({ ...voice, min: 2, max: 3 });
    expect(tracks[0].waits[0]).toBeLessThanOrEqual(3);
  });

  it('starts afresh when the enemy comes back, quietly', () => {
    const sounds = soundsWith({ parts: ['idle'], behaviours: [voice] });
    const first = stepEnemySounds([], {
      before: [START],
      after: [START],
      tuning: TUNINGS,
      sounds,
      seed: 1,
      dt: DT,
    });
    const back = { ...START, lives: 1 };
    const again = stepEnemySounds(first.tracks, {
      before: [START],
      after: [back],
      tuning: TUNINGS,
      sounds,
      seed: 1,
      dt: DT,
    });

    expect(again.cues).toEqual([]);
    expect(again.tracks[0].lives).toBe(1);
    expect(again.tracks[0].waits[0]).not.toBeCloseTo(first.tracks[0].waits[0], 3);
  });

  it('gives type 2 its voice by default, now and then', () => {
    const runner: Enemy = { ...START, type: 'enemyType2' };
    const heard = listen({ seconds: 200, sounds: SOUNDS, at: () => runner });

    expect(heard.length).toBeGreaterThan(2);
    expect(new Set(heard.map((cue) => cue.file))).toEqual(new Set(['enemy-type-2_voice-1.mp3']));
    expect(listen({ seconds: 200, sounds: SOUNDS, at: standing('patrol') })).toEqual([]);
  });
});
