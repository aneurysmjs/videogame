import { describe, expect, it } from 'vitest';
import {
  chestOf,
  createEnemies,
  createEnemyWorld,
  ENEMY,
  type Enemy,
  enemyBox,
  type EnemyWorld,
  enemyTargets,
  hitEnemies,
  newlyDown,
  type PlayerView,
  stepEnemies,
} from '@/modules/game/lib/enemies';
import type { Block, Level, Vec3 } from '@/modules/game/lib/level';
import { overlaps, playerBox } from '@/modules/game/lib/physics';
import type { Shot } from '@/modules/game/lib/shooting';

const DT = 1 / 60;

function at(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

function block(minX: number, minZ: number, maxX: number, maxZ: number): Block {
  return { min: { x: minX, y: 0, z: minZ }, max: { x: maxX, y: 3, z: maxZ }, color: '#000' };
}

/** A world with one enemy pacing 10 units along x (facing +x at the start). */
function world(blocks: Block[] = [], patrols: Vec3[][] = [[at(0, 0), at(10, 0)]]): EnemyWorld {
  const level: Level = {
    halfExtent: 30,
    spawn: at(0, 0),
    blocks,
    enemies: patrols.map((patrol) => ({ patrol })),
  };
  return createEnemyWorld(level);
}

const open = world();
/** Out of sight range: the enemy can't know about it. */
const farAway: PlayerView = { position: at(0, -28), alive: true };

function standing(x: number, z: number, alive = true): PlayerView {
  return { position: at(x, z), alive };
}

function run(
  enemies: Enemy[],
  steps: number,
  player: PlayerView = farAway,
  where: EnemyWorld = open,
): { enemies: Enemy[]; shots: Shot[] } {
  let next = enemies;
  const shots: Shot[] = [];
  for (let i = 0; i < steps; i++) {
    const result = stepEnemies(next, where, player, DT);
    next = result.enemies;
    shots.push(...result.shots);
  }
  return { enemies: next, shots };
}

function down(enemies: Enemy[]): Enemy[] {
  const hits = Array.from({ length: ENEMY.maxHealth }, () => 0);
  return hitEnemies(enemies, hits, at(0, 0)).enemies;
}

const start = () => createEnemies(open.level.enemies);

describe('createEnemies', () => {
  it('puts each enemy at the start of its patrol, at full health, facing the next point', () => {
    const [enemy] = start();

    expect(enemy).toMatchObject({ id: 0, health: ENEMY.maxHealth, mood: 'patrol', downFor: null });
    expect(enemy.position).toEqual(at(0, 0));
    expect(enemy.facing).toBeCloseTo(Math.PI / 2);
  });
});

describe('patrolling', () => {
  it('walks toward the next point at patrol speed', () => {
    const [enemy] = run(start(), 60).enemies;

    expect(enemy.position.x).toBeCloseTo(ENEMY.patrolSpeed);
    expect(enemy.position.z).toBeCloseTo(0);
  });

  it('pauses at each point, then walks back', () => {
    const toFarEnd = Math.ceil(10 / ENEMY.patrolSpeed / DT);
    const [arrived] = run(start(), toFarEnd).enemies;

    expect(arrived.position.x).toBe(10);
    expect(arrived.waypoint).toBe(0);

    const [waiting] = run([arrived], Math.floor(ENEMY.pause / DT) - 1).enemies;
    expect(waiting.position.x).toBe(10);

    const [walking] = run([waiting], 30).enemies;
    expect(walking.position.x).toBeLessThan(10);
    expect(walking.facing).toBeCloseTo(-Math.PI / 2);
  });

  it('finds its way round a block on its route, never walking into it', () => {
    const wall = block(4, -3, 5, 3);
    const walled = world([wall]);
    let enemies = createEnemies(walled.level.enemies);
    let furthest = 0;

    for (let i = 0; i < 60 * 12; i++) {
      enemies = stepEnemies(enemies, walled, farAway, DT).enemies;
      furthest = Math.max(furthest, enemies[0].position.x);
      expect(overlaps(enemyBox(enemies[0].position), wall)).toBe(false);
    }

    // It got past the wall to the far end of its patrol, and has turned back.
    expect(furthest).toBe(10);
    expect(enemies[0].waypoint).toBe(0);
  });

  it('waits rather than walk into the player, and walks on once the way is clear', () => {
    // A player who is down can't be fought, but their body is still in the way.
    const inTheWay = standing(1.2, 0, false);
    const blocked = run(start(), 60, inTheWay).enemies;

    expect(overlaps(enemyBox(blocked[0].position), playerBox(inTheWay.position))).toBe(false);
    expect(blocked[0].position.x).toBeLessThan(1.2);

    const [cleared] = run(blocked, 60).enemies;
    expect(cleared.position.x).toBeGreaterThan(1.2);
  });
});

describe('noticing the player', () => {
  it('sees a player in front of it, within sight range', () => {
    const [enemy] = run(start(), 1, standing(15, 0)).enemies;

    expect(enemy.mood).toBe('chase');
    expect(enemy.lastSeen).toEqual(at(15, 0));
  });

  it('does not see a player behind it, but hears one close by', () => {
    expect(run(start(), 1, standing(-10, 0)).enemies[0].mood).toBe('patrol');
    expect(run(start(), 1, standing(-3, 0)).enemies[0].mood).toBe('chase');
  });

  it('cannot see through a block', () => {
    const walled = world([block(6, -3, 7, 3)]);
    const enemies = createEnemies(walled.level.enemies);

    expect(run(enemies, 1, standing(15, 0), walled).enemies[0].mood).toBe('patrol');
  });

  it('alerts other enemies nearby, who come looking', () => {
    const pair = world(
      [],
      [
        [at(0, 0), at(10, 0)],
        [at(0, 6), at(-10, 6)],
      ],
    );
    const enemies = createEnemies(pair.level.enemies);
    // In front of the first, behind the second.
    const [first, second] = run(enemies, 1, standing(15, 0), pair).enemies;

    expect(first.mood).toBe('chase');
    expect(second.mood).toBe('search');
    expect(second.lastSeen).toEqual(at(15, 0));
  });
});

describe('fighting', () => {
  it('closes in on a player beyond fighting range', () => {
    const player = standing(20, 0);
    const [enemy] = run(start(), 60, player).enemies;

    expect(enemy.position.x).toBeGreaterThan(2);
  });

  it('backs off from a player too close', () => {
    const player = standing(3, 0);
    const [enemy] = run(start(), 30, player).enemies;

    expect(enemy.position.x).toBeLessThan(0);
  });

  it('strafes sideways at fighting range, facing the player', () => {
    const player = standing(9, 0);
    const [enemy] = run(start(), 20, player).enemies;

    expect(Math.abs(enemy.position.z)).toBeGreaterThan(0.3);
    expect(Math.abs(enemy.position.x)).toBeLessThan(0.3);
    expect(enemy.facing).toBeCloseTo(Math.atan2(9 - enemy.position.x, -enemy.position.z), 1);
  });

  it('winds up after a moment to react, then fires a bolt at the player', () => {
    const player = standing(9, 0);
    const beforeFirst = Math.floor((ENEMY.reaction + ENEMY.windup) / DT) - 2;
    const early = run(start(), beforeFirst, player);

    expect(early.shots).toEqual([]);
    expect(early.enemies[0].windup).not.toBeNull();

    const { shots } = run(early.enemies, 4, player);
    expect(shots).toHaveLength(1);
    expect(shots[0].target).toEqual(chestOf(player.position));
    expect(shots[0].origin.y).toBeCloseTo(ENEMY.eyeHeight);
  });

  it('keeps firing, a shot every fire interval or so', () => {
    const { shots } = run(start(), 60 * 10, standing(9, 0));

    expect(shots.length).toBeGreaterThanOrEqual(4);
    expect(shots.length).toBeLessThanOrEqual(6);
  });

  it('takes turns with others: never two winding up at once, and a gap between bolts', () => {
    const crowd = world(
      [],
      [
        [at(0, 0), at(10, 0)],
        [at(0, 3), at(10, 3)],
        [at(0, -3), at(10, -3)],
      ],
    );
    const player = standing(9, 0);
    let enemies = createEnemies(crowd.level.enemies);
    const fired: number[] = [];

    for (let step = 0; step < 60 * 10; step++) {
      const result = stepEnemies(enemies, crowd, player, DT);
      enemies = result.enemies;
      expect(enemies.filter((enemy) => enemy.windup !== null).length).toBeLessThanOrEqual(1);
      for (const _ of result.shots) {
        fired.push(step * DT);
      }
    }

    expect(fired.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < fired.length; i++) {
      expect(fired[i] - fired[i - 1]).toBeGreaterThanOrEqual(ENEMY.volleyGap + ENEMY.windup - DT);
    }
  });

  it('goes to search where it last saw the player, then gives up and patrols', () => {
    const spotted = run(start(), 5, standing(15, 0)).enemies;
    expect(spotted[0].mood).toBe('chase');

    const searching = run(spotted, 5, farAway).enemies;
    expect(searching[0].mood).toBe('search');
    expect(searching[0].lastSeen).toEqual(at(15, 0));

    const later = run(searching, Math.ceil(ENEMY.memory / DT) + 5, farAway).enemies;
    expect(later[0].mood).toBe('patrol');
    expect(later[0].position.x).toBeGreaterThan(5);
  });

  it('forgets a player who is down, and holds its fire', () => {
    const spotted = run(start(), 5, standing(9, 0)).enemies;
    const after = run(spotted, 120, standing(9, 0, false));

    expect(after.enemies[0].mood).toBe('patrol');
    expect(after.shots).toEqual([]);
  });
});

describe('hitEnemies', () => {
  it('costs one health per hit, flashes the enemy, and sends it looking for the shooter', () => {
    const { enemies, downed } = hitEnemies(start(), [0], at(-15, 5));

    expect(enemies[0].health).toBe(ENEMY.maxHealth - 1);
    expect(enemies[0].hurt).toBe(ENEMY.hurtFlash);
    expect(enemies[0].mood).toBe('search');
    expect(enemies[0].lastSeen).toEqual(at(-15, 5));
    expect(downed).toBe(0);
  });

  it('brings the enemy down on its last health, counting it once', () => {
    const { enemies, downed } = hitEnemies(
      start(),
      Array.from({ length: ENEMY.maxHealth + 2 }, () => 0),
      at(0, 0),
    );

    expect(enemies[0].health).toBe(0);
    expect(enemies[0].downFor).toBe(0);
    expect(downed).toBe(1);
    expect(hitEnemies(enemies, [0], at(0, 0)).downed, 'a down enemy cannot go down again').toBe(0);
  });

  it('ignores hits on other ids and returns the same list without hits', () => {
    const enemies = start();

    expect(hitEnemies(enemies, [], at(0, 0)).enemies).toBe(enemies);
    expect(hitEnemies(enemies, [7], at(0, 0)).enemies[0]).toBe(enemies[0]);
  });
});

describe('going down and coming back', () => {
  it('stops moving and stops being a target once down', () => {
    const downed = down(start());
    const later = run(downed, 30).enemies;

    expect(later[0].position).toEqual(downed[0].position);
    expect(enemyTargets(later)).toEqual([]);
  });

  it('comes back at the start of its patrol, calm and at full health, after the delay', () => {
    const downed = down(run(start(), 60).enemies);
    const before = run(downed, Math.floor(ENEMY.respawnDelay / DT) - 2).enemies;

    expect(before[0].downFor).not.toBeNull();

    const [back] = run(before, 3).enemies;
    expect(back).toMatchObject({ downFor: null, health: ENEMY.maxHealth, mood: 'patrol', age: 0 });
    expect(back.position).toEqual(at(0, 0));
  });

  it('does not come back on top of the player', () => {
    const downed = down(start());
    const [still] = run(
      downed,
      Math.ceil(ENEMY.respawnDelay / DT) + 30,
      standing(0, 0, false),
    ).enemies;

    expect(still.downFor).not.toBeNull();
  });
});

describe('enemyTargets', () => {
  it('is the box of each enemy that is up, with its id', () => {
    const [target] = enemyTargets(start());

    expect(target.id).toBe(0);
    expect(target.min).toEqual({ x: -ENEMY.width / 2, y: 0, z: -ENEMY.width / 2 });
    expect(target.max).toEqual({ x: ENEMY.width / 2, y: ENEMY.height, z: ENEMY.width / 2 });
  });
});

describe('newlyDown', () => {
  const two = () =>
    createEnemies(
      world(
        [],
        [
          [at(0, 0), at(10, 0)],
          [at(0, 8), at(10, 8)],
        ],
      ).level.enemies,
    );

  it('names the enemy that went down this step, once', () => {
    const before = two();
    const after = hitEnemies(before, [1, 1, 1], at(0, 0)).enemies;

    expect(newlyDown(before, after).map((enemy) => enemy.id)).toEqual([1]);
    // A step later it is still down, but no longer news.
    expect(newlyDown(after, run(after, 1).enemies)).toEqual([]);
  });

  it('names nobody when an enemy is only hurt, or nothing happened', () => {
    const before = two();

    expect(newlyDown(before, hitEnemies(before, [0], at(0, 0)).enemies)).toEqual([]);
    expect(newlyDown(before, before)).toEqual([]);
  });
});
