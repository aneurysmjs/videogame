import { describe, expect, it } from 'vitest';
import {
  boltLifetime,
  chestOf,
  createEnemies,
  createEnemyWorld,
  ENEMY,
  ENEMY_TUNING,
  type Enemy,
  type EnemyTuning,
  enemyBox,
  type EnemyWorld,
  enemyTargets,
  hitEnemies,
  newlyDown,
  type PlayerView,
  retuneEnemies,
  sliceEnemies,
  stepEnemies,
} from '@/modules/game/lib/enemies';
import type { Block, Level, Vec3 } from '@/modules/game/lib/level';
import { overlaps, playerBox } from '@/modules/game/lib/physics';
import type { Shot } from '@/modules/game/lib/shooting';

const DT = 1 / 60;

function at(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

function block({
  minX,
  minZ,
  maxX,
  maxZ,
}: {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}): Block {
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
  {
    steps,
    player = farAway,
    where = open,
  }: { steps: number; player?: PlayerView; where?: EnemyWorld },
): { enemies: Enemy[]; shots: Shot[] } {
  let next = enemies;
  const shots: Shot[] = [];
  for (let i = 0; i < steps; i++) {
    const result = stepEnemies(next, { world: where, player, dt: DT });
    next = result.enemies;
    shots.push(...result.shots);
  }
  return { enemies: next, shots };
}

function down(enemies: Enemy[]): Enemy[] {
  const hits = Array.from({ length: ENEMY_TUNING.maxHealth }, () => 0);
  return hitEnemies(enemies, hits, at(0, 0)).enemies;
}

const start = () => createEnemies(open.level.enemies);

describe('createEnemies', () => {
  it('puts each enemy at the start of its patrol, at full health, facing the next point', () => {
    const [enemy] = start();

    expect(enemy).toMatchObject({
      id: 0,
      health: ENEMY_TUNING.maxHealth,
      mood: 'patrol',
      downFor: null,
    });
    expect(enemy.position).toEqual(at(0, 0));
    expect(enemy.facing).toBeCloseTo(Math.PI / 2);
  });
});

describe('patrolling', () => {
  it('walks toward the next point at patrol speed', () => {
    const [enemy] = run(start(), { steps: 60 }).enemies;

    expect(enemy.position.x).toBeCloseTo(ENEMY_TUNING.patrolSpeed);
    expect(enemy.position.z).toBeCloseTo(0);
  });

  it('pauses at each point, then walks back', () => {
    const toFarEnd = Math.ceil(10 / ENEMY_TUNING.patrolSpeed / DT);
    const [arrived] = run(start(), { steps: toFarEnd }).enemies;

    expect(arrived.position.x).toBe(10);
    expect(arrived.waypoint).toBe(0);

    const [waiting] = run([arrived], { steps: Math.floor(ENEMY.pause / DT) - 1 }).enemies;
    expect(waiting.position.x).toBe(10);

    const [walking] = run([waiting], { steps: 30 }).enemies;
    expect(walking.position.x).toBeLessThan(10);
    expect(walking.facing).toBeCloseTo(-Math.PI / 2);
  });

  it('finds its way round a block on its route, never walking into it', () => {
    const wall = block({ minX: 4, minZ: -3, maxX: 5, maxZ: 3 });
    const walled = world([wall]);
    let enemies = createEnemies(walled.level.enemies);
    let furthest = 0;

    for (let i = 0; i < 60 * 12; i++) {
      enemies = stepEnemies(enemies, { world: walled, player: farAway, dt: DT }).enemies;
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
    const blocked = run(start(), { steps: 60, player: inTheWay }).enemies;

    expect(overlaps(enemyBox(blocked[0].position), playerBox(inTheWay.position))).toBe(false);
    expect(blocked[0].position.x).toBeLessThan(1.2);

    const [cleared] = run(blocked, { steps: 60 }).enemies;
    expect(cleared.position.x).toBeGreaterThan(1.2);
  });
});

describe('noticing the player', () => {
  it('sees a player in front of it, within sight range', () => {
    const [enemy] = run(start(), { steps: 1, player: standing(15, 0) }).enemies;

    expect(enemy.mood).toBe('chase');
    expect(enemy.lastSeen).toEqual(at(15, 0));
  });

  it('does not see a player behind it, but hears one close by', () => {
    expect(run(start(), { steps: 1, player: standing(-10, 0) }).enemies[0].mood).toBe('patrol');
    expect(run(start(), { steps: 1, player: standing(-3, 0) }).enemies[0].mood).toBe('chase');
  });

  it('cannot see through a block', () => {
    const walled = world([block({ minX: 6, minZ: -3, maxX: 7, maxZ: 3 })]);
    const enemies = createEnemies(walled.level.enemies);

    expect(run(enemies, { steps: 1, player: standing(15, 0), where: walled }).enemies[0].mood).toBe(
      'patrol',
    );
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
    const [first, second] = run(enemies, {
      steps: 1,
      player: standing(15, 0),
      where: pair,
    }).enemies;

    expect(first.mood).toBe('chase');
    expect(second.mood).toBe('search');
    expect(second.lastSeen).toEqual(at(15, 0));
  });
});

describe('fighting', () => {
  it('closes in on a player beyond fighting range', () => {
    const player = standing(20, 0);
    const [enemy] = run(start(), { steps: 60, player }).enemies;

    expect(enemy.position.x).toBeGreaterThan(2);
  });

  it('backs off from a player too close', () => {
    const player = standing(3, 0);
    const [enemy] = run(start(), { steps: 30, player }).enemies;

    expect(enemy.position.x).toBeLessThan(0);
  });

  it('strafes sideways at fighting range, facing the player', () => {
    const player = standing(9, 0);
    const [enemy] = run(start(), { steps: 20, player }).enemies;

    expect(Math.abs(enemy.position.z)).toBeGreaterThan(0.3);
    expect(Math.abs(enemy.position.x)).toBeLessThan(0.3);
    expect(enemy.facing).toBeCloseTo(Math.atan2(9 - enemy.position.x, -enemy.position.z), 1);
  });

  it('winds up after a moment to react, then fires a bolt at the player', () => {
    const player = standing(9, 0);
    const beforeFirst = Math.floor((ENEMY.reaction + ENEMY_TUNING.windup) / DT) - 2;
    const early = run(start(), { steps: beforeFirst, player });

    expect(early.shots).toEqual([]);
    expect(early.enemies[0].windup).not.toBeNull();

    const { shots } = run(early.enemies, { steps: 4, player });
    expect(shots).toHaveLength(1);
    expect(shots[0].target).toEqual(chestOf(player.position));
    expect(shots[0].origin.y).toBeCloseTo(ENEMY.eyeHeight);
  });

  it('keeps firing, a shot every fire interval or so', () => {
    const { shots } = run(start(), { steps: 60 * 10, player: standing(9, 0) });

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
      const result = stepEnemies(enemies, { world: crowd, player, dt: DT });
      enemies = result.enemies;
      expect(enemies.filter((enemy) => enemy.windup !== null).length).toBeLessThanOrEqual(1);
      for (const _ of result.shots) {
        fired.push(step * DT);
      }
    }

    expect(fired.length).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < fired.length; i++) {
      expect(fired[i] - fired[i - 1]).toBeGreaterThanOrEqual(
        ENEMY_TUNING.volleyGap + ENEMY_TUNING.windup - DT,
      );
    }
  });

  it('goes to search where it last saw the player, then gives up and patrols', () => {
    const spotted = run(start(), { steps: 5, player: standing(15, 0) }).enemies;
    expect(spotted[0].mood).toBe('chase');

    const searching = run(spotted, { steps: 5, player: farAway }).enemies;
    expect(searching[0].mood).toBe('search');
    expect(searching[0].lastSeen).toEqual(at(15, 0));

    const later = run(searching, {
      steps: Math.ceil(ENEMY.memory / DT) + 5,
      player: farAway,
    }).enemies;
    expect(later[0].mood).toBe('patrol');
    expect(later[0].position.x).toBeGreaterThan(5);
  });

  it('forgets a player who is down, and holds its fire', () => {
    const spotted = run(start(), { steps: 5, player: standing(9, 0) }).enemies;
    const after = run(spotted, { steps: 120, player: standing(9, 0, false) });

    expect(after.enemies[0].mood).toBe('patrol');
    expect(after.shots).toEqual([]);
  });
});

