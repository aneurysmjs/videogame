import { describe, expect, it } from 'vitest';
import { ARENA_LEVEL, CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import { STEP } from '@/modules/game/lib/clock';
import { levelOf } from '@/modules/game/lib/content';
import {
  createEnemies,
  createEnemyWorld,
  type Enemy,
  type EnemyShot,
  stepEnemies,
} from '@/modules/game/lib/enemies';
import { everyKind, TEST_ROSTER, TEST_TUNING } from '@/modules/game/lib/fixtures';
import { at, block, cover, type Level, pillar, type Vec3 } from '@/modules/game/lib/level';
import { validateLevel } from '@/modules/game/lib/levelChecks';

/**
 * The shipped levels (`content/levels/`): each keeps the rules a level is held to, and the yard
 * is the level it was when it was code, so the game plays on it as it did.
 */

/**
 * The yard as it was in `lib/level.ts` before it was a file (written to `yard.json` by a one-off
 * script), frozen here: what the file is held to. Change the yard in its file, then here with it,
 * only on purpose.
 */
const YARD_AS_CODE: Level = {
  halfExtent: 30,
  spawn: { x: 0, y: 0, z: 6 },
  blocks: [
    // A staircase: each step is one comfortable jump above the last.
    block({ x: -6, z: -4, width: 3, depth: 3, height: 0.6, color: '#e8a33d' }),
    block({ x: -9, z: -6, width: 3, depth: 3, height: 1.2, color: '#e07a3d' }),
    block({ x: -12, z: -8, width: 3, depth: 3, height: 1.8, color: '#d9553d' }),
    block({ x: -15, z: -11, width: 4, depth: 4, height: 2.4, color: '#c43d52' }),

    // A wide platform and a pillar to walk around.
    block({ x: 8, z: -6, width: 6, depth: 4, height: 1, color: '#4f9fd6' }),
    block({ x: 14, z: 2, width: 2, depth: 2, height: 4, color: '#3d6fd9' }),

    // Low crates scattered around the spawn.
    block({ x: 3, z: 2, width: 1.5, depth: 1.5, height: 0.75, color: '#7bbf5a' }),
    block({ x: -3, z: 5, width: 1.5, depth: 1.5, height: 0.75, color: '#7bbf5a' }),
    block({ x: 5, z: 9, width: 2, depth: 1, height: 1.1, color: '#5aa46e' }),

    // A floating ledge, reachable from the wide platform.
    block({ x: 8, z: -12, width: 4, depth: 3, height: 0.5, color: '#9a6fd9', baseY: 1.6 }),

    // Cover, about nine units apart all over the map, in rows shifted against each other.
    cover('wall', { x: -20, z: -23, length: 5, along: 'z' }),
    cover('wall', { x: -10, z: -25, length: 5, along: 'x' }),
    pillar(0, -25),
    cover('wall', { x: 9, z: -23, length: 5, along: 'z' }),
    cover('barricade', { x: 17, z: -24, length: 4, along: 'x' }),
    pillar(25, -22),

    cover('barricade', { x: -22, z: -16, length: 4, along: 'z' }),
    pillar(-9.5, -14),
    cover('wall', { x: -1, z: -12, length: 5, along: 'x' }),
    cover('wall', { x: 17, z: -14, length: 5, along: 'z' }),
    pillar(25, -13),

    cover('wall', { x: -23, z: -5, length: 5, along: 'z' }),
    pillar(-16, -2),
    cover('wall', { x: -1, z: -3.5, length: 3.5, along: 'x' }),
    pillar(15, -7),
    cover('wall', { x: 22, z: -5, length: 5, along: 'x' }),

    pillar(-19, 4),
    cover('wall', { x: -9, z: 5, length: 5, along: 'z' }),
    pillar(8, 3),
    cover('wall', { x: 23, z: 4, length: 5, along: 'z' }),

    cover('wall', { x: -21, z: 12, length: 5, along: 'x' }),
    pillar(-15, 15),
    cover('barricade', { x: -5, z: 12, length: 4, along: 'x' }),
    pillar(2, 12.5),
    cover('barricade', { x: 10, z: 9, length: 4, along: 'z' }),
    cover('wall', { x: 19, z: 11, length: 5, along: 'z' }),

    pillar(-25, 25),
    cover('barricade', { x: -19, z: 21, length: 4, along: 'x' }),
    cover('wall', { x: -10, z: 20, length: 5, along: 'z' }),
    cover('wall', { x: -1, z: 20, length: 5, along: 'x' }),
    cover('barricade', { x: 8, z: 19, length: 4, along: 'x' }),
    pillar(15, 20),
    cover('wall', { x: 24, z: 20, length: 5, along: 'x' }),
  ],
  enemies: [
    // Straight ahead of the spawn, pacing in front of the wide platform: it walks out from
    // behind a wall, into view, in the first seconds.
    { patrol: [at(-2, -7), at(3, -7)] },
    // Circling the pillar.
    { patrol: [at(11, -1), at(17, -1), at(17, 5), at(11, 5)] },
    // Off to the left, past the staircase: side-on to the spawn, so it doesn't see you arrive.
    { patrol: [at(-12, 0), at(-12, 12)] },
    // Far back, behind the staircase.
    { patrol: [at(2, -17), at(-9, -18), at(-4, -22)] },
    // Behind the spawn, past the long crate.
    { patrol: [at(12, 13), at(3, 15)] },
  ],
};

/** `level` with no prop on any block: only what the rules see. */
function withoutProps(level: Level): Level {
  return { ...level, blocks: level.blocks.map(({ prop: _prop, ...rest }) => rest) };
}

/** What a fight did, step by step: every enemy, and the bolts fired. */
interface Fight {
  enemies: Enemy[][];
  shots: EnemyShot[];
}

/**
 * A fight on `level`, every type tuned as the first: the player walks from the spawn into the
 * middle of the map, stands there, and the enemies come for them. Pure, so the same level gives
 * the same fight.
 */
function fight(level: Level): Fight {
  const world = createEnemyWorld(level, everyKind(TEST_TUNING.enemies.enemyType1, TEST_ROSTER), 7);
  let enemies = createEnemies(world);
  const steps: Enemy[][] = [];
  const shots: EnemyShot[] = [];
  let position: Vec3 = level.spawn;

  for (let step = 0; step < Math.round(20 / STEP); step++) {
    const walking = step < Math.round(3 / STEP);
    const velocity = walking ? { x: 0, y: 0, z: -4 } : { x: 0, y: 0, z: 0 };
    const result = stepEnemies(enemies, {
      world,
      player: { position, alive: true, velocity },
      dt: STEP,
    });
    enemies = result.enemies;
    steps.push(enemies);
    shots.push(...result.shots);
    position = { x: position.x + velocity.x * STEP, y: 0, z: position.z + velocity.z * STEP };
  }

  return { enemies: steps, shots };
}

const yard = levelOf(CONTENT, GAME_LEVEL);

describe('the level files', () => {
  it.each(CONTENT.levels.map((level) => [level.id, level] as const))(
    '%s keeps every rule a level is held to (validateLevel)',
    (_, level) => {
      expect(validateLevel(level).map(({ message }) => message)).toEqual([]);
    },
  );

  it("have the game's level and the workbench's arena among them", () => {
    expect(CONTENT.levels.map(({ id }) => id)).toEqual(
      expect.arrayContaining([GAME_LEVEL, ARENA_LEVEL]),
    );
  });
});

describe('the arena', () => {
  it('starts every enemy in front of the player, to be watched', () => {
    const arena = levelOf(CONTENT, ARENA_LEVEL);

    for (const { patrol } of arena.enemies) {
      expect(patrol[0].z).toBeLessThan(arena.spawn.z);
    }
  });
});

describe('the yard', () => {
  it('is exactly the level it was as code: its floor, spawn, blocks and patrols', () => {
    expect(yard.halfExtent).toBe(YARD_AS_CODE.halfExtent);
    expect(yard.spawn).toEqual(YARD_AS_CODE.spawn);
    expect(withoutProps(yard).blocks).toEqual(YARD_AS_CODE.blocks);
    expect(yard.enemies).toEqual(YARD_AS_CODE.enemies);
  });

  it('is fought on as it was as code: its props move no box, so every step is the same', () => {
    const before = fight(YARD_AS_CODE);
    const after = fight(yard);

    // A fight that happened: someone fired, and the enemies moved.
    expect(before.shots.length).toBeGreaterThan(0);
    expect(after.shots).toEqual(before.shots);
    expect(after.enemies).toEqual(before.enemies);
  });

  it('is fought on the same with a prop on every block: the rules read only the boxes', () => {
    const dressed = { ...yard, blocks: yard.blocks.map((each) => ({ ...each, prop: 'wall' })) };

    expect(fight(dressed)).toEqual(fight(yard));
  });
});
