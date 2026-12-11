import type { EnemyTuning } from '@/modules/game/lib/enemies';
import type { AnimationSound, EnemyTypeSounds } from '@/modules/game/lib/enemySounds';
import type { Tuning } from '@/modules/game/lib/tuning';

/**
 * The numbers rule tests play with: the game's tuning as it was when they were written, frozen.
 *
 * The shipped defaults (`DEFAULT_TUNING` and the tables it gathers) are for playing, and the
 * editor exists to change them. A test about how enemies take cover that read them would fail
 * when the game is retuned, which says nothing true about the rule. So a rule test takes its
 * numbers from here, and only tests about the defaults themselves (the schema, saved settings,
 * the editor) read the shipped ones.
 *
 * Change a value here only to change what a test exercises, never to follow the game.
 */

/** The first type, the soldier. */
const SOLDIER: EnemyTuning = {
  share: 1,
  maxHealth: 3,
  respawnDelay: 5,
  patrolSpeed: 2.2,
  chaseSpeed: 3.6,
  strafeSpeed: 2.6,
  sightRange: 22,
  fireInterval: 1.8,
  windup: 0.5,
  volleyGap: 0.5,
  boltSpeed: 18,
  boltDamage: 10,
  aimLead: 0.9,
  height: 1.6,
  runFrom: 3,
  stride: 1.4,
  runStride: 2.8,
  turn: 0,
};

/** The second type, the runner: quicker, frailer, hurting half as much. */
const RUNNER: EnemyTuning = {
  share: 1,
  maxHealth: 2,
  respawnDelay: 4,
  patrolSpeed: 2.6,
  chaseSpeed: 4.4,
  strafeSpeed: 3.4,
  sightRange: 24,
  fireInterval: 1.5,
  windup: 0.45,
  volleyGap: 0.4,
  boltSpeed: 22,
  boltDamage: 5,
  aimLead: 0.9,
  height: 1.75,
  runFrom: 3.4,
  stride: 1.4,
  runStride: 2.8,
  turn: 0,
};

const SILENT: AnimationSound = { file: '', volume: 0.6 };

const NO_ANIMATION_SOUNDS: EnemyTypeSounds['animations'] = {
  idle: SILENT,
  walk: SILENT,
  run: SILENT,
  back: SILENT,
  death: SILENT,
};

export const TEST_TUNING: Tuning = {
  character: {
    speed: 6,
    height: 1.8,
    runFrom: 3.5,
    stride: 1.4,
    runStride: 2.8,
    backStride: 1.2,
    turn: 0,
  },
  drones: {
    count: 4,
    orbitSpeed: 1,
    orbitSize: 1,
    range: 11,
    fireInterval: 2.4,
    volleyGap: 0.6,
  },
  enemies: { enemyType1: SOLDIER, enemyType2: RUNNER },
  enemySounds: {
    enemyType1: { animations: NO_ANIMATION_SOUNDS, behaviours: [] },
    enemyType2: {
      animations: NO_ANIMATION_SOUNDS,
      behaviours: [
        { file: 'enemy-type-2_voice-1.mp3', when: 'always', min: 20, max: 45, volume: 0.6 },
      ],
    },
  },
};