describe('sliceEnemies', () => {
  it('brings an enemy down at once, whatever its health, and marks it as cut', () => {
    const { enemies, downed } = sliceEnemies(start(), [0]);

    expect(enemies[0]).toMatchObject({ health: 0, downFor: 0, sliced: true, windup: null });
    expect(downed).toBe(1);
  });

  it('leaves alone an enemy that is already down, and returns the same list then', () => {
    const shot = down(start());
    const again = sliceEnemies(shot, [0]);

    expect(again.downed).toBe(0);
    expect(again.enemies).toBe(shot);
    expect(shot[0].sliced).toBe(false);
  });

  it('counts as going down, like being shot does', () => {
    const before = start();

    expect(newlyDown(before, sliceEnemies(before, [0]).enemies)).toHaveLength(1);
  });

  it('brings the enemy back whole after the respawn delay', () => {
    const cut = sliceEnemies(start(), [0]).enemies;
    const back = run(cut, { steps: Math.ceil(ENEMY_TUNING.respawnDelay / DT) + 2, player: farAway })
      .enemies[0];

    expect(back.downFor).toBeNull();
    expect(back.sliced).toBe(false);
    expect(back.health).toBe(ENEMY_TUNING.maxHealth);
  });
});

describe('hitEnemies', () => {
  it('costs one health per hit, flashes the enemy, and sends it looking for the shooter', () => {
    const { enemies, downed } = hitEnemies(start(), [0], at(-15, 5));

    expect(enemies[0].health).toBe(ENEMY_TUNING.maxHealth - 1);
    expect(enemies[0].hurt).toBe(ENEMY.hurtFlash);
    expect(enemies[0].mood).toBe('search');
    expect(enemies[0].lastSeen).toEqual(at(-15, 5));
    expect(downed).toBe(0);
  });

  it('brings the enemy down on its last health, counting it once', () => {
    const { enemies, downed } = hitEnemies(
      start(),
      Array.from({ length: ENEMY_TUNING.maxHealth + 2 }, () => 0),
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
    const later = run(downed, { steps: 30 }).enemies;

    expect(later[0].position).toEqual(downed[0].position);
    expect(enemyTargets(later)).toEqual([]);
  });

  it('comes back at the start of its patrol, calm and at full health, after the delay', () => {
    const downed = down(run(start(), { steps: 60 }).enemies);
    const before = run(downed, { steps: Math.floor(ENEMY_TUNING.respawnDelay / DT) - 2 }).enemies;

    expect(before[0].downFor).not.toBeNull();

    const [back] = run(before, { steps: 3 }).enemies;
    expect(back).toMatchObject({
      downFor: null,
      health: ENEMY_TUNING.maxHealth,
      mood: 'patrol',
      age: 0,
    });
    expect(back.position).toEqual(at(0, 0));
  });

  it('does not come back on top of the player', () => {
    const downed = down(start());
    const [still] = run(downed, {
      steps: Math.ceil(ENEMY_TUNING.respawnDelay / DT) + 30,
      player: standing(0, 0, false),
    }).enemies;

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
    expect(newlyDown(after, run(after, { steps: 1 }).enemies)).toEqual([]);
  });

  it('names nobody when an enemy is only hurt, or nothing happened', () => {
    const before = two();

    expect(newlyDown(before, hitEnemies(before, [0], at(0, 0)).enemies)).toEqual([]);
    expect(newlyDown(before, before)).toEqual([]);
  });
});

describe('tuning', () => {
  const tuned = (changes: Partial<EnemyTuning>): EnemyTuning => ({ ...ENEMY_TUNING, ...changes });
  const retuned = (changes: Partial<EnemyTuning>): EnemyWorld => ({
    ...open,
    tuning: tuned(changes),
  });

  it('starts enemies with the health the tuning gives them', () => {
    const [enemy] = createEnemies(open.level.enemies, tuned({ maxHealth: 7 }));

    expect(enemy.health).toBe(7);
  });

  it('patrols at the tuned speed', () => {
    const { enemies } = run(start(), {
      steps: 60,
      player: farAway,
      where: retuned({ patrolSpeed: 4 }),
    });

    expect(enemies[0].position.x).toBeCloseTo(4);
  });

  it('spots the player from as far as its sight range, and no further', () => {
    // Straight ahead of it (it faces +x), 30 away: past the default range.
    const player = standing(30, 0);

    expect(run(start(), { steps: 2, player }).enemies[0].mood).toBe('patrol');
    expect(
      run(start(), { steps: 2, player, where: retuned({ sightRange: 35 }) }).enemies[0].mood,
    ).toBe('chase');
  });

  it('comes back after the tuned respawn time', () => {
    const quick = retuned({ respawnDelay: 1.5 });
    const downed = down(start());

    expect(
      run(downed, { steps: Math.floor(1.5 / DT) - 2, player: farAway, where: quick }).enemies[0]
        .downFor,
    ).not.toBeNull();
    expect(
      run(downed, { steps: Math.ceil(1.5 / DT) + 2, player: farAway, where: quick }).enemies[0]
        .downFor,
    ).toBeNull();
  });

  it('respawns with the tuned health', () => {
    const tough = retuned({ maxHealth: 6 });
    const back = run(down(start()), {
      steps: Math.ceil(ENEMY_TUNING.respawnDelay / DT) + 2,
      player: farAway,
      where: tough,
    });

    expect(back.enemies[0].health).toBe(6);
  });

  it('lets a bolt fly as far whatever its speed', () => {
    const slow = boltLifetime(tuned({ boltSpeed: 5 })) * 5;
    const fast = boltLifetime(tuned({ boltSpeed: 50 })) * 50;

    expect(slow).toBeCloseTo(fast);
    expect(slow).toBeGreaterThan(40);
  });
});

describe('retuneEnemies', () => {
  const three = ENEMY_TUNING;
  const five: EnemyTuning = { ...ENEMY_TUNING, maxHealth: 5 };
  const one: EnemyTuning = { ...ENEMY_TUNING, maxHealth: 1 };

  it('gives enemies that are up the health they gain or lose', () => {
    const enemies = hitEnemies(start(), [0], at(0, 0)).enemies;

    expect(retuneEnemies(enemies, three, five)[0].health).toBe(4);
    expect(retuneEnemies(start(), three, five)[0].health).toBe(5);
  });

  it('never leaves an enemy at 0 or over the new maximum', () => {
    const hurt = hitEnemies(start(), [0, 0], at(0, 0)).enemies;

    expect(retuneEnemies(hurt, three, one)[0].health).toBe(1);
    expect(retuneEnemies(start(), five, three)[0].health).toBeLessThanOrEqual(3);
  });

  it('leaves enemies that are down alone, and changes nothing when health is not retuned', () => {
    const downed = down(start());
    const enemies = start();

    expect(retuneEnemies(downed, three, five)[0]).toBe(downed[0]);
    expect(retuneEnemies(enemies, three, { ...three, chaseSpeed: 5 })).toBe(enemies);
  });
});
