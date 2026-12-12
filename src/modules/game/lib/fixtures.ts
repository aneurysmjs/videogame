import type {
  Content,
  EnemyDefinition,
  LevelDefinition,
  PlayerDefinition,
  PropDefinition,
} from '@/modules/game/lib/content';
import type { EnemyKind, EnemyTuning, Roster } from '@/modules/game/lib/enemies';
import type { AnimationSound, EnemyTypeSounds } from '@/modules/game/lib/enemySounds';
import { at, block, cover, type Level, pillar } from '@/modules/game/lib/level';
import type { NamedSounds } from '@/modules/game/lib/sound';
import type { Tuning } from '@/modules/game/lib/tuning';
import type { Hold } from '@/modules/game/lib/weapon';

/**
 * The numbers rule tests play with: the game's tuning as it was when they were written, frozen.
 *
 * The shipped defaults (`DEFAULT_TUNING`, gathered from `content/`) are for playing, and the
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

/** Where the enemies hold their weapons: both types the same, at their eye. */
export const TEST_HOLD: Hold = { side: 0.14, height: 1.2, forward: 0.02, length: 0.56 };

/** Where the player holds hers. */
export const TEST_PLAYER_HOLD: Hold = { side: 0.17, height: 1.3, forward: 0.06, length: 0.5 };

/** The two types of enemy as the rules take them (`EnemyWorld.roster`), in order. */
export const TEST_ROSTER: Roster = [
  { id: 'enemyType1', tuning: SOLDIER, hold: TEST_HOLD },
  { id: 'enemyType2', tuning: RUNNER, hold: TEST_HOLD },
];

/** Every type tuned the same: so which type an enemy is changes nothing but its look. */
export function everyKind(tuning: EnemyTuning, roster: Roster = TEST_ROSTER): EnemyKind[] {
  return roster.map((kind) => ({ ...kind, tuning }));
}

/** The named sounds' recordings and volumes. */
export const TEST_SOUNDS: NamedSounds = {
  playerShot: { file: 'player-shot.wav', volume: 0.35, variation: 0.04 },
  droneShot: { file: 'drone-shot.wav', volume: 0.3, variation: 0.05 },
  enemyShot: { file: 'enemy-shot.wav', volume: 0.55, variation: 0.05 },
  enemyDown: { file: 'enemy-down.wav', volume: 0.45, variation: 0.08 },
  playerDown: { file: 'player-down.wav', volume: 0.8, variation: 0 },
  jump: { file: 'jump.wav', volume: 0.25, variation: 0.06 },
  laserOn: { file: 'laser-on.wav', volume: 0.5, variation: 0.03 },
  laserOff: { file: 'laser-off.wav', volume: 0.45, variation: 0.03 },
  laserCut: { file: 'laser-cut.wav', volume: 0.5, variation: 0.12 },
};

/** What a test says of a type of enemy: who it is, and anything that differs from the soldier. */
interface TestEnemyParams extends Partial<EnemyDefinition> {
  id: string;
  label: string;
  order: number;
  model: string;
  tuning: EnemyTuning;
}

/** A type of enemy as a test defines it: the soldier's look, under another id. */
function testEnemy(definition: TestEnemyParams): EnemyDefinition {
  return {
    notes: '',
    hold: TEST_HOLD,
    weapon: { body: '#4a4d57', accent: '#ff5a3c', bulk: 1.3, grip: 0.16, support: 0.36 },
    bolt: { color: '#ff5a3c', impactColor: '#ffb199', width: 0.2, length: 0.55, impactSize: 0.35 },
    standIn: { body: '#d94c4c', head: '#a8323a' },
    sounds: { animations: NO_ANIMATION_SOUNDS, behaviours: [] },
    ...definition,
  };
}

/**
 * A third type of enemy, made of nothing but this file: slow, hard to take down, hurting a lot.
 * Tests use it to show that a new type needs no table in the code.
 */
