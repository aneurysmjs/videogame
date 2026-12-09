import { describe, expect, it } from 'vitest';
import {
  createEnemies,
  ENEMY,
  type Enemy,
  enemyBox,
  enemyTargets,
  hitEnemies,
  stepEnemies,
} from '@/modules/game/lib/enemies';
import type { EnemySpawn } from '@/modules/game/lib/level';
import { playerBox } from '@/modules/game/lib/physics';

const DT = 1 / 60;

/** One enemy pacing 10 units along x. */
const spawns: EnemySpawn[] = [
  {
    patrol: [
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 0, z: 0 },
    ],
  },
];
/** The player, well out of the way. */
const farAway = playerBox({ x: 0, y: 0, z: 20 });

function run(enemies: Enemy[], steps: number, player = farAway): Enemy[] {
  let next = enemies;
  for (let i = 0; i < steps; i++) {
    next = stepEnemies(next, spawns, player, DT);
  }
  return next;
}

function down(enemies: Enemy[]): Enemy[] {
  return hitEnemies(
    enemies,
    Array.from({ length: ENEMY.maxHealth }, () => 0),
  ).enemies;
}

describe('createEnemies', () => {
  it('puts each enemy at the start of its patrol, at full health, facing the next point', () => {
    const [enemy] = createEnemies(spawns);

    expect(enemy).toMatchObject({ id: 0, health: ENEMY.maxHealth, waypoint: 1, downFor: null });
    expect(enemy.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(enemy.facing).toBeCloseTo(Math.PI / 2);
  });
});

describe('patrol', () => {
  it('walks toward the next point at its speed', () => {
    const [enemy] = run(createEnemies(spawns), 60);

    expect(enemy.position.x).toBeCloseTo(ENEMY.speed);
    expect(enemy.position.z).toBe(0);
  });

  it('pauses at each point, then walks back', () => {
    const toFarEnd = Math.ceil(10 / ENEMY.speed / DT);
    const [arrived] = run(createEnemies(spawns), toFarEnd);

    expect(arrived.position.x).toBe(10);
    expect(arrived.waypoint).toBe(0);
    expect(arrived.wait).toBeGreaterThan(0);

    const [waiting] = run([arrived], Math.floor(ENEMY.pause / DT) - 1);
    expect(waiting.position.x).toBe(10);

    const [walking] = run([waiting], 30);
    expect(walking.position.x).toBeLessThan(10);
    expect(walking.facing).toBeCloseTo(-Math.PI / 2);
  });

  it('waits rather than walk into the player, and walks on once the way is clear', () => {
    const inTheWay = playerBox({ x: 1, y: 0, z: 0 });
    const blocked = run(createEnemies(spawns), 60, inTheWay);
    const [enemy] = blocked;

    expect(enemy.position.x).toBeGreaterThan(0);
    expect(enemy.position.x).toBeLessThan(1);
    expect(
      enemyBox(enemy.position).max.x <= inTheWay.min.x + 1e-9,
      'never overlaps the player',
    ).toBe(true);

    const [cleared] = run(blocked, 60);
    expect(cleared.position.x).toBeGreaterThan(1);
  });
});

describe('hitEnemies', () => {
  it('costs one health per hit and flashes the enemy', () => {
    const { enemies, downed } = hitEnemies(createEnemies(spawns), [0]);

    expect(enemies[0].health).toBe(ENEMY.maxHealth - 1);
    expect(enemies[0].hurt).toBe(ENEMY.hurtFlash);
    expect(enemies[0].downFor).toBeNull();
    expect(downed).toBe(0);
  });

  it('brings the enemy down on its last health, counting it once', () => {
    const start = createEnemies(spawns);
    const { enemies, downed } = hitEnemies(
      start,
      Array.from({ length: ENEMY.maxHealth + 2 }, () => 0),
    );

    expect(enemies[0].health).toBe(0);
    expect(enemies[0].downFor).toBe(0);
    expect(downed).toBe(1);
    expect(hitEnemies(enemies, [0]).downed, 'a down enemy cannot go down again').toBe(0);
  });

  it('ignores hits on other ids and returns the same list without hits', () => {
    const start = createEnemies(spawns);

    expect(hitEnemies(start, []).enemies).toBe(start);
    expect(hitEnemies(start, [7]).enemies[0]).toBe(start[0]);
  });
});

describe('going down and coming back', () => {
  it('stops walking and stops being a target once down', () => {
    const downed = down(createEnemies(spawns));
    const later = run(downed, 30);

    expect(later[0].position).toEqual(downed[0].position);
    expect(enemyTargets(later)).toEqual([]);
  });

  it('comes back at the start of its patrol, at full health, after the respawn delay', () => {
    const downed = down(run(createEnemies(spawns), 60));
    const before = run(downed, Math.floor(ENEMY.respawnDelay / DT) - 2);

    expect(before[0].downFor).not.toBeNull();

    const [back] = run(before, 3);
    expect(back.downFor).toBeNull();
    expect(back.health).toBe(ENEMY.maxHealth);
    expect(back.position).toEqual({ x: 0, y: 0, z: 0 });
    expect(back.age).toBe(0);
  });

  it('does not come back on top of the player', () => {
    const onSpawn = playerBox({ x: 0, y: 0, z: 0 });
    const downed = down(createEnemies(spawns));
    const [still] = run(downed, Math.ceil(ENEMY.respawnDelay / DT) + 30, onSpawn);

    expect(still.downFor).not.toBeNull();
  });
});

describe('enemyTargets', () => {
  it('is the box of each enemy that is up, with its id', () => {
    const [target] = enemyTargets(createEnemies(spawns));

    expect(target.id).toBe(0);
    expect(target.min).toEqual({ x: -ENEMY.width / 2, y: 0, z: -ENEMY.width / 2 });
    expect(target.max).toEqual({ x: ENEMY.width / 2, y: ENEMY.height, z: ENEMY.width / 2 });
  });
});