export const TEST_BRUTE = testEnemy({
  id: 'brute',
  label: 'Brute',
  order: 3,
  model: 'brute',
  tuning: { ...SOLDIER, maxHealth: 6, chaseSpeed: 2.8, boltDamage: 20, height: 2 },
  // Broader than the others: its weapon is held further out and is longer.
  hold: { side: 0.2, height: 1.2, forward: 0.05, length: 0.7 },
});

/**
 * A small level that keeps every rule `validateLevel` checks: each kind of block, cover a short
 * dash from everywhere, room round every block, two patrols clear of everything and of the spawn.
 * The checks' tests break it one rule at a time.
 */
export const TEST_LEVEL: Level = {
  halfExtent: 10,
  spawn: at(0, 6),
  blocks: [
    pillar(-6, -6),
    pillar(6, -6),
    pillar(-6, 6),
    pillar(6, 6),
    pillar(6, 0),
    cover('wall', { x: 0, z: -6, length: 4, along: 'x' }),
    cover('wall', { x: -6, z: 0, length: 4, along: 'z' }),
    cover('barricade', { x: 0, z: 2, length: 3, along: 'x' }),
    block({ x: 2, z: -1.5, width: 1.5, depth: 1.5, height: 0.75, color: '#7bbf5a' }),
  ],
  enemies: [{ patrol: [at(-3, -3), at(3, -3)] }, { patrol: [at(-8.5, -3), at(-8.5, 3)] }],
};

/** The test level as a level file has it: spawning every type, with no decor. */
export const TEST_LEVEL_DEFINITION: LevelDefinition = {
  ...TEST_LEVEL,
  id: 'test-level',
  name: 'Test level',
  notes: '',
  enemyTypes: 'all',
  decor: [],
};

/** A prop, stretched to its block's box. */
export const TEST_PROP: PropDefinition = {
  id: 'crate',
  label: 'Crate',
  notes: '',
  model: 'crate',
  fit: 'stretch',
};

/** Content for tests of the views and the game: the two types as they were, and the brute. */
export const TEST_CONTENT: Content = {
  enemies: [
    testEnemy({
      id: 'enemyType1',
      label: 'Soldier',
      order: 1,
      model: 'enemy-type-1',
      tuning: SOLDIER,
    }),
    {
      ...testEnemy({
        id: 'enemyType2',
        label: 'Runner',
        order: 2,
        model: 'enemy-type-2',
        tuning: RUNNER,
      }),
      weapon: { body: '#5a5560', accent: '#ff4fd8', bulk: 0.9, grip: 0.16, support: 0.36 },
      bolt: {
        color: '#ff4fd8',
        impactColor: '#ffb3ef',
        width: 0.14,
        length: 0.75,
        impactSize: 0.26,
      },
      standIn: { body: '#5b616b', head: '#9aa3ad' },
      sounds: TEST_TUNING.enemySounds.enemyType2,
    },
    TEST_BRUTE,
  ],
  player: {
    notes: '',
    model: 'player',
    tuning: TEST_TUNING.character,
    hold: TEST_PLAYER_HOLD,
    weapon: { body: '#596070', accent: '#ffe066', bulk: 1.15, grip: 0.13, support: 0.28 },
    shot: { color: '#ffe066', impactColor: '#fff2b0', width: 0.07, length: 0.9, impactSize: 0.25 },
  },
  drones: {
    notes: '',
    tuning: TEST_TUNING.drones,
    shot: { color: '#7df9ff', impactColor: '#d6fdff', width: 0.05, length: 0.7, impactSize: 0.18 },
  },
  sounds: { notes: '', named: TEST_SOUNDS, loops: { laserHum: { file: 'laser-hum.wav' } } },
  props: [TEST_PROP],
  levels: [TEST_LEVEL_DEFINITION],
};

/** Everyone who holds a weapon in the test content, by name: how they hold it, what it looks like. */
export const TEST_WIELDERS: Record<string, Pick<PlayerDefinition, 'hold' | 'weapon'>> = {
  player: TEST_CONTENT.player,
  ...Object.fromEntries(TEST_CONTENT.enemies.map((definition) => [definition.id, definition])),
};
