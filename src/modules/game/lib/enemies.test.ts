import { describe, expect, it } from 'vitest';
import { backblastOf, inBackblast } from '@/modules/game/lib/backblast';
import { damageEnemies, type EnemiesHarmed } from '@/modules/game/lib/damage';
import {
  boltLifetime,
  chestOf,
  createEnemies,
  createEnemyWorld,
  kindOf,
  type Roster,
  ENEMY,
  type Enemy,
  type EnemyKind,
  type EnemyShot,
  type EnemyTuning,
  type EnemyTunings,
  enemyBox,
  type EnemyWorld,
  type EnemyMode,
  enemyTargets,
  newlyDown,
  type Noise,
  offItsFeet,
  type PlayerView,
  retuneEnemies,
  rollType,
  spawningTypes,
  spawnPercents,
  stepEnemies,
  type StepEnemiesResult,
  throwEnemies,
} from '@/modules/game/lib/enemies';
import { intervalOf } from '@/modules/game/lib/fire';
import {
  everyKind,
  TEST_BRUTE,
  TEST_CANNON,
  TEST_CONTENT,
  TEST_GUN,
  TEST_HOLD,
  TEST_LAUNCHER,
  TEST_RIFLE,
  TEST_BACKBLAST_ROCKETS,
  TEST_ROCKETS,
  TEST_ROSTER,
  TEST_TUNING,
} from '@/modules/game/lib/fixtures';
import type { Block, Level, Vec3 } from '@/modules/game/lib/level';
import { wrapAngle } from '@/modules/game/lib/orbit';
import { overlaps, playerBox } from '@/modules/game/lib/physics';
import { clearLine } from '@/modules/game/lib/ray';
import type { LauncherTuning } from '@/modules/game/lib/rockets';
import { averageSpeed } from '@/modules/game/lib/rocketSight';
import { EMPTY_FLIGHT, launch, type Shot, stepFlight } from '@/modules/game/lib/shooting';
import { leadAim } from '@/modules/game/lib/tactics';
import { length, sub } from '@/modules/game/lib/vec3';
import { aimWeapon, muzzleOf } from '@/modules/game/lib/weapon';
import { carriedBy } from '@/modules/game/lib/weaponRegistry';

/** Every type's numbers, frozen (`lib/fixtures.ts`): retuning the game changes no test here. */
const TUNINGS = TEST_TUNING.enemies;
const SOLDIER = TUNINGS.enemyType1;

/** The two types, each with its share as given. */
function shared(one: number, two: number): Roster {
  const [first, second] = TEST_ROSTER;
  return [
    { ...first, tuning: { ...first.tuning, share: one } },
    { ...second, tuning: { ...second.tuning, share: two } },
  ];
}

const DT = 1 / 60;

function at(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

interface BlockParams {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

function block({ minX, minZ, maxX, maxZ }: BlockParams): Block {
  return {
    min: { x: minX, y: 0, z: minZ },
    max: { x: maxX, y: 3, z: maxZ },
    kind: 'block',
    color: '#000',
  };
}

/** A world with one enemy pacing 10 units along x (facing +x at the start). */
function world(blocks: Block[] = [], patrols: Vec3[][] = [[at(0, 0), at(10, 0)]]): EnemyWorld {
  const level: Level = {
    halfExtent: 30,
    spawn: at(0, 0),
    blocks,
    enemies: patrols.map((patrol) => ({ patrol })),
  };
  // Every type tuned as the first: which type each enemy rolls changes nothing here.
  return createEnemyWorld(level, everyKind(SOLDIER));
}

const open = world();
/** Out of sight range: the enemy can't know about it. */
const farAway: PlayerView = { position: at(0, -28), alive: true };

function standing(x: number, z: number, alive = true): PlayerView {
  return { position: at(x, z), alive };
}

interface RunParams {
  steps: number;
  player?: PlayerView;
  where?: EnemyWorld;
  noises?: Noise[];
  mode?: EnemyMode;
}

function run(
  enemies: Enemy[],
  { steps, player = farAway, where = open, noises = [], mode }: RunParams,
): StepEnemiesResult {
  let next = enemies;
  const shots: EnemyShot[] = [];
  for (let i = 0; i < steps; i++) {
    // What was heard is heard once, on the first step.
    const result = stepEnemies(next, {
      world: where,
      player,
      dt: DT,
      noises: i === 0 ? noises : [],
      mode,
    });
    next = result.enemies;
    shots.push(...result.shots);
  }
  return { enemies: next, shots };
}

function flat(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** Whether an enemy standing at `position` has a clear line to a player standing at `player`. */
function hasLine(position: Vec3, player: Vec3, where: EnemyWorld): boolean {
  return clearLine({ ...position, y: ENEMY.eyeHeight }, chestOf(player), where.level.blocks);
}

interface SkirmishParams {
  from: Vec3;
  velocity: Vec3;
  seconds: number;
  where?: EnemyWorld;
  enemies?: Enemy[];
  turn?: (velocity: Vec3) => Vec3;
  each?: (enemies: Enemy[], player: Vec3) => void;
}

/** A bolt fired in a skirmish, with where the player was and how they moved as it left. */
interface FiredBolt {
  shot: Shot;
  player: Vec3;
  velocity: Vec3;
}

/** How a skirmish ended: the enemies, the bolts fired, and which of them hit. */
interface Skirmish {
  enemies: Enemy[];
  fired: FiredBolt[];
  hits: number[];
}

/**
 * A fight against a player who moves: from `from` at `velocity`, which `turn` may change when a
 * bolt leaves. The bolts fly, and those that reach the player are counted. `each` sees every step.
 */
function skirmish({
  from,
  velocity,
  seconds,
  where = open,
  enemies = createEnemies(where),
  turn = (v: Vec3) => v,
  each = () => {},
}: SkirmishParams): Skirmish {
  let next = enemies;
  let position = from;
  let moving = velocity;
  let bolts = EMPTY_FLIGHT;
  const fired: FiredBolt[] = [];
  /** For each bolt that hit, which one it was (0 = the first fired). */
  const hits: number[] = [];
  const launched = new Map<number, number>();

  for (let step = 0; step < Math.round(seconds / DT); step++) {
    const result = stepEnemies(next, {
      world: where,
      player: { position, alive: true, velocity: moving },
      dt: DT,
    });
    next = result.enemies;

    for (const shot of result.shots) {
      launched.set(bolts.nextId, fired.length);
      fired.push({ shot, player: position, velocity: moving });
      bolts = launch(bolts, shot, kindOf(where.roster, shot.type).weapon.speed).state;
      moving = turn(moving);
    }

    position = { x: position.x + moving.x * DT, y: 0, z: position.z + moving.z * DT };

    const before = bolts.projectiles;
    const flown = stepFlight(bolts, {
      level: where.level,
      dt: DT,
      targets: [{ id: 0, ...playerBox(position) }],
      lifetime: boltLifetime(where.roster[0].weapon),
    });
    bolts = flown.state;
    if (flown.hits.length > 0) {
      // Whichever bolts are gone without having grown old are the ones that landed.
      for (const bolt of before) {
        const gone = !bolts.projectiles.some((other) => other.id === bolt.id);
        if (gone && bolt.age + DT < boltLifetime(where.roster[0].weapon) && bolt.position.y > 0.2) {
          hits.push(launched.get(bolt.id) ?? -1);
        }
      }
    }
    each(next, position);
  }

  return { enemies: next, fired, hits };
}

/** What one of her shots takes off an enemy: her test gun's damage. */
const SHOT = TEST_GUN.tuning.damage;

/** How many of her shots it takes to down a soldier (`SOLDIER`). */
const SHOTS_TO_DOWN = Math.ceil(SOLDIER.health / SHOT);

/** One of her shots on the enemy of each id in `ids` (an id twice: two shots), from `from`. */
function shoot(enemies: Enemy[], ids: readonly number[], from: Vec3): EnemiesHarmed {
  return damageEnemies(
    enemies,
    ids.map((id) => ({ to: id, amount: SHOT, kind: 'shot', from })),
  );
}

/** The laser's cut through enemy `id`, as the step makes it. */
function cut(enemies: Enemy[], id: number): Enemy[] {
  return damageEnemies(enemies, [{ to: id, amount: Infinity, kind: 'cut', from: null }]).enemies;
}

function down(enemies: Enemy[]): Enemy[] {
  const hits = Array.from({ length: SHOTS_TO_DOWN }, () => 0);
  return shoot(enemies, hits, at(0, 0)).enemies;
}

const start = () => createEnemies(open);

describe('createEnemies', () => {
  it('puts each enemy at the start of its patrol, at full health, facing the next point', () => {
    const [enemy] = start();

    expect(enemy).toMatchObject({
      id: 0,
      health: SOLDIER.health,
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

    expect(enemy.position.x).toBeCloseTo(SOLDIER.patrolSpeed);
    expect(enemy.position.z).toBeCloseTo(0);
  });

  it('pauses at each point, then walks back', () => {
    const toFarEnd = Math.ceil(10 / SOLDIER.patrolSpeed / DT);
    const [arrived] = run(start(), { steps: toFarEnd }).enemies;

    expect(arrived.position.x).toBe(10);
    expect(arrived.waypoint).toBe(0);

    const [waiting] = run([arrived], { steps: Math.floor(ENEMY.pause / DT) - 1 }).enemies;
    expect(waiting.position.x).toBe(10);

    const [walking] = run([waiting], { steps: 30 }).enemies;
    expect(walking.position.x).toBeLessThan(10);
    expect(walking.facing).toBeCloseTo(-Math.PI / 2);
  });

  it('looks round at each patrol point: the way it will go next, then to either side', () => {
    const toFarEnd = Math.ceil(10 / SOLDIER.patrolSpeed / DT);
    let enemies = run(start(), { steps: toFarEnd }).enemies;
    const looks: number[] = [];

    for (let i = 0; i < Math.floor(ENEMY.pause / DT) - 1; i++) {
      enemies = run(enemies, { steps: 1 }).enemies;
      expect(enemies[0].position.x).toBe(10);
      // Its next point is back along -x.
      looks.push(wrapAngle(enemies[0].facing - -Math.PI / 2));
    }

    expect(looks[0]).toBeCloseTo(0, 0);
    expect(Math.max(...looks)).toBeGreaterThan(0.6);
    expect(Math.min(...looks)).toBeLessThan(-0.6);
  });

  it('finds its way round a block on its route, never walking into it', () => {
    const wall = block({ minX: 4, minZ: -3, maxX: 5, maxZ: 3 });
    const walled = world([wall]);
    let enemies = createEnemies(walled);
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
    const enemies = createEnemies(walled);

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
    const enemies = createEnemies(pair);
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

  it('backs off from a player too close, still facing them', () => {
    // Right on top of it: the nearest place to fight from is further than it would walk to.
    const player = standing(1.2, 0);
    const [before] = run(start(), { steps: 29, player }).enemies;
    const [enemy] = run([before], { steps: 1, player }).enemies;

    expect(enemy.position.x).toBeLessThan(-0.5);
    expect(enemy.facing).toBeCloseTo(
      Math.atan2(player.position.x - enemy.position.x, player.position.z - enemy.position.z),
    );
    // A step back, not a run with its back turned.
    expect(flat(enemy.position, before.position) / DT).toBeCloseTo(SOLDIER.strafeSpeed);
  });

  it('takes a place at fighting distance with a clear line of fire, and faces the player', () => {
    const player = standing(20, 0);
    let enemies = start();

    for (let i = 0; i < 60 * 6 && enemies[0].held < 0.2; i++) {
      enemies = run(enemies, { steps: 1, player }).enemies;
    }

    const [enemy] = enemies;
    const distance = flat(enemy.position, player.position);

    expect(enemy.held).toBeGreaterThanOrEqual(0.2);
    expect(distance).toBeGreaterThanOrEqual(ENEMY.nearRange);
    expect(distance).toBeLessThanOrEqual(ENEMY.farRange);
    expect(hasLine(enemy.position, player.position, open)).toBe(true);
    expect(enemy.facing).toBeCloseTo(
      Math.atan2(player.position.x - enemy.position.x, player.position.z - enemy.position.z),
    );
  });

  it('moves to another place after each bolt, and can shoot from there too', () => {
    const player = standing(9, 0);
    let enemies = start();
    let shots: Shot[] = [];

    while (shots.length === 0) {
      ({ enemies, shots } = run(enemies, { steps: 1, player }));
    }

    const firedFrom = enemies[0].position;
    const [later] = run(enemies, { steps: 90, player }).enemies;

    expect(flat(later.position, firedFrom)).toBeGreaterThan(2);
    expect(flat(later.position, player.position)).toBeGreaterThanOrEqual(ENEMY.nearRange - 0.5);
    expect(hasLine(later.position, player.position, open)).toBe(true);
  });

  it('moves when it is hit, rather than stand there to be hit again', () => {
    // Slow to fire, so nothing else sends it off.
    const patient: EnemyWorld = {
      ...open,
      roster: everyKind({ ...SOLDIER, fireInterval: 6 }),
    };
    const player = standing(10, 0);
    let enemies = createEnemies(patient);
    const until = (done: () => boolean) => {
      for (let i = 0; i < 60 * 8 && !done(); i++) {
        enemies = run(enemies, { steps: 1, player, where: patient }).enemies;
      }
      expect(done()).toBe(true);
    };

    // Until it has fired once, set off for another place and settled there.
    until(() => enemies[0].cooldown > 3);
    until(() => enemies[0].held === 0);
    until(() => enemies[0].held >= 0.2);

    const stood = enemies[0].position;
    const [unhurt] = run(enemies, { steps: 45, player, where: patient }).enemies;
    const [hit] = run(shoot(enemies, [0], at(10, 0)).enemies, {
      steps: 45,
      player,
      where: patient,
    }).enemies;

    expect(flat(unhurt.position, stood)).toBeLessThan(0.1);
    expect(hit.mood).toBe('chase');
    expect(flat(hit.position, stood)).toBeGreaterThan(1.5);
  });

  it('does not stand in one place for long, even when it is not about to fire', () => {
    const patient: EnemyWorld = {
      ...open,
      roster: everyKind({ ...SOLDIER, fireInterval: 30 }),
    };
    const player = standing(10, 0);
    let enemies = createEnemies(patient);
    const until = (done: () => boolean) => {
      for (let i = 0; i < 60 * 8 && !done(); i++) {
        enemies = run(enemies, { steps: 1, player, where: patient }).enemies;
      }
      expect(done()).toBe(true);
    };

    // After its one bolt it settles somewhere, with a long wait ahead of it.
    until(() => enemies[0].cooldown > 20);
    until(() => enemies[0].held === 0);
    until(() => enemies[0].held >= 0.2);

    const stood = enemies[0].position;
    const [later] = run(enemies, { steps: 60 * 4, player, where: patient }).enemies;

    expect(flat(later.position, stood)).toBeGreaterThan(2);
    expect(hasLine(later.position, player.position, patient)).toBe(true);
  });

  it('moves to get its line of fire back when the player steps behind a block', () => {
    // From where it stands the wall hides anyone north of the line between them.
    const walled = world([block({ minX: 5, minZ: 1, maxX: 6, maxZ: 14 })]);
    let enemies = createEnemies(walled);
    let position = at(10, 0);
    let unseenFor = 0;
    let longest = 0;

    for (let i = 0; i < 60 * 5; i++) {
      // A moment in view, then three steps to the side, behind the wall.
      const velocity = { x: 0, y: 0, z: i > 12 && position.z < 3 ? 6 : 0 };
      position = { ...position, z: position.z + velocity.z * DT };
      enemies = stepEnemies(enemies, {
        world: walled,
        player: { position, alive: true, velocity },
        dt: DT,
      }).enemies;

      expect(enemies[0].mood, `at ${(i * DT).toFixed(2)} s`).toBe('chase');
      unseenFor = hasLine(enemies[0].position, position, walled) ? 0 : unseenFor + DT;
      longest = Math.max(longest, unseenFor);
    }

    // It did lose sight of them, and got it back before its hunch ran out.
    expect(longest).toBeGreaterThan(0.3);
    expect(longest).toBeLessThan(ENEMY.intuition);
    expect(hasLine(enemies[0].position, position, walled)).toBe(true);
  });

  it('keeps a line of fire among blocks: wherever it stands to shoot, it can', () => {
    // A pillar on either side of where it stands: a blind sidestep would hide the player.
    const pillars = world([
      block({ minX: 4, minZ: 1.5, maxX: 5, maxZ: 5 }),
      block({ minX: 4, minZ: -5, maxX: 5, maxZ: -1.5 }),
    ]);
    const player = standing(11, 0);
    let enemies = createEnemies(pillars);
    let bolts = 0;
    /** Where it stood still, each step it did. */
    const stood: Vec3[] = [];

    for (let i = 0; i < 60 * 15; i++) {
      const result = stepEnemies(enemies, { world: pillars, player, dt: DT });
      enemies = result.enemies;
      bolts += result.shots.length;

      expect(enemies[0].mood, `at ${(i * DT).toFixed(2)} s`).toBe('chase');
      stood.push(...(enemies[0].held > 0 ? [enemies[0].position] : []));
    }

    expect(bolts).toBeGreaterThanOrEqual(4);
    expect(stood.length).toBeGreaterThan(60);
    expect(stood.filter((place) => !hasLine(place, player.position, pillars))).toEqual([]);
  });

  it('spreads round the player instead of queueing up', () => {
    const squad = world(
      [],
      [
        [at(20, 0), at(21, 0)],
        [at(22, 2), at(23, 2)],
        [at(22, -2), at(23, -2)],
        [at(24, 0), at(25, 0)],
      ],
    );
    const player = standing(0, 0);
    // They hear a shot and turn to it.
    const { enemies } = run(createEnemies(squad), {
      steps: 60 * 8,
      player,
      where: squad,
      noises: [{ kind: 'gunfire', at: player.position }],
    });
    const bearings = enemies
      .map((enemy) => Math.atan2(enemy.position.x, enemy.position.z))
      .sort((a, b) => a - b);

    for (const enemy of enemies) {
      expect(enemy.mood).toBe('chase');
      expect(flat(enemy.position, player.position)).toBeLessThanOrEqual(ENEMY.farRange + 0.5);
    }
    for (let i = 1; i < bearings.length; i++) {
      expect(bearings[i] - bearings[i - 1]).toBeGreaterThan(0.25);
    }
    expect(bearings[bearings.length - 1] - bearings[0]).toBeGreaterThan(0.9);
  });

  it('holds its fire while a friend is in the way', () => {
    // Rooted to the spot, one behind the other, the player straight ahead of both.
    const rooted = everyKind({ ...SOLDIER, patrolSpeed: 0, chaseSpeed: 0, strafeSpeed: 0 });
    const queue: EnemyWorld = {
      ...world(
        [],
        [
          [at(0, 0), at(1, 0)],
          [at(4, 0), at(5, 0)],
        ],
      ),
      roster: rooted,
    };
    const alone: EnemyWorld = { ...open, roster: rooted };
    const player = standing(12, 0);
    const together = run(createEnemies(queue), {
      steps: 60 * 10,
      player,
      where: queue,
    });

    expect(together.shots.length).toBeGreaterThanOrEqual(3);
    for (const shot of together.shots) {
      expect(shot.origin.x, 'only the one in front fires').toBeGreaterThan(4);
    }
    // With nobody in front of it, the one behind does fire.
    expect(
      run(createEnemies(alone), { steps: 60 * 10, player, where: alone }).shots.length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('winds up after a moment to react, then fires a bolt at the player', () => {
    const player = standing(9, 0);
    const beforeFirst = Math.floor((ENEMY.reaction + SOLDIER.windup) / DT) - 2;
    const early = run(start(), { steps: beforeFirst, player });

    expect(early.shots).toEqual([]);
    expect(early.enemies[0].windup).not.toBeNull();

    const { shots } = run(early.enemies, { steps: 4, player });
    expect(shots).toHaveLength(1);
    expect(shots[0].target).toEqual(chestOf(player.position));
    expect(shots[0].by).toBe(early.enemies[0].id);
  });

  it('fires from the muzzle of its weapon: held on its right, pointed at the player', () => {
    const player = standing(9, 0);
    const beforeFirst = Math.floor((ENEMY.reaction + SOLDIER.windup) / DT) - 2;
    // Planted while it winds up: it fires from where it stands now.
    const [enemy] = run(start(), { steps: beforeFirst, player }).enemies;
    const { shots } = run([enemy], { steps: 4, player });
    const hold = TEST_HOLD;
    const held = aimWeapon({
      feet: enemy.position,
      facing: enemy.facing,
      target: chestOf(player.position),
      hold,
    });

    expect(shots[0].origin).toEqual(muzzleOf(held, hold));
    // Facing the player along +x, its right is +z; and its weapon is about level, at its eye.
    expect(held.pivot.z - enemy.position.z).toBeCloseTo(hold.side);
    expect(shots[0].origin.x - enemy.position.x).toBeCloseTo(hold.forward + hold.length, 1);
    expect(shots[0].origin.y).toBeCloseTo(ENEMY.eyeHeight, 1);
  });

  it('holds its fire while its weapon is still behind the corner it looks round', () => {
    // A wall just to its right: its eye sees the player past the end of it, its weapon does not.
    const corner = world([block({ minX: 1.5, minZ: 0.03, maxX: 2.5, maxZ: 3 })]);
    const player = standing(9, 0);
    const chest = chestOf(player.position);
    const muzzle = (enemy: Enemy) => {
      const hold = TEST_HOLD;
      return muzzleOf(
        aimWeapon({ feet: enemy.position, facing: enemy.facing, target: chest, hold }),
        hold,
      );
    };
    // Already after the player, and ready to shoot the moment it can.
    let enemies: Enemy[] = createEnemies(corner).map((enemy) => ({
      ...enemy,
      facing: Math.PI / 2,
      mood: 'chase',
      lastSeen: player.position,
      cooldown: 0,
    }));
    const shots: EnemyShot[] = [];
    /** Steps it spent winding up with its weapon still behind the wall. */
    let blind = 0;

    expect(hasLine(enemies[0].position, player.position, corner)).toBe(true);
    expect(clearLine(muzzle(enemies[0]), chest, corner.level.blocks)).toBe(false);

    for (let step = 0; step < 60 * 10; step++) {
      const result = stepEnemies(enemies, { world: corner, player, dt: DT });
      enemies = result.enemies;
      shots.push(...result.shots);
      const [enemy] = enemies;
      const windingUp = enemy.windup !== null;
      blind += windingUp && !clearLine(muzzle(enemy), chest, corner.level.blocks) ? 1 : 0;
    }

    // Winding up, its weapon always had the line its bolt would take.
    expect(blind).toBe(0);

    // It came out from behind the wall and shot: no bolt was sent into it.
    expect(shots.length).toBeGreaterThanOrEqual(2);
    for (const shot of shots) {
      expect(clearLine(shot.origin, shot.target, corner.level.blocks)).toBe(true);
    }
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
    let enemies = createEnemies(crowd);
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
        SOLDIER.volleyGap + SOLDIER.windup - DT,
      );
    }
  });

  it('goes to search where it last saw the player, then gives up and patrols', () => {
    const spotted = run(start(), { steps: 5, player: standing(15, 0) }).enemies;
    expect(spotted[0].mood).toBe('chase');

    // Gone, to somewhere it could not have walked to: for a moment it still thinks it knows.
    const puzzled = run(spotted, { steps: 5, player: farAway }).enemies;
    expect(puzzled[0].mood).toBe('chase');
    expect(puzzled[0].lastSeen).toEqual(at(15, 0));

    const searching = run(puzzled, {
      steps: Math.ceil(ENEMY.intuition / DT),
      player: farAway,
    }).enemies;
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

describe('taking cover', () => {
  // A wall beside where the enemy stands, between the ground behind it and the player.
  const wall = block({ minX: 1.5, minZ: 1.5, maxX: 2.5, maxZ: 6 });
  const walled = world([wall], [[at(0, 0), at(1, 0)]]);
  const player = standing(10, 0);
  const inView = (enemy: Enemy, where: EnemyWorld, from: Vec3 = player.position) =>
    hasLine(enemy.position, from, where);

  interface WatchParams {
    where: EnemyWorld;
    seconds: number;
    enemies?: Enemy[];
    target?: PlayerView;
  }

  /** A bolt fired while watching: the step it left on, and who fired it. */
  interface Volley {
    at: number;
    by: number;
  }

  /** What was watched: the enemies at the end, and for each step who was in view and where. */
  interface Watched {
    enemies: Enemy[];
    views: boolean[][];
    places: Vec3[][];
    fired: Volley[];
  }

  /**
   * A fight for `seconds`: the bolts fired, and for each step where each enemy was and whether
   * it was in view.
   */
  function watch({
    where,
    seconds,
    enemies = createEnemies(where),
    target = player,
  }: WatchParams): Watched {
    let next = enemies;
    const views: boolean[][] = [];
    const places: Vec3[][] = [];
    const fired: Volley[] = [];

    for (let step = 0; step < Math.round(seconds / DT); step++) {
      const result = stepEnemies(next, { world: where, player: target, dt: DT });
      next = result.enemies;
      views.push(next.map((enemy) => inView(enemy, where, target.position)));
      places.push(next.map((enemy) => enemy.position));

      for (const shot of result.shots) {
        // Whoever is nearest the muzzle fired it.
        const gaps = next.map((enemy) => flat(enemy.position, shot.origin));
        fired.push({ at: step * DT, by: gaps.indexOf(Math.min(...gaps)) });
      }
    }

    return { enemies: next, views, places, fired };
  }

  it('steps out of sight behind a wall between bolts, and comes back out to shoot', () => {
    const { views, places, fired } = watch({ where: walled, seconds: 24 });
    const hidden = views.filter(([seen]) => !seen).length / views.length;
    /** For each bolt after the first: how far it had come from where it last hid, or -1. */
    const cameOut: number[] = [];

    for (const [index, bolt] of fired.slice(0, -1).entries()) {
      const from = Math.round(bolt.at / DT);
      const until = Math.round(fired[index + 1].at / DT);
      const lastHidden = views
        .slice(from, until)
        .map(([seen]) => seen)
        .lastIndexOf(false);

      cameOut.push(lastHidden < 0 ? -1 : flat(places[from + lastHidden][0], places[until][0]));
    }

    // It spends a good part of the fight where it cannot be shot...
    expect(hidden).toBeGreaterThan(0.25);
    // ...and still fires about as often as one standing in the open would.
    expect(fired.length).toBeGreaterThanOrEqual(8);
    // Out, shoot, back: after every bolt it went out of sight, and came out for the next a step
    // or two from where it hid, not somewhere across the floor.
    expect(Math.min(...cameOut)).toBeGreaterThan(0);
    expect(Math.max(...cameOut)).toBeLessThan(2.5);
  });

  it('comes back out the short way: its next bolt is from where the last one was', () => {
    // A pillar to step behind, a step or two from where it shoots.
    const pillar = block({ minX: 1.2, minZ: 1, maxX: 2, maxZ: 3.5 });
    const { places, fired } = watch({
      where: world([pillar], [[at(0, 0), at(1, 0)]]),
      seconds: 30,
    });
    const from = fired.map((bolt) => places[Math.round(bolt.at / DT)][0]);
    // Once it has found its corner: how far each bolt was fired from the one before.
    const moved = from.slice(3).map((place, index) => flat(place, from[index + 2]));

    expect(fired.length).toBeGreaterThanOrEqual(10);
    // Having been out of sight, it has no need to move on as one in the open does after a
    // bolt: sent to another place from behind the pillar, it would be a long time unseen.
    expect(Math.max(...moved)).toBeLessThan(1);
  });

  it('does not duck away from a player it has only just spotted: first it shoots', () => {
    let enemies = createEnemies(walled);
    let shots: Shot[] = [];
    const sheltered: boolean[] = [];

    while (shots.length === 0) {
      ({ enemies, shots } = run(enemies, { steps: 1, player, where: walled }));
      sheltered.push(enemies[0].shelter !== null);
    }

    expect(sheltered.slice(0, -1)).not.toContain(true);
  });

  it('stands and fights in the open when there is nothing to get behind', () => {
    const { views, fired } = watch({ where: world([], [[at(0, 0), at(1, 0)]]), seconds: 12 });

    expect(views.every(([seen]) => seen)).toBe(true);
    expect(fired.length).toBeGreaterThanOrEqual(4);
  });

  it('waits its turn out of sight: a group shows a few at a time, and all of them shoot', () => {
    // Five round the player, each with a wall beside it to step behind.
    const walls = [
      block({ minX: 7.5, minZ: 1.5, maxX: 8.5, maxZ: 5 }),
      block({ minX: -8.5, minZ: -5, maxX: -7.5, maxZ: -1.5 }),
      block({ minX: -5, minZ: 7.5, maxX: -1.5, maxZ: 8.5 }),
      block({ minX: 1.5, minZ: -8.5, maxX: 5, maxZ: -7.5 }),
      block({ minX: -6.5, minZ: -10, maxX: -5.5, maxZ: -6.5 }),
    ];
    const ring = world(walls, [
      [at(10, 0), at(9, 0)],
      [at(-10, 0), at(-9, 0)],
      [at(0, 10), at(0, 9)],
      [at(0, -10), at(0, -9)],
      [at(-7, -7), at(-6.3, -6.3)],
    ]);
    const { views, fired } = watch({ where: ring, seconds: 40, target: standing(0, 0) });
    // Once the fight is under way.
    const later = views.slice(60 * 4);
    const showing =
      later.reduce((sum, seen) => sum + seen.filter(Boolean).length, 0) / later.length;
    const each = [0, 1, 2, 3, 4].map((id) => fired.filter((bolt) => bolt.by === id).length);

    expect(showing).toBeLessThan(2.5);
    // They still take turns at the same pace, a bolt a second or so between them...
    expect(fired.length).toBeGreaterThanOrEqual(30);
    // ...and nobody is left behind its wall: whoever has waited longest is next.
    expect(Math.min(...each)).toBeGreaterThanOrEqual(5);
  });

  it('is told where the player is by an ally that sees them, while it waits out of sight', () => {
    // Two that will not shoot again for a long time: one by the wall, one in the open.
    const patient: EnemyWorld = {
      ...world(
        [wall],
        [
          [at(0, 0), at(1, 0)],
          [at(0, -6), at(1, -6)],
        ],
      ),
      roster: everyKind({ ...SOLDIER, fireInterval: 60 }),
    };
    // Past their one bolt each, and the dash behind the wall.
    const settled = watch({ where: patient, seconds: 4 });
    const { enemies, views } = watch({ where: patient, seconds: 5, enemies: settled.enemies });

    expect(settled.fired.length).toBe(2);
    // The one by the wall stays behind it all that time, far longer than it could keep track of
    // the player by itself, and the one with nowhere to go stays in view and keeps it informed.
    expect(views.every(([byWall]) => !byWall)).toBe(true);
    expect(views.every(([, inOpen]) => inOpen)).toBe(true);
    expect(enemies[0].mood).toBe('chase');
    expect(enemies[0].lost).toBeLessThan(0.1);
    expect(enemies[0].lastSeen).toEqual(player.position);
  });

  it('comes out to look when nobody tells it: it never loses track of the player by hiding', () => {
    const patient: EnemyWorld = {
      ...walled,
      roster: everyKind({ ...SOLDIER, fireInterval: 60 }),
    };
    let enemies = createEnemies(patient);
    const views: boolean[] = [];
    const moods = new Set<string>();

    for (let i = 0; i < 60 * 20; i++) {
      enemies = run(enemies, { steps: 1, player, where: patient }).enemies;
      views.push(inView(enemies[0], patient));
      moods.add(enemies[0].mood);
    }

    // On its own it keeps stepping out for a look, so it never has to go searching.
    expect([...moods]).toEqual(['chase']);
    expect(views.slice(60 * 6).some(Boolean)).toBe(true);
    expect(views.slice(60 * 6).some((seen) => !seen)).toBe(true);
  });

  it('gets behind the wall when it is hit, and its next shot waits for that', () => {
    let enemies = createEnemies(walled);
    // Until it is out in view with a shot nearly ready: about to wind up.
    for (let i = 0; i < 60 * 10; i++) {
      const [enemy] = enemies;
      if (
        enemy.aimed > 0 &&
        enemy.cooldown < 0.2 &&
        enemy.windup === null &&
        inView(enemy, walled)
      ) {
        break;
      }
      enemies = run(enemies, { steps: 1, player, where: walled }).enemies;
    }

    expect(enemies[0].cooldown).toBeLessThan(0.2);
    expect(inView(enemies[0], walled)).toBe(true);

    const unhurt = watch({ where: walled, seconds: 1.4, enemies });
    const struck = shoot(enemies, [0], player.position).enemies;
    const hit = watch({ where: walled, seconds: 1.4, enemies: struck });

    expect(unhurt.fired.length).toBe(1);
    expect(struck[0].cooldown).toBe(ENEMY.flinch);
    expect(hit.fired.length).toBe(0);
    expect(hit.views.some(([seen]) => !seen)).toBe(true);
  });

  it('shoots first when it is hit while winding up', () => {
    let enemies = createEnemies(walled);

    while (enemies[0].windup === null) {
      enemies = run(enemies, { steps: 1, player, where: walled }).enemies;
    }

    const struck = shoot(enemies, [0], player.position).enemies;

    expect(struck[0].cooldown).toBe(enemies[0].cooldown);
    expect(watch({ where: walled, seconds: 0.6, enemies: struck }).fired.length).toBe(1);
  });

  it('does not hide from a player who has come close: it backs off, facing them', () => {
    // Fighting, with a while to go before it can shoot again.
    const [fighting] = run(createEnemies(walled), {
      steps: 30,
      player,
      where: walled,
    }).enemies;
    const waiting = [{ ...fighting, cooldown: 1.5, rethink: 0 }];
    const close = standing(5, 0.5);
    const [far] = run(waiting, { steps: 1, player, where: walled }).enemies;
    const [near] = run(waiting, { steps: 1, player: close, where: walled }).enemies;

    expect(fighting.mood).toBe('chase');
    // From a player at fighting distance it makes for the wall...
    expect(far.shelter).not.toBeNull();
    // ...but not from one a few steps away, who would only follow it round.
    expect(flat(near.position, close.position)).toBeLessThan(ENEMY.nearRange);
    expect(near.shelter).toBeNull();
  });
});

describe('closing in', () => {
  // The enemy sees the player from 20 units off. A wall stands beside its way in, near where
  // it will shoot from.
  const beside = block({ minX: 9, minZ: 1, maxX: 10, maxZ: 6 });
  const lane = world([beside], [[at(20, 0), at(19, 0)]]);
  const player = standing(0, 0);
  const seenBy = (target: Vec3, enemy: Enemy, where: EnemyWorld) =>
    hasLine(enemy.position, target, where);
  /** On its way to a hidden place, with where it will shoot from still far off. */
  const onALeg = (enemy: Enemy) =>
    enemy.shelter !== null &&
    enemy.spot !== null &&
    flat(enemy.position, enemy.spot) > ENEMY.advanceBeyond;

  interface ApproachParams {
    where: EnemyWorld;
    seconds: number;
    target?: (time: number) => PlayerView;
  }

  /** Every step's enemies, and who fired each bolt. */
  interface Approach {
    steps: Enemy[][];
    fired: number[];
  }

  /** The first `seconds` of a fight: every step's enemies, and who fired each bolt. */
  function approach({ where, seconds, target = () => player }: ApproachParams): Approach {
    let enemies = createEnemies(where);
    const steps: Enemy[][] = [];
    const fired: number[] = [];

    for (let step = 0; step < Math.round(seconds / DT); step++) {
      const result = stepEnemies(enemies, { world: where, player: target(step * DT), dt: DT });
      enemies = result.enemies;
      steps.push(enemies);

      for (const shot of result.shots) {
        const gaps = enemies.map((enemy) => flat(enemy.position, shot.origin));
        fired.push(gaps.indexOf(Math.min(...gaps)));
      }
    }

    return { steps, fired };
  }

  it('comes up behind a wall on its way in, through its shadow, not across the open', () => {
    const { steps, fired } = approach({ where: lane, seconds: 6 });
    const inView = steps.filter(([enemy]) => seenBy(player.position, enemy, lane)).length * DT;
    const legs = steps.filter(([enemy]) => onALeg(enemy)).map(([enemy]) => enemy.shelter as Vec3);

    // It makes for a place against the far side of the wall...
    expect(legs.length).toBeGreaterThan(0);
    for (const place of legs) {
      expect(place.x).toBeGreaterThan(10.5);
      expect(place.x).toBeLessThan(11.5);
      expect(hasLine(place, player.position, lane)).toBe(false);
    }
    // ...and is out of sight for much of the way: straight across it would be seen throughout.
    expect(inView).toBeLessThan(4);
    // On the way it thinks as often as it does about anything else, not at every step.
    const windsUp = steps.findIndex(([enemy]) => enemy.windup !== null);
    const thoughts = steps.slice(0, windsUp).map(([enemy]) => enemy.rethink);

    expect(windsUp).toBeGreaterThan(0);
    expect(Math.min(...thoughts)).toBeLessThan(ENEMY.rethink / 2);
    // It still fights: a bolt on the way in, and more from by the wall.
    expect(fired.length).toBeGreaterThanOrEqual(3);
  });

  it('goes straight in when there is nothing to come up behind', () => {
    const bare = world([], [[at(20, 0), at(19, 0)]]);
    const { steps, fired } = approach({ where: bare, seconds: 6 });
    const arrived = steps.findIndex(
      ([enemy]) => enemy.spot !== null && flat(enemy.position, enemy.spot) <= ENEMY.arrive,
    );

    expect(steps.some(([enemy]) => enemy.shelter !== null)).toBe(false);
    expect(arrived * DT).toBeGreaterThan(0);
    expect(arrived * DT).toBeLessThan(4);
    expect(fired.length).toBeGreaterThanOrEqual(3);
  });

  it('does not turn aside for a wall that is not on its way', () => {
    // A wall beside where it starts, with somewhere to hide a few steps off, and nothing
    // between it and where it will shoot from.
    const aside = world(
      [block({ minX: 17, minZ: 1.5, maxX: 18, maxZ: 6.5 })],
      [[at(20, 0), at(19, 0)]],
    );
    const { steps } = approach({ where: aside, seconds: 5 });
    const arrived = steps.findIndex(
      ([enemy]) => enemy.spot !== null && flat(enemy.position, enemy.spot) <= ENEMY.arrive,
    );

    expect(arrived).toBeGreaterThan(0);
    expect(steps.slice(0, arrived).some(([enemy]) => enemy.shelter !== null)).toBe(false);
  });

  it('comes out from the hidden place on its way to shoot: it is a step, not a place to wait', () => {
    // One that sees the player, and another behind two walls that it tells: kept informed, the
    // second would have no need to come out if it took the wall for a place to wait at.
    const walls = [
      block({ minX: 18, minZ: 2, maxX: 19, maxZ: 7 }),
      block({ minX: 13, minZ: 1, maxX: 14, maxZ: 6 }),
    ];
    const told = world(walls, [
      [at(13, -2), at(12, -2)],
      [at(23, 4), at(23, 5)],
    ]);
    const { steps, fired } = approach({ where: told, seconds: 8 });
    const second = steps.map((enemies) => enemies[1]);
    const stepped = second.findIndex(onALeg);
    const out = second.findIndex((enemy, index) => index > stepped && enemy.shelter === null);

    // It made for a hidden place on its way, unseen until it left it for where it shoots from...
    expect(stepped).toBeGreaterThan(0);
    expect(out).toBeGreaterThan(stepped);
    expect(second.slice(stepped, out).some((enemy) => seenBy(player.position, enemy, told))).toBe(
      false,
    );
    // ...and went on to shoot.
    expect(second[second.length - 1].mood).toBe('chase');
    expect(fired.filter((by) => by === 1).length).toBeGreaterThanOrEqual(1);
  });

  it('gives up a hidden place the player has moved to see', () => {
    // The player is suddenly far round to one side, where the wall no longer covers the place
    // the enemy was making for.
    const moved = standing(4, -12);
    const target = (time: number) => (time < 0.25 ? player : moved);
    const { steps } = approach({ where: lane, seconds: 0.7, target });
    const before = steps[Math.round(0.2 / DT)][0];
    const after = steps[steps.length - 1][0];

    expect(onALeg(before)).toBe(true);
    expect(hasLine(before.shelter as Vec3, moved.position, lane)).toBe(true);
    // Still a long way from where it will shoot from, and no longer making for that place.
    expect(after.mood).toBe('chase');
    expect(flat(after.position, after.spot as Vec3)).toBeGreaterThan(ENEMY.advanceBeyond);
    expect(after.shelter === null || !hasLine(after.shelter, moved.position, lane)).toBe(true);
  });

  it('goes on choosing where it will shoot from, on its way to a hidden place', () => {
    // The player backs off a little: the wall hides the place it makes for as before, but
    // where it meant to shoot from is out of range now.
    const moved = standing(-1.5, 0);
    const target = (time: number) => (time < 0.25 ? player : moved);
    const { steps } = approach({ where: lane, seconds: 0.7, target });
    const before = steps[Math.round(0.2 / DT)][0];
    const after = steps[steps.length - 1][0];

    expect(onALeg(before)).toBe(true);
    expect(flat(before.spot as Vec3, moved.position)).toBeGreaterThan(ENEMY.farRange);
    expect(onALeg(after)).toBe(true);
    expect(hasLine(after.shelter as Vec3, moved.position, lane)).toBe(false);
    expect(flat(after.spot as Vec3, moved.position)).toBeLessThanOrEqual(ENEMY.farRange);
  });

  it('closes in unseen no longer than it would hide: then it comes out to look', () => {
    // A wall across the way in: from where it starts, a long run in its shadow.
    const across = world(
      [block({ minX: 9, minZ: -2.5, maxX: 10, maxZ: 2.5 })],
      [[at(21, 7), at(20, 7)]],
    );
    const { steps, fired } = approach({ where: across, seconds: 8 });
    const unseen = steps.filter(([enemy]) => !seenBy(player.position, enemy, across)).length * DT;
    // In the shadow, with where it will shoot from still far off.
    const [hidden] = steps.find(
      ([enemy]) => onALeg(enemy) && !seenBy(player.position, enemy, across),
    ) as Enemy[];
    const think = (enemy: Enemy) =>
      stepEnemies([{ ...enemy, rethink: 0 }], { world: across, player, dt: DT }).enemies[0];

    // It goes on up the shadow while it has seen the player lately...
    expect(think(hidden).shelter).not.toBeNull();
    // ...and not once it has been as long without news as it ever hides.
    expect(think({ ...hidden, lost: ENEMY.hideFor }).shelter).toBeNull();
    expect(think({ ...hidden, lost: ENEMY.hideFor }).mood).toBe('chase');
    // So on the whole way in it never loses track.
    expect(steps.some(([enemy]) => enemy.mood === 'search')).toBe(false);
    expect(unseen).toBeGreaterThan(1);
    expect(fired.length).toBeGreaterThanOrEqual(2);
  });
});

describe('the laser', () => {
  const lone = world([], [[at(0, 0), at(1, 0)]]);
  const player = standing(10, 0);
  /** The player with the beam on, from their chest along `to`. */
  const beaming = (to: Vec3): PlayerView => ({
    ...player,
    beam: { from: { ...player.position, y: 1.2 }, to },
  });
  const fromBeam = (enemy: Enemy) => Math.abs(enemy.position.z);

  it('gets out of the way of a beam passing close, and holds its fire meanwhile', () => {
    // Straight through where it stands.
    const through = beaming({ x: -10, y: 1.2, z: 0 });
    const calm = run(createEnemies(lone), { steps: 120, player, where: lone });
    const scared = run(createEnemies(lone), {
      steps: 120,
      player: through,
      where: lone,
    });

    expect(calm.shots.length).toBe(1);
    expect(fromBeam(calm.enemies[0])).toBeLessThan(ENEMY.beamRoom);
    expect(scared.shots.length).toBe(0);
    expect(fromBeam(scared.enemies[0])).toBeGreaterThanOrEqual(ENEMY.beamRoom - 0.1);
    expect(scared.enemies[0].mood).toBe('chase');
  });

  it('gives up a shot it was winding up', () => {
    let enemies = createEnemies(lone);

    while (enemies[0].windup === null) {
      enemies = run(enemies, { steps: 1, player, where: lone }).enemies;
    }

    const through = beaming({ ...enemies[0].position, y: 1.2 });
    const [next] = run(enemies, { steps: 1, player: through, where: lone }).enemies;

    expect(next.windup).toBeNull();
    expect(next.cooldown).toBeGreaterThan(ENEMY.flinch - 0.1);
  });

  it('pays no attention to a beam that passes further off', () => {
    const wide = beaming({ x: -10, y: 1.2, z: 14 });
    const calm = run(createEnemies(lone), { steps: 240, player, where: lone });
    const beside = run(createEnemies(lone), {
      steps: 240,
      player: wide,
      where: lone,
    });

    expect(beside.enemies).toEqual(calm.enemies);
    expect(beside.shots).toEqual(calm.shots);
  });

  it('gets behind a wall from the beam when there is one near', () => {
    const wall = block({ minX: 1.5, minZ: 1.5, maxX: 2.5, maxZ: 6 });
    const walled = world([wall], [[at(0, 0), at(1, 0)]]);
    const through = beaming({ x: -10, y: 1.2, z: 0 });
    const { enemies } = run(createEnemies(walled), {
      steps: 100,
      player: through,
      where: walled,
    });

    expect(hasLine(enemies[0].position, player.position, walled)).toBe(false);
    expect(enemies[0].position.z).toBeGreaterThan(1.5);
  });
});

describe('keeping track of the player', () => {
  // Rooted to the spot, so only the player decides what it can see.
  const rooted = everyKind({ ...SOLDIER, patrolSpeed: 0, chaseSpeed: 0, strafeSpeed: 0 });
  /** A wall north of the line from the enemy to a player at (9, 0): walk north and it hides you. */
  const walled: EnemyWorld = {
    ...world([block({ minX: 6, minZ: 2, maxX: 7, maxZ: 22 })]),
    roster: rooted,
  };

  /** The enemy, where the player got to, and for how long it had not seen them. */
  interface Hiding {
    enemy: Enemy;
    player: Vec3;
    unseenFor: number;
  }

  /** The player seen at (9, 0), then walking north behind the wall for `seconds`. */
  function hides(seconds: number): Hiding {
    let enemies = run(createEnemies(walled), {
      steps: 5,
      player: standing(9, 0),
      where: walled,
    }).enemies;
    let position = at(9, 0);
    let unseenFor = 0;
    const velocity = { x: 0, y: 0, z: 6 };

    for (let i = 0; i < Math.round(seconds / DT); i++) {
      position = { ...position, z: Math.min(20, position.z + velocity.z * DT) };
      enemies = stepEnemies(enemies, {
        world: walled,
        player: { position, alive: true, velocity },
        dt: DT,
      }).enemies;
      unseenFor = hasLine(enemies[0].position, position, walled) ? 0 : unseenFor + DT;
    }

    return { enemy: enemies[0], player: position, unseenFor };
  }

  it('still knows where the player is for a moment after losing sight of them', () => {
    const { enemy, player, unseenFor } = hides(ENEMY.intuition);

    expect(unseenFor).toBeGreaterThan(0.5);
    expect(unseenFor).toBeLessThan(ENEMY.intuition);
    expect(enemy.mood).toBe('chase');
    expect(enemy.lastSeen).toEqual(player);
    expect(enemy.lastMove).toEqual({ x: 0, y: 0, z: 6 });
  });

  it('then loses them, and goes looking where it last knew them to be', () => {
    const { enemy, player } = hides(ENEMY.intuition + 2);

    expect(enemy.mood).toBe('search');
    // Where they were when its hunch ran out, not where they are now.
    expect(flat(enemy.lastSeen as Vec3, player)).toBeGreaterThan(0.5);
    expect((enemy.lastSeen as Vec3).z).toBeGreaterThan(5);
  });

  it('winds up no shot at a player it cannot see', () => {
    const { enemy } = hides(1);

    expect(enemy.windup).toBeNull();
  });

  it('is told where the player is by a friend who sees them, whenever it comes near', () => {
    // A long wall hides the player from the second enemy, which walks up from far away.
    const pair = world(
      [block({ minX: -30, minZ: -6, maxX: 6, maxZ: -5 })],
      [
        [at(0, 0), at(1, 0)],
        [at(-25, -10), at(-2, -10)],
      ],
    );
    const player = standing(9, 0);
    let enemies = createEnemies(pair);
    let toldAt: number | null = null;

    for (let i = 0; i < 60 * 12 && toldAt === null; i++) {
      enemies = stepEnemies(enemies, { world: pair, player, dt: DT }).enemies;
      expect(hasLine(enemies[1].position, player.position, pair)).toBe(false);
      if (enemies[1].mood !== 'patrol') {
        toldAt = flat(enemies[0].position, enemies[1].position);
      }
    }

    expect(enemies[0].mood).toBe('chase');
    expect(enemies[1].mood).toBe('search');
    expect(enemies[1].lastSeen).toEqual(player.position);
    // Not at the start, when it was out of earshot: when it had walked within reach.
    expect(toldAt as number).toBeLessThanOrEqual(ENEMY.alertRange);
    expect(toldAt as number).toBeGreaterThan(ENEMY.alertRange - 1);
  });
});

describe('searching', () => {
  /** Seen at (15, 0) running east, then gone. Every step of the search that follows. */
  function search(): Enemy[] {
    const seen: PlayerView = { ...standing(15, 0), velocity: { x: 6, y: 0, z: 0 } };
    let enemies = run(start(), { steps: 5, player: seen }).enemies;
    const steps: Enemy[] = [];

    for (let i = 0; i < Math.ceil((ENEMY.intuition + ENEMY.memory + 2) / DT); i++) {
      enemies = run(enemies, { steps: 1, player: farAway }).enemies;
      if (enemies[0].mood === 'search') {
        steps.push(enemies[0]);
      }
    }

    expect(enemies[0].mood).toBe('patrol');
    return steps;
  }

  it('checks where the player was last seen, then the way they were going', () => {
    const steps = search();
    const reached = steps.findIndex(
      (enemy) => flat(enemy.position, at(15, 0)) <= ENEMY.searchArrive,
    );

    expect(reached).toBeGreaterThan(0);
    // Further east than where it lost them: where they were running to.
    expect(Math.max(...steps.slice(reached).map((enemy) => enemy.position.x))).toBeGreaterThan(19);
    expect(steps[steps.length - 1].checked).toBeGreaterThanOrEqual(2);
  });

  it('stops at each place and looks one way, then the other', () => {
    const steps = search();
    const looks = steps
      .filter((enemy) => enemy.looking > 0)
      .map((enemy) => wrapAngle(enemy.facing - enemy.gaze));

    expect(Math.max(...looks)).toBeGreaterThan(0.8);
    expect(Math.min(...looks)).toBeLessThan(-0.8);
  });

  it('runs to the first place and goes on to the others at an easier pace', () => {
    const steps = search();
    const speedAt = (index: number) => flat(steps[index].position, steps[index - 1].position) / DT;
    const first = steps.findIndex((enemy, i) => i > 0 && enemy.checked === 0 && speedAt(i) > 0);
    const second = steps.findIndex((enemy, i) => i > 0 && enemy.checked === 1 && speedAt(i) > 0);

    expect(speedAt(first)).toBeCloseTo(SOLDIER.chaseSpeed);
    expect(speedAt(second)).toBeCloseTo(SOLDIER.chaseSpeed * ENEMY.searchPace);
    expect(speedAt(second)).toBeLessThan(speedAt(first) - 0.5);
  });

  it('splits up: a group looks in different places, not all in the same one', () => {
    const trio = world(
      // A wall to hide behind, so there is more to check than open floor.
      [block({ minX: 8, minZ: 3, maxX: 14, maxZ: 4 })],
      [
        [at(0, 0), at(1, 0)],
        [at(0, 3), at(1, 3)],
        [at(0, -3), at(1, -3)],
      ],
    );
    const shot: Noise = { kind: 'gunfire', at: at(11, 0) };
    let enemies = run(createEnemies(trio), {
      steps: 1,
      where: trio,
      noises: [shot],
    }).enemies;
    const visited: Vec3[][] = [[], [], []];

    for (let i = 0; i < Math.ceil(ENEMY.memory / DT); i++) {
      enemies = run(enemies, { steps: 1, where: trio }).enemies;

      const goals = enemies.flatMap((enemy) =>
        enemy.mood === 'search' && enemy.places?.[0] ? [enemy.places[0]] : [],
      );
      // Never two of them on their way to the same place.
      for (const [k, goal] of goals.entries()) {
        for (const other of goals.slice(k + 1)) {
          expect(flat(goal, other)).toBeGreaterThan(ENEMY.samePlace);
        }
      }
      for (const [k, enemy] of enemies.entries()) {
        if (enemy.looking > 0) {
          visited[k].push(enemy.position);
        }
      }
    }

    // Each of them looked somewhere, and nowhere another had looked.
    for (const [k, mine] of visited.entries()) {
      expect(mine.length).toBeGreaterThan(0);
      for (const theirs of visited.slice(k + 1)) {
        for (const place of mine) {
          expect(Math.min(...theirs.map((other) => flat(place, other)))).toBeGreaterThan(
            ENEMY.samePlace,
          );
        }
      }
    }
    expect(enemies.every((enemy) => enemy.mood === 'patrol')).toBe(true);
  });
});

describe('hearing', () => {
  // A wall between the enemy and where the noise is, so that it only hears, and does not see.
  const deaf = world([block({ minX: -6, minZ: -8, maxX: -5, maxZ: 8 })]);
  const behind = at(-10, 0);
  const hidden: PlayerView = { position: behind, alive: true };

  it('comes looking when the player fires nearby', () => {
    const { enemies } = run(createEnemies(deaf), {
      steps: 1,
      player: hidden,
      where: deaf,
      noises: [{ kind: 'gunfire', at: behind }],
    });

    expect(enemies[0].mood).toBe('search');
    expect(enemies[0].lastSeen).toEqual(behind);
  });

  it('does not hear shots too far off, nor any without a noise', () => {
    const far = at(-(ENEMY.earshot + 2), 0);

    expect(
      run(createEnemies(deaf), {
        steps: 1,
        player: { position: far, alive: true },
        where: deaf,
        noises: [{ kind: 'gunfire', at: far }],
      }).enemies[0].mood,
    ).toBe('patrol');
    expect(
      run(createEnemies(deaf), { steps: 1, player: hidden, where: deaf }).enemies[0].mood,
    ).toBe('patrol');
  });

  it('turns and sees a player who fires in plain view behind it', () => {
    // Behind its back and too far to hear footsteps: unnoticed until the shot.
    const player = standing(-10, 0);

    expect(run(start(), { steps: 30, player }).enemies[0].mood).toBe('patrol');
    expect(
      run(start(), { steps: 2, player, noises: [{ kind: 'gunfire', at: player.position }] })
        .enemies[0].mood,
    ).toBe('chase');
  });

  it('comes to look where a friend went down', () => {
    const cry: Noise = { kind: 'cry', at: at(-9, 3) };
    const { enemies } = run(createEnemies(deaf), {
      steps: 1,
      player: hidden,
      where: deaf,
      noises: [cry],
    });

    expect(enemies[0].mood).toBe('search');
    expect(enemies[0].lastSeen).toEqual(cry.at);
    expect(
      run(createEnemies(deaf), {
        steps: 1,
        player: hidden,
        where: deaf,
        noises: [{ kind: 'cry', at: at(-(ENEMY.alertRange + 2), 0) }],
      }).enemies[0].mood,
    ).toBe('patrol');
  });

  it('already searching, follows fresh shots but not a cry: shots say where the player is', () => {
    const searching = run(createEnemies(deaf), {
      steps: 1,
      player: hidden,
      where: deaf,
      noises: [{ kind: 'gunfire', at: behind }],
    }).enemies;
    // Within reach of both kinds of noise, and not where it is already looking.
    const elsewhere = at(-8, 6);
    const after = (noise: Noise) =>
      run(searching, { steps: 1, player: hidden, where: deaf, noises: [noise] }).enemies[0];

    expect(after({ kind: 'cry', at: elsewhere }).lastSeen).toEqual(behind);
    expect(after({ kind: 'gunfire', at: elsewhere }).lastSeen).toEqual(elsewhere);
    // The same news again changes nothing: it carries on with its search.
    expect(after({ kind: 'gunfire', at: at(-10, 1) }).lastSeen).toEqual(behind);
  });

  it('hears nothing once the player is down', () => {
    const { enemies } = run(createEnemies(deaf), {
      steps: 1,
      player: { position: behind, alive: false },
      where: deaf,
      noises: [{ kind: 'gunfire', at: behind }],
    });

    expect(enemies[0].mood).toBe('patrol');
  });
});

describe('aiming', () => {
  // Quick on the trigger, so a few bolts leave while the player is still crossing its view.
  const quick: EnemyWorld = {
    ...open,
    roster: everyKind({ ...SOLDIER, fireInterval: 0.5, windup: 0.2 }),
  };
  /** Across in front of it (it faces +x), in view from the first step. */
  const across = { x: 0, y: 0, z: 6 };
  const crossing = { from: at(10, -12), velocity: across, seconds: 4.5 };

  it('aims ahead of a moving player: short with its first bolts, then where they will be', () => {
    const { fired } = skirmish({ ...crossing, where: quick });

    expect(fired.length).toBeGreaterThanOrEqual(4);
    for (const [k, { shot, player, velocity }] of fired.slice(0, 4).entries()) {
      const chest = chestOf(player);
      const meeting = leadAim({
        origin: shot.origin,
        target: chest,
        velocity,
        speed: quick.roster[0].weapon.speed,
      });
      const share = quick.roster[0].tuning.aimLead * (ENEMY.zeroIn[k] ?? 1);

      expect(meeting.z - chest.z).toBeGreaterThan(1);
      expect(shot.target.z - chest.z, `bolt ${k}`).toBeCloseTo((meeting.z - chest.z) * share);
      expect(shot.target.x).toBeCloseTo(chest.x);
      expect(shot.target.y).toBeCloseTo(chest.y);
    }
  });

  it('leads by how long its rocket takes to get there, when it fires rockets: coasting, then pushed', () => {
    const rocket = {
      speed: TEST_LAUNCHER.tuning.speed,
      radius: TEST_LAUNCHER.shot.width / 2,
      launcher: TEST_ROCKETS,
    };
    const rocketeers: EnemyWorld = {
      ...quick,
      roster: quick.roster.map((kind) => ({ ...kind, weapon: TEST_LAUNCHER.tuning, rocket })),
    };
    const { fired } = skirmish({ ...crossing, where: rocketeers });

    expect(fired.length).toBeGreaterThanOrEqual(4);
    for (const [k, { shot, player, velocity }] of fired.slice(0, 4).entries()) {
      const chest = chestOf(player);
      const meetingAt = (speed: number) =>
        leadAim({ origin: shot.origin, target: chest, velocity, speed }).z - chest.z;
      const flown = averageSpeed(rocket, length(sub(chest, shot.origin)));
      const share = quick.roster[0].tuning.aimLead * (ENEMY.zeroIn[k] ?? 1);

      expect(shot.target.z - chest.z, `rocket ${k}`).toBeCloseTo(meetingAt(flown) * share);
      // Not as far ahead as for a bolt as slow as it leaves the tube: its motor speeds it up.
      expect(meetingAt(flown)).toBeLessThan(meetingAt(rocket.speed));
    }
  });

  it('misses with its first bolts, then hits a player who keeps running the same way', () => {
    const { fired, hits } = skirmish({ ...crossing, where: quick });

    expect(fired.length).toBeGreaterThanOrEqual(4);
    expect(hits).not.toContain(0);
    expect(hits.filter((bolt) => bolt >= ENEMY.zeroIn.length).length).toBeGreaterThanOrEqual(2);
  });

  it('misses a player who turns round when the bolt leaves', () => {
    const { fired, hits } = skirmish({
      from: at(10, -4),
      velocity: across,
      seconds: 8,
      where: quick,
      turn: (velocity) => ({ ...velocity, z: -velocity.z }),
    });

    expect(fired.length).toBeGreaterThanOrEqual(6);
    expect(hits).toEqual([]);
  });

  it('shoots where the player is with no aim ahead, and so misses anyone who moves', () => {
    const blunt: EnemyWorld = {
      ...quick,
      roster: everyKind({ ...quick.roster[0].tuning, aimLead: 0 }),
    };
    const { fired, hits } = skirmish({ ...crossing, where: blunt });

    expect(fired.length).toBeGreaterThanOrEqual(4);
    for (const { shot, player } of fired) {
      expect(shot.target).toEqual(chestOf(player));
    }
    expect(hits).toEqual([]);
  });

  it('shoots straight at the player when the place ahead of them is behind a block', () => {
    // The player runs up to a wall: where the bolt would meet them is inside it.
    const walled: EnemyWorld = {
      ...world([block({ minX: 6, minZ: 1, maxX: 14, maxZ: 2 })]),
      roster: everyKind({
        ...quick.roster[0].tuning,
        patrolSpeed: 0,
        chaseSpeed: 0,
        strafeSpeed: 0,
      }),
    };
    const { fired } = skirmish({ from: at(10, -6), velocity: across, seconds: 1.1, where: walled });

    expect(fired).toHaveLength(1);
    const [{ shot, player, velocity }] = fired;
    const meeting = leadAim({
      origin: shot.origin,
      target: chestOf(player),
      velocity,
      speed: walled.roster[0].weapon.speed,
      lead: walled.roster[0].tuning.aimLead * ENEMY.zeroIn[0],
    });

    expect(clearLine(shot.origin, meeting, walled.level.blocks)).toBe(false);
    expect(shot.target).toEqual(chestOf(player));
  });

  it('starts zeroing in again on a player it lost and found', () => {
    const player = standing(9, 0);
    const fought = run(start(), { steps: 60 * 6, player }).enemies;
    expect(fought[0].aimed).toBeGreaterThanOrEqual(2);

    const lost = run(fought, {
      steps: Math.ceil((ENEMY.intuition + ENEMY.memory) / DT) + 5,
      player: farAway,
    }).enemies;
    expect(lost[0].mood).toBe('patrol');

    // Wherever its search left it, the player walks up in front of it.
    const [again] = run(lost, {
      steps: 2,
      player: standing(
        lost[0].position.x + Math.sin(lost[0].facing) * 6,
        lost[0].position.z + Math.cos(lost[0].facing) * 6,
      ),
    }).enemies;
    expect(again.mood).toBe('chase');
    expect(again.aimed).toBe(0);
  });
});

describe('firing a burst', () => {
  const player = standing(9, 0);
  /** Steps between two rounds of a burst: the soldiers' rifle fires 600 a minute. */
  const BETWEEN = Math.round(intervalOf(TEST_ROSTER[0].fire) / DT);

  /** Every type the soldier with `tuning` changed, and its kind with `kind` changed. */
  const bursting = (tuning: Partial<EnemyTuning>, kind: Partial<EnemyKind> = {}): EnemyWorld => ({
    ...open,
    roster: everyKind({ ...SOLDIER, ...tuning }).map((each) => ({ ...each, ...kind })),
  });

  /** A round that left: the step it left on, and where it went. */
  interface Round {
    step: number;
    shot: EnemyShot;
  }

  /** A fight against a player standing still: every round, and the enemies after each step. */
  interface Fought {
    rounds: Round[];
    seen: Enemy[][];
  }

  interface FightParams {
    where: EnemyWorld;
    steps: number;
    /** What is done to the enemies before step `step`, if anything. */
    meddle?: (enemies: Enemy[], step: number) => Enemy[];
    /** Where the player is at step `step`: standing 9 m in front of it, unless said. */
    playerAt?: (step: number) => PlayerView;
  }

  function fightOf({
    where,
    steps,
    meddle = (enemies) => enemies,
    playerAt = () => player,
  }: FightParams): Fought {
    let enemies = createEnemies(where);
    const rounds: Round[] = [];
    const seen: Enemy[][] = [];

    for (let step = 0; step < steps; step++) {
      const result = stepEnemies(meddle(enemies, step), {
        world: where,
        player: playerAt(step),
        dt: DT,
      });
      enemies = result.enemies;
      rounds.push(...result.shots.map((shot) => ({ step, shot })));
      seen.push(enemies);
    }

    return { rounds, seen };
  }

  /** The rounds of a fight as bursts: a new one wherever the wait was longer than a burst's. */
  function burstsOf(rounds: readonly Round[]): Round[][] {
    const bursts: Round[][] = [];
    for (const round of rounds) {
      const last = bursts.at(-1);
      if (last && round.step - (last.at(-1) as Round).step <= BETWEEN + 1) {
        last.push(round);
      } else {
        bursts.push([round]);
      }
    }
    return bursts;
  }

  /** Degrees between where two shots from one place go. */
  function degreesApart(a: Shot, b: Shot): number {
    const one = sub(a.target, a.origin);
    const two = sub(b.target, b.origin);
    const cos = (one.x * two.x + one.y * two.y + one.z * two.z) / (length(one) * length(two));

    return (Math.acos(Math.min(1, cos)) * 180) / Math.PI;
  }

  it('fires its rounds one after another at its weapon’s rate, after one wind-up', () => {
    const { rounds } = fightOf({ where: bursting({ burst: 4 }), steps: 60 * 8 });
    const bursts = burstsOf(rounds);

    expect(bursts.length).toBeGreaterThanOrEqual(3);
    for (const burst of bursts.slice(0, -1)) {
      expect(burst).toHaveLength(4);
      expect(burst.slice(1).map(({ step }, i) => step - burst[i].step)).toEqual([
        BETWEEN,
        BETWEEN,
        BETWEEN,
      ]);
    }
    // From one burst's last round to the next's first: its pace, and a wind-up.
    for (let i = 1; i < bursts.length; i++) {
      const waited = (bursts[i][0].step - (bursts[i - 1].at(-1) as Round).step) * DT;
      expect(waited).toBeGreaterThanOrEqual(SOLDIER.fireInterval + SOLDIER.windup - DT);
    }
  });

  it('fires a single shot with a burst of 1, as it did before it had one', () => {
    const { rounds } = fightOf({ where: bursting({ burst: 1 }), steps: 60 * 8 });

    expect(rounds.length).toBeGreaterThanOrEqual(3);
    expect(burstsOf(rounds).every((burst) => burst.length === 1)).toBe(true);
  });

  it('stands where it is, facing the player, from its first round to its last, then moves on', () => {
    const { rounds, seen } = fightOf({ where: bursting({ burst: 4 }), steps: 60 * 4 });
    const [first] = burstsOf(rounds);
    const from = first[0].step;
    const to = (first.at(-1) as Round).step;

    for (let step = from; step < to; step++) {
      expect(seen[step][0].burst, `step ${step}`).not.toBeNull();
      expect(seen[step][0].position).toEqual(seen[from][0].position);
      expect(seen[step][0].shift).toBe(false);
    }
    // Its last round gone: the burst is over, it rests, and the next place is somewhere else.
    expect(seen[to][0].burst).toBeNull();
    expect(seen[to][0].shift).toBe(true);
    expect(seen[to][0].cooldown).toBeGreaterThanOrEqual(SOLDIER.fireInterval);
    // A burst is one shot to its aim: it zeroes in burst by burst.
    expect(seen[to - 1][0].aimed).toBe(0);
    expect(seen[to][0].aimed).toBe(1);
    expect(flat(seen[to + 90][0].position, seen[to][0].position)).toBeGreaterThan(2);
  });

  it('fires out of its weapon’s magazine, and reloads it once it is empty', () => {
    // Six rounds, four a burst: a burst of four, the two left, then a reload longer than its pace.
    const magazine = { rounds: 6, reload: 4 };
    const { rounds, seen } = fightOf({
      where: bursting({ burst: 4 }, { magazine }),
      steps: 60 * 14,
    });
    const bursts = burstsOf(rounds);

    expect(bursts.slice(0, 4).map((burst) => burst.length)).toEqual([4, 2, 4, 2]);
    // Nothing spent, no magazine is kept: it is full.
    expect(seen[0][0].magazine).toBeNull();
    const firstOver = (bursts[0].at(-1) as Round).step;
    expect(seen[firstOver][0].magazine).toEqual({ rounds: 2, loading: null });
    // Empty, it reloads at once, and winds up again only once that is done.
    const emptied = (bursts[1].at(-1) as Round).step;
    expect(seen[emptied][0].magazine).toEqual({ rounds: 0, loading: 0 });
    expect(seen[emptied][0].cooldown).toBeGreaterThanOrEqual(magazine.reload);
    const reloaded = emptied + Math.round(magazine.reload / DT);
    for (let step = emptied; step < reloaded; step++) {
      expect(seen[step][0].windup, `step ${step}`).toBeNull();
    }
    expect(seen[reloaded][0].magazine).toBeNull();
    expect((bursts[2][0].step - emptied) * DT).toBeGreaterThanOrEqual(
      magazine.reload + SOLDIER.windup - DT,
    );
  });

  it('fires on without a magazine: a weapon that has none never runs out', () => {
    const { rounds, seen } = fightOf({ where: bursting({ burst: 4 }), steps: 60 * 10 });

    expect(
      burstsOf(rounds)
        .slice(0, -1)
        .every((burst) => burst.length === 4),
    ).toBe(true);
    expect(seen.every(([enemy]) => enemy.magazine === null)).toBe(true);
  });

  it('sends each round within its spread of where it aims, the same game the same way', () => {
    const steps = 60 * 6;
    const exact = fightOf({ where: bursting({ burst: 4 }), steps }).rounds;
    const loose = fightOf({ where: bursting({ burst: 4, spread: 3 }), steps }).rounds;

    expect(exact.length).toBeGreaterThanOrEqual(8);
    // The same rounds, from the same places, on the same steps: only where they go differs.
    expect(loose.map(({ step, shot }) => [step, shot.origin])).toEqual(
      exact.map(({ step, shot }) => [step, shot.origin]),
    );
    const off = loose.map(({ shot }, i) => degreesApart(shot, exact[i].shot));
    for (const degrees of off) {
      expect(degrees).toBeLessThanOrEqual(3 + 1e-6);
    }
    // Not one of them dead on, no two the same way off, and some out in the cone's far half.
    expect(Math.min(...off)).toBeGreaterThan(0);
    expect(new Set(off.map((degrees) => degrees.toFixed(6))).size).toBe(off.length);
    expect(Math.max(...off)).toBeGreaterThan(1.5);
    // As far as it aimed: a round sent aside flies as far as one sent straight.
    for (const [i, { shot }] of loose.entries()) {
      expect(length(sub(shot.target, shot.origin))).toBeCloseTo(
        length(sub(exact[i].shot.target, exact[i].shot.origin)),
      );
    }
    expect(fightOf({ where: bursting({ burst: 4, spread: 3 }), steps }).rounds).toEqual(loose);
  });

  it('loses the rest of its burst when it loses sight of the player', () => {
    const where = bursting({ burst: 6 });
    const whole = fightOf({ where, steps: 60 * 3 });
    const second = burstsOf(whole.rounds)[0][1].step;
    // Gone, where it cannot see, once its second round has left.
    const { rounds, seen } = fightOf({
      where,
      steps: second + 60,
      playerAt: (step) => (step > second ? farAway : player),
    });

    expect(burstsOf(whole.rounds)[0]).toHaveLength(6);
    expect(rounds).toHaveLength(2);
    expect(seen[second + 1][0].burst).toBeNull();
    expect(seen[second + 1][0].cooldown).toBeGreaterThanOrEqual(SOLDIER.fireInterval - DT);
  });

  it('loses the rest of its burst when a blast throws it off its feet', () => {
    const where = bursting({ burst: 6 });
    const second = burstsOf(fightOf({ where, steps: 60 * 3 }).rounds)[0][1].step;
    const { rounds, seen } = fightOf({
      where,
      steps: second + 30,
      meddle: (enemies, step) =>
        step === second + 1
          ? throwEnemies(enemies, [{ id: 0, knock: { x: -4, y: 2, z: 0 } }])
          : enemies,
    });

    expect(rounds).toHaveLength(2);
    expect(seen[second + 1][0].burst).toBeNull();
  });

  it('finishes its burst when it is hit: it flinches between bursts, not in one', () => {
    const where = bursting({ burst: 6 });
    const whole = fightOf({ where, steps: 60 * 3 });
    const [first] = burstsOf(whole.rounds);
    const hit = fightOf({
      where,
      steps: (first.at(-1) as Round).step + 1,
      meddle: (enemies, step) =>
        step === first[1].step + 1 ? shoot(enemies, [0], player.position).enemies : enemies,
    });

    expect(hit.rounds.map(({ step }) => step)).toEqual(first.map(({ step }) => step));
    expect((hit.seen.at(-1) as Enemy[])[0].health).toBe(SOLDIER.health - SHOT);
  });

  it('fires no more of its burst once it is brought down', () => {
    const where = bursting({ burst: 6 });
    const second = burstsOf(fightOf({ where, steps: 60 * 3 }).rounds)[0][1].step;
    const { rounds, seen } = fightOf({
      where,
      steps: second + 60,
      meddle: (enemies, step) => (step === second + 1 ? down(enemies) : enemies),
    });

    expect(rounds).toHaveLength(2);
    expect(seen[second + 1][0].burst).toBeNull();
    expect(seen[second + 1][0].downFor).not.toBeNull();
  });

  it('comes back with a full magazine and no burst', () => {
    const magazine = { rounds: 6, reload: 4 };
    const where = bursting({ burst: 4 }, { magazine });
    const { seen } = fightOf({ where, steps: 60 * 3 });
    const spent = seen.findIndex(([enemy]) => enemy.magazine !== null);
    const back = run(down(seen[spent]), {
      steps: Math.ceil(SOLDIER.respawnDelay / DT) + 2,
      where,
    }).enemies[0];

    expect(spent).toBeGreaterThan(0);
    expect(back.downFor).toBeNull();
    expect(back.magazine).toBeNull();
    expect(back.burst).toBeNull();
  });

  it('takes turns with others: nobody winds up while one fires its burst', () => {
    const crowd: EnemyWorld = {
      ...world(
        [],
        [
          [at(0, 0), at(10, 0)],
          [at(0, 3), at(10, 3)],
          [at(0, -3), at(10, -3)],
        ],
      ),
      roster: bursting({ burst: 4 }).roster,
    };
    let enemies = createEnemies(crowd);
    const rounds: Round[] = [];

    for (let step = 0; step < 60 * 12; step++) {
      const result = stepEnemies(enemies, { world: crowd, player, dt: DT });
      enemies = result.enemies;
      rounds.push(...result.shots.map((shot) => ({ step, shot })));
      expect(
        enemies.filter((enemy) => enemy.windup !== null || enemy.burst !== null).length,
      ).toBeLessThanOrEqual(1);
    }

    const bursts = burstsOf(rounds);
    expect(bursts.length).toBeGreaterThanOrEqual(6);
    // Each burst is one enemy's, whole, and more than one of them gets its turn.
    for (const burst of bursts.slice(0, -1)) {
      expect(new Set(burst.map(({ shot }) => shot.by)).size).toBe(1);
      expect(burst).toHaveLength(4);
    }
    expect(new Set(bursts.map(([{ shot }]) => shot.by)).size).toBeGreaterThanOrEqual(2);
    // A gap after each burst before another's wind-up ends.
    for (let i = 1; i < bursts.length; i++) {
      expect(
        (bursts[i][0].step - (bursts[i - 1].at(-1) as Round).step) * DT,
      ).toBeGreaterThanOrEqual(SOLDIER.volleyGap + SOLDIER.windup - DT);
    }
  });

  it('lets the others shoot while one reloads: its reload is its own wait', () => {
    const magazine = { rounds: 4, reload: 6 };
    const crowd: EnemyWorld = {
      ...world(
        [],
        [
          [at(0, 0), at(10, 0)],
          [at(0, 3), at(10, 3)],
        ],
      ),
      roster: bursting({ burst: 4 }, { magazine }).roster,
    };
    let enemies = createEnemies(crowd);
    const rounds: Round[] = [];

    for (let step = 0; step < 60 * 5; step++) {
      const result = stepEnemies(enemies, { world: crowd, player, dt: DT });
      enemies = result.enemies;
      rounds.push(...result.shots.map((shot) => ({ step, shot })));
    }

    // Each emptied its magazine in its first burst, and neither waited for the other's reload.
    const bursts = burstsOf(rounds);
    expect(bursts.map((burst) => burst.length)).toEqual([4, 4]);
    expect(new Set(bursts.map(([{ shot }]) => shot.by)).size).toBe(2);
    expect((bursts[1][0].step - (bursts[0].at(-1) as Round).step) * DT).toBeLessThan(
      magazine.reload / 2,
    );
  });
});

describe('going down and coming back', () => {
  it('comes back whole after being cut, at its full health, after the respawn delay', () => {
    const sliced = cut(start(), 0);
    const back = run(sliced, { steps: Math.ceil(SOLDIER.respawnDelay / DT) + 2, player: farAway })
      .enemies[0];

    expect(sliced[0].sliced).toBe(true);
    expect(back.downFor).toBeNull();
    expect(back.sliced).toBe(false);
    expect(back.health).toBe(SOLDIER.health);
  });

  it('counts being cut as going down, like being shot does', () => {
    const before = start();

    expect(newlyDown(before, cut(before, 0))).toHaveLength(1);
  });

  it('stops moving and stops being a target once down', () => {
    const downed = down(start());
    const later = run(downed, { steps: 30 }).enemies;

    expect(later[0].position).toEqual(downed[0].position);
    expect(enemyTargets(later)).toEqual([]);
  });

  it('comes back at the start of its patrol, calm and at full health, after the delay', () => {
    const downed = down(run(start(), { steps: 60 }).enemies);
    const before = run(downed, { steps: Math.floor(SOLDIER.respawnDelay / DT) - 2 }).enemies;

    expect(before[0].downFor).not.toBeNull();

    const [back] = run(before, { steps: 3 }).enemies;
    expect(back).toMatchObject({
      downFor: null,
      health: SOLDIER.health,
      mood: 'patrol',
      age: 0,
    });
    expect(back.position).toEqual(at(0, 0));
  });

  it('does not come back on top of the player', () => {
    const downed = down(start());
    const [still] = run(downed, {
      steps: Math.ceil(SOLDIER.respawnDelay / DT) + 30,
      player: standing(0, 0, false),
    }).enemies;

    expect(still.downFor).not.toBeNull();
  });
});

describe('thrown by a blast', () => {
  /** A blast's push: `x`, `z` m/s over the floor, and its lift, which an enemy has no use for. */
  const push = (x: number, z: number): Vec3 => ({ x, y: 2, z });

  interface SlideOutParams {
    where?: EnemyWorld;
    player?: PlayerView;
  }

  /** A slide to its end: the enemies once the first is on its feet, and each step on the way. */
  interface Slid {
    enemies: Enemy[];
    steps: Enemy[][];
  }

  function slideOut(
    enemies: Enemy[],
    { where = open, player = farAway }: SlideOutParams = {},
  ): Slid {
    let next = enemies;
    const steps: Enemy[][] = [];
    while (offItsFeet(next[0]) && steps.length < 600) {
      next = stepEnemies(next, { world: where, player, dt: DT }).enemies;
      steps.push(next);
    }
    return { enemies: next, steps };
  }

  it('adds each push over the floor to the enemy it is for, up or down', () => {
    const pair = down(
      createEnemies(
        world(
          [],
          [
            [at(0, 0), at(10, 0)],
            [at(0, 6), at(10, 6)],
          ],
        ),
      ),
    );
    const thrown = throwEnemies(pair, [
      { id: 0, knock: push(3, 0) },
      { id: 0, knock: push(1, -1) },
      { id: 1, knock: push(0, 4) },
    ]);

    expect(pair[0].downFor).not.toBeNull();
    expect(offItsFeet(pair[1])).toBe(false);
    expect(thrown[0].thrown).toEqual({ x: 4, y: 0, z: -1 });
    expect(thrown[1].thrown).toEqual({ x: 0, y: 0, z: 4 });
    expect(offItsFeet(thrown[1])).toBe(true);
    expect(throwEnemies(pair, [{ id: 0, knock: push(0, 0) }]), 'only up').toBe(pair);
    expect(throwEnemies(pair, [{ id: 7, knock: push(3, 0) }])[0]).toBe(pair[0]);
  });

  it('slides the way it was thrown, slowing to a stop, doing nothing of its own till then', () => {
    const [still] = start();
    const speed = 9;
    const { enemies, steps } = slideOut(throwEnemies([still], [{ id: 0, knock: push(0, speed) }]));
    const [stopped] = enemies;
    const braking = speed ** 2 / (2 * ENEMY.throwBrake);

    expect(steps).toHaveLength(Math.ceil(speed / ENEMY.throwBrake / DT));
    // As far as braking takes it, give or take a step's travel.
    expect(stopped.position.z).toBeGreaterThan(braking);
    expect(stopped.position.z).toBeLessThan(braking + speed * DT);
    // It neither walked its patrol (along x) nor turned.
    expect(steps.every(([enemy]) => enemy.position.x === 0 && enemy.facing === still.facing)).toBe(
      true,
    );
    expect(
      run(enemies, { steps: 30 }).enemies[0].position.x,
      'and then it walks on',
    ).toBeGreaterThan(0);
  });

  it('gives up a wind-up while it slides, and starts none', () => {
    const player = standing(0, 8);
    const [enemy] = start();
    const aiming: Enemy = { ...enemy, facing: 0, mood: 'chase', windup: 0.1, lastSeen: at(0, 8) };
    const { steps } = slideOut(throwEnemies([aiming], [{ id: 0, knock: push(-6, 0) }]), { player });

    expect(run([aiming], { steps: 1, player }).enemies[0].windup).toBeCloseTo(0.1 + DT);
    expect(steps.length).toBeGreaterThan(5);
    expect(steps.every(([slid]) => slid.windup === null)).toBe(true);
  });

  it.each([
    { into: 'z', along: 'x', wall: block({ minX: -3, minZ: 1, maxX: 3, maxZ: 2 }) },
    { into: 'x', along: 'z', wall: block({ minX: 1, minZ: -3, maxX: 2, maxZ: 3 }) },
  ] as const)(
    'is stopped by a block across its way along $into, and slides on along it',
    ({ into, along, wall }) => {
      const walled = world([wall]);
      const knock: Vec3 = { ...push(0, 0), [into]: 9, [along]: 6 };
      const thrown = throwEnemies(createEnemies(walled), [{ id: 0, knock }]);
      const { enemies, steps } = slideOut(thrown, { where: walled });
      const [stopped] = enemies;
      const touching = wall.min[into] - ENEMY.width / 2;

      expect(steps.some(([enemy]) => overlaps(enemyBox(enemy.position), wall))).toBe(false);
      expect(stopped.position[into]).toBeLessThanOrEqual(touching);
      expect(stopped.position[into]).toBeGreaterThan(touching - 9 * DT);
      expect(stopped.position[along]).toBeGreaterThan(0.5);
      // Against the block it is no longer thrown into it, only along it.
      expect(steps.some(([enemy]) => enemy.thrown[into] === 0 && enemy.thrown[along] > 0)).toBe(
        true,
      );
    },
  );

  it('throws a body through anyone, one up only up to the player, and one frozen all the same', () => {
    const thrown = (enemies: Enemy[]) => throwEnemies(enemies, [{ id: 0, knock: push(6, 0) }]);
    // She stands in the way, from 0.8 m on.
    const player = standing(1.2, 0);
    const [body] = run(thrown(down(start())), { steps: 60, player }).enemies;
    const [upright] = slideOut(thrown(start()), { player }).enemies;
    const [frozen] = run(thrown(start()), { steps: 60, mode: 'frozen' }).enemies;
    const braking = 6 ** 2 / (2 * ENEMY.throwBrake);

    expect(body.downFor).not.toBeNull();
    expect(body.position.x).toBeGreaterThan(braking);
    expect(upright.position.x).toBeLessThanOrEqual(0.8 - ENEMY.width / 2);
    expect(frozen.position.x).toBeGreaterThan(braking);
    expect(offItsFeet(frozen)).toBe(false);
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
      ),
    );

  it('names the enemy that went down this step, once', () => {
    const before = two();
    const after = shoot(before, [1, 1, 1], at(0, 0)).enemies;

    expect(newlyDown(before, after).map((enemy) => enemy.id)).toEqual([1]);
    // A step later it is still down, but no longer news.
    expect(newlyDown(after, run(after, { steps: 1 }).enemies)).toEqual([]);
  });

  it('names nobody when an enemy is only hurt, or nothing happened', () => {
    const before = two();

    expect(newlyDown(before, shoot(before, [0], at(0, 0)).enemies)).toEqual([]);
    expect(newlyDown(before, before)).toEqual([]);
  });
});

describe('tuning', () => {
  const tuned = (changes: Partial<EnemyTuning>): EnemyTuning => ({ ...SOLDIER, ...changes });
  const retuned = (changes: Partial<EnemyTuning>): EnemyWorld => ({
    ...open,
    roster: everyKind(tuned(changes)),
  });

  it('starts enemies with the health the tuning gives them', () => {
    const [enemy] = createEnemies(retuned({ health: 175 }));

    expect(enemy.health).toBe(175);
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
    const tough = retuned({ health: 150 });
    const back = run(down(start()), {
      steps: Math.ceil(SOLDIER.respawnDelay / DT) + 2,
      player: farAway,
      where: tough,
    });

    expect(back.enemies[0].health).toBe(150);
  });

  it('lets a bolt fly as far whatever its speed', () => {
    const slow = boltLifetime({ ...TEST_RIFLE.tuning, speed: 5 }) * 5;
    const fast = boltLifetime({ ...TEST_RIFLE.tuning, speed: 50 }) * 50;

    expect(slow).toBeCloseTo(fast);
    expect(slow).toBeGreaterThan(40);
  });
});

describe('retuneEnemies', () => {
  /** Every type's settings as `tuning`, as the editor keeps them. */
  const everyType = (tuning: EnemyTuning): EnemyTunings => ({
    enemyType1: tuning,
    enemyType2: tuning,
  });
  const three = everyType(SOLDIER);
  const five = everyType({ ...SOLDIER, health: 125 });
  const one = everyType({ ...SOLDIER, health: 25 });

  it('gives enemies that are up the health they gain or lose', () => {
    const enemies = shoot(start(), [0], at(0, 0)).enemies;

    expect(retuneEnemies(enemies, three, five)[0].health).toBe(100);
    expect(retuneEnemies(start(), three, five)[0].health).toBe(125);
  });

  it('never leaves an enemy at 0 or over the new maximum', () => {
    const hurt = shoot(start(), [0, 0], at(0, 0)).enemies;

    expect(retuneEnemies(hurt, three, one)[0].health).toBe(1);
    expect(retuneEnemies(start(), five, three)[0].health).toBeLessThanOrEqual(75);
  });

  it('leaves enemies that are down alone, and changes nothing when health is not retuned', () => {
    const downed = down(start());
    const enemies = start();

    expect(retuneEnemies(downed, three, five)[0]).toBe(downed[0]);
    expect(retuneEnemies(enemies, three, everyType({ ...SOLDIER, chaseSpeed: 5 }))).toBe(enemies);
  });
});

describe('types of enemy', () => {
  /** How many of `count` rolls (enemy ids 0, 1, 2…) come up as each type. */
  const tally = (roster: Roster, { seed = 1, count = 4000 } = {}) => {
    const counts: Record<string, number> = { enemyType1: 0, enemyType2: 0 };
    for (let id = 0; id < count; id++) {
      counts[rollType({ seed, id, lives: 0 }, roster)] += 1;
    }
    return counts;
  };
  /** The open world, its one enemy one of `roster`. */
  const tunedAs = (roster: Roster, seed = 0): EnemyWorld => ({ ...open, roster, seed });

  it('rolls the same type for the same seed, enemy and life', () => {
    const roll = { seed: 42, id: 3, lives: 2 };

    expect(rollType(roll, TEST_ROSTER)).toBe(rollType({ ...roll }, TEST_ROSTER));
  });

  it('spawns each type about as often as its share says', () => {
    const even = tally(shared(1, 1));
    expect(even.enemyType1 / 4000).toBeGreaterThan(0.45);
    expect(even.enemyType1 / 4000).toBeLessThan(0.55);

    const mostlyRunners = tally(shared(1, 3));
    expect(mostlyRunners.enemyType2 / 4000).toBeGreaterThan(0.7);
    expect(mostlyRunners.enemyType2 / 4000).toBeLessThan(0.8);
  });

  it('never spawns a type whose share is 0, and spawns the first type when all are', () => {
    expect(tally(shared(0, 1)).enemyType1).toBe(0);
    expect(tally(shared(1, 0)).enemyType2).toBe(0);
    expect(tally(shared(0, 0)).enemyType2).toBe(0);
  });

  it('lines up another mix of types in another game', () => {
    const lineUp = (seed: number) =>
      Array.from({ length: 12 }, (_, id) => rollType({ seed, id, lives: 0 }, TEST_ROSTER));

    expect(new Set(lineUp(1)).size).toBe(TEST_ROSTER.length);
    expect(lineUp(1)).not.toEqual(lineUp(2));
  });

  it("starts each enemy as the type it rolls, with that type's health", () => {
    const runners = tunedAs(shared(0, 1));
    const [enemy] = createEnemies(runners);

    expect(enemy.type).toBe('enemyType2');
    expect(enemy.lives).toBe(0);
    expect(enemy.health).toBe(TUNINGS.enemyType2.health);
    expect(createEnemies(tunedAs(shared(1, 0)))[0].health).toBe(TUNINGS.enemyType1.health);
  });

  it('moves as its own type is tuned', () => {
    const runners = tunedAs(shared(0, 1));
    const [enemy] = run(createEnemies(runners), { steps: 60, where: runners }).enemies;

    expect(enemy.position.x).toBeCloseTo(TUNINGS.enemyType2.patrolSpeed);
  });

  it("rolls its type again each time it comes back, after its own type's respawn time", () => {
    // Over a few games, the one enemy comes back as the other type at least once.
    const changes = [1, 2, 3, 4, 5, 6, 7, 8].filter((seed) => {
      const where = tunedAs(TEST_ROSTER, seed);
      const [first] = createEnemies(where);
      const felled = shoot(
        [first],
        Array.from({ length: Math.ceil(first.health / SHOT) }, () => 0),
        at(0, 0),
      ).enemies;
      const respawn = TUNINGS[first.type].respawnDelay;
      const almost = run(felled, { steps: Math.floor(respawn / DT) - 2, where }).enemies;
      expect(almost[0].downFor).not.toBeNull();

      const [back] = run(almost, { steps: 4, where }).enemies;
      expect(back.downFor).toBeNull();
      expect(back.lives).toBe(1);
      expect(back.type).toBe(rollType({ seed, id: 0, lives: 1 }, TEST_ROSTER));
      expect(back.health).toBe(TUNINGS[back.type].health);

      return back.type !== first.type;
    });

    expect(changes.length).toBeGreaterThan(0);
  });

  it('says which type fired each bolt', () => {
    for (const [type, tuning] of [
      ['enemyType1', shared(1, 0)],
      ['enemyType2', shared(0, 1)],
    ] as const) {
      const where = tunedAs(tuning);
      const { shots } = run(createEnemies(where), {
        steps: 60 * 4,
        player: standing(9, 0),
        where,
      });

      expect(shots.length).toBeGreaterThan(0);
      expect(shots.every((shot) => shot.type === type)).toBe(true);
    }
  });

  it('rolls the line-up it rolled when the types were a table in the code', () => {
    // Each enemy's first three lives, as `1` (enemyType1) or `2`, rolled before the types were
    // definitions: a roster in the same order with the same shares rolls the very same.
    const lineUp = (seed: number) =>
      Array.from({ length: 12 }, (_, id) =>
        [0, 1, 2].map((lives) => rollType({ seed, id, lives }, TEST_ROSTER).at(-1)).join(''),
      );

    expect(lineUp(1)).toEqual([
      '211',
      '112',
      '212',
      '112',
      '222',
      '121',
      '122',
      '122',
      '121',
      '222',
      '112',
      '212',
    ]);
    expect(lineUp(7)).toEqual([
      '222',
      '222',
      '121',
      '121',
      '111',
      '121',
      '112',
      '112',
      '222',
      '112',
      '111',
      '112',
    ]);
    expect(lineUp(12345)).toEqual([
      '121',
      '211',
      '211',
      '212',
      '221',
      '221',
      '112',
      '221',
      '122',
      '211',
      '121',
      '122',
    ]);
  });

  it('fights as a type the code has never heard of, given only its definition', () => {
    // A third type, made of nothing but fixture data, and the only one that spawns.
    const brute = {
      id: TEST_BRUTE.id,
      tuning: TEST_BRUTE.tuning,
      hold: carriedBy(TEST_BRUTE, TEST_CONTENT.weapons).hold,
      weapon: TEST_CANNON.tuning,
      fire: TEST_CANNON.fire,
      magazine: null,
      rocket: null,
    };
    const roster = [...shared(0, 0), brute];
    const where = tunedAs(roster);
    const [enemy] = createEnemies(where);
    expect(enemy.type).toBe('brute');
    expect(enemy.health).toBe(TEST_BRUTE.tuning.health);

    const { enemies, shots } = run([enemy], { steps: 60 * 4, player: standing(9, 0), where });
    expect(enemies[0].mood).toBe('chase');
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((shot) => shot.type === 'brute')).toBe(true);
    // It goes down when its own tuning says, and not before.
    const hits = (count: number) => Array.from({ length: count }, () => 0);
    const toDown = TEST_BRUTE.tuning.health / SHOT;
    expect(shoot(enemies, hits(toDown - 1), at(9, 0)).enemies[0].health).toBe(SHOT);
    expect(shoot(enemies, hits(toDown), at(9, 0)).enemies[0].downFor).toBe(0);
  });

  it('refuses a type that is not in the roster, and a level with enemies and no types', () => {
    expect(() => kindOf(TEST_ROSTER, 'brute')).toThrow(/brute/);
    expect(() => createEnemyWorld(open.level, [])).toThrow(/roster is empty/);
  });

  it('retunes the health of only the type whose health changed', () => {
    const where = createEnemyWorld(
      world(
        [],
        Array.from({ length: 8 }, (_, i) => [at(0, i * 3), at(10, i * 3)]),
      ).level,
      TEST_ROSTER,
      7,
    );
    const enemies = createEnemies(where);
    expect(new Set(enemies.map((enemy) => enemy.type)).size).toBe(2);

    const tougher = {
      ...TUNINGS,
      enemyType2: { ...TUNINGS.enemyType2, health: 200 },
    };
    for (const enemy of retuneEnemies(enemies, TUNINGS, tougher)) {
      expect(enemy.health).toBe(enemy.type === 'enemyType2' ? 200 : SOLDIER.health);
    }
  });
});

describe('spawnPercents', () => {
  const shares = shared;

  it("is what each type's share comes to, in percent", () => {
    expect(spawnPercents(shares(1, 1))).toEqual({ enemyType1: 50, enemyType2: 50 });
    expect(spawnPercents(shares(1, 3))).toEqual({ enemyType1: 25, enemyType2: 75 });
    expect(spawnPercents(shares(0, 4))).toEqual({ enemyType1: 0, enemyType2: 100 });
  });

  it('gives every enemy to the first type when every share is 0, as the roll does', () => {
    expect(spawnPercents(shares(0, 0))).toEqual({ enemyType1: 100, enemyType2: 0 });
  });
});

describe('spawningTypes', () => {
  const [first, second] = TEST_ROSTER;
  const shared = (share: number, kind = second) => ({ ...kind, tuning: { ...kind.tuning, share } });

  it('gives the types a roll can come up with: those with a share', () => {
    expect(spawningTypes([shared(1, first), shared(2)])).toEqual([first.id, second.id]);
    expect(spawningTypes([shared(0, first), shared(2)])).toEqual([second.id]);
  });

  it('gives the first type when none has a share, as the roll does', () => {
    expect(spawningTypes([shared(0, first), shared(0)])).toEqual([first.id]);
    expect(rollType({ seed: 3, id: 1, lives: 0 }, [shared(0, first), shared(0)])).toBe(first.id);
  });
});

describe('modes', () => {
  // In front of it and within sight: fighting, it would be shooting within a second or two.
  const inView = standing(9, 2);
  const seconds = (count: number) => Math.round(count / DT);

  it('fights by default', () => {
    expect(run(start(), { steps: seconds(3), player: inView }).shots.length).toBeGreaterThan(0);
  });

  it('on patrol, walks its rounds past a player in plain view, and never fires', () => {
    const { enemies, shots } = run(start(), {
      steps: seconds(4),
      player: inView,
      mode: 'patrolling',
    });

    expect(shots).toEqual([]);
    expect(enemies[0].mood).toBe('patrol');
    expect(enemies[0].position.x).toBeGreaterThan(3);
  });

  it('on patrol, pays no attention to shots, and forgets at once being hit', () => {
    const heard = run(start(), {
      steps: 1,
      noises: [{ kind: 'gunfire', at: at(2, 0) }],
      mode: 'patrolling',
    }).enemies;
    expect(heard[0].mood).toBe('patrol');

    const hit = shoot(start(), [0], at(9, 2)).enemies;
    expect(hit[0].mood).toBe('search');
    expect(run(hit, { steps: 1, player: inView, mode: 'patrolling' }).enemies[0].mood).toBe(
      'patrol',
    );
  });

  it('frozen, stands where it is and fires nothing, but still goes down and comes back', () => {
    const still = run(start(), { steps: seconds(3), player: inView, mode: 'frozen' });

    expect(still.shots).toEqual([]);
    expect(still.enemies[0].position).toEqual(start()[0].position);

    const down = cut(still.enemies, 0);
    const back = run(down, {
      steps: seconds(SOLDIER.respawnDelay) + 2,
      player: inView,
      mode: 'frozen',
    }).enemies;
    expect(back[0].downFor).toBeNull();
    expect(back[0].lives).toBe(1);
  });
});

describe('a type with a launcher', () => {
  /** Every type a rocketeer: the soldier's numbers, firing `launcher`'s rockets. */
  function rocketeers(launcher: LauncherTuning = TEST_ROCKETS): Roster {
    return everyKind(SOLDIER, { weapon: TEST_LAUNCHER.tuning }).map((kind) => ({
      ...kind,
      fire: TEST_LAUNCHER.fire,
      rocket: {
        speed: TEST_LAUNCHER.tuning.speed,
        radius: TEST_LAUNCHER.shot.width / 2,
        launcher,
      },
    }));
  }

  /** `where`, every enemy in it a rocketeer. */
  const armed = (where: EnemyWorld, launcher?: LauncherTuning): EnemyWorld => ({
    ...where,
    roster: rocketeers(launcher),
  });

  /** When each shot of `steps` went, in seconds, against a player standing at (9, 0). */
  function firing(where: EnemyWorld, steps: number): number[] {
    let enemies = createEnemies(where);
    const times: number[] = [];

    for (let step = 0; step < steps; step++) {
      const result = stepEnemies(enemies, { world: where, player: standing(9, 0), dt: DT });
      enemies = result.enemies;
      times.push(...result.shots.map(() => step * DT));
    }

    return times;
  }

  it('fires no faster than its weapon’s fire rate, though its own pace is quicker', () => {
    const times = firing(armed(open), 60 * 12);
    const interval = intervalOf(TEST_LAUNCHER.fire);

    expect(SOLDIER.fireInterval).toBeLessThan(interval);
    expect(times.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < times.length; i++) {
      expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(interval);
    }
    // With its rifle, it fires at its own pace.
    expect(firing(open, 60 * 12).length).toBeGreaterThan(times.length);
  });

  it('fires one rocket at a time, dead on, whatever its type’s burst and spread say', () => {
    const eager: EnemyWorld = {
      ...open,
      roster: rocketeers().map((kind) => ({
        ...kind,
        tuning: { ...kind.tuning, burst: 5, spread: 4 },
      })),
    };
    const steps = 60 * 12;
    const { shots } = run(start(), { steps, player: standing(9, 0), where: eager });

    expect(shots.length).toBeGreaterThanOrEqual(2);
    expect(shots).toEqual(
      run(start(), { steps, player: standing(9, 0), where: armed(open) }).shots,
    );
  });

  it('fires at no one further than its rockets go', () => {
    const short = { ...TEST_ROCKETS, range: 5 };
    const { shots } = run(start(), {
      steps: 60 * 8,
      player: standing(9, 0),
      where: armed(open, short),
    });

    expect(
      run(start(), { steps: 60 * 8, player: standing(9, 0), where: armed(open) }).shots.length,
    ).toBeGreaterThan(0);
    for (const shot of shots) {
      expect(length(sub(shot.target, shot.origin))).toBeLessThanOrEqual(short.range + 1);
    }
  });

  it('fires at no one nearer than its rockets arm', () => {
    // Its rockets arm further out than it stands from the player: they would only bounce off.
    const late = { ...TEST_ROCKETS, armDistance: 30 };
    const { shots } = run(start(), {
      steps: 60 * 8,
      player: standing(9, 0),
      where: armed(open, late),
    });

    expect(
      run(start(), { steps: 60 * 8, player: standing(9, 0), where: armed(open) }).shots.length,
    ).toBeGreaterThan(0);
    expect(shots).toEqual([]);
  });

  it('holds its fire with one of its own in its backblast, behind its tube', () => {
    // It, winding up at her 9 m off along +x, and an ally 1.5 m behind it.
    const pair = world(
      [],
      [
        [at(0, 0), at(0, 0.5)],
        [at(-1.5, 0), at(-1.5, 0.5)],
      ],
    );
    const player = standing(9, 0);
    const [it, ally] = createEnemies(pair);
    const aiming: Enemy = {
      ...it,
      facing: Math.PI / 2,
      mood: 'chase',
      windup: SOLDIER.windup - DT / 2,
      cooldown: 0,
      lastSeen: player.position,
    };
    /** What it sends in the step its wind-up ends, its rockets' backblast `launcher`'s. */
    const sent = (launcher: LauncherTuning) =>
      stepEnemies([aiming, ally], { world: armed(pair, launcher), player, dt: DT }).shots;
    const [shot] = sent(TEST_ROCKETS);
    const cone = backblastOf({ shot, back: TEST_HOLD.length });

    // With no backblast to fear, it fires, its ally behind its tube.
    expect(shot.by).toBe(aiming.id);
    expect(
      cone && inBackblast(enemyBox(ally.position), { cone, tuning: TEST_BACKBLAST_ROCKETS }),
    ).toBe(true);
    expect(sent(TEST_BACKBLAST_ROCKETS)).toEqual([]);
  });

  it('never sends a rocket to burst where it or one of its own would be in the blast', () => {
    const crowd = world(
      [],
      [
        [at(0, 0), at(10, 0)],
        [at(0, 3), at(10, 3)],
        [at(0, -3), at(10, -3)],
        [at(8, 1.5), at(8, -1.5)],
      ],
    );
    const wide = { ...TEST_ROCKETS, blastRadius: 5 };
    /** How many shots of `where`'s crowd were sent with one of its own in the blast. */
    const among = (where: EnemyWorld) => {
      let enemies = createEnemies(where);
      let shots = 0;
      let unsafe = 0;

      for (let step = 0; step < 60 * 15; step++) {
        const result = stepEnemies(enemies, { world: where, player: standing(9, 0), dt: DT });
        for (const shot of result.shots) {
          shots += 1;
          const near = result.enemies
            .filter((enemy) => enemy.downFor === null)
            .map((enemy) => enemyBox(enemy.position))
            .some(({ min, max }) => {
              const nearest = {
                x: Math.min(max.x, Math.max(min.x, shot.target.x)),
                y: Math.min(max.y, Math.max(min.y, shot.target.y)),
                z: Math.min(max.z, Math.max(min.z, shot.target.z)),
              };
              return length(sub(nearest, shot.target)) <= wide.blastRadius;
            });
          unsafe += near ? 1 : 0;
        }
        enemies = result.enemies;
      }

      return { shots, unsafe };
    };

    const rockets = among(armed(crowd, wide));
    const rifles = among({ ...crowd, roster: everyKind(SOLDIER) });

    // Rifles would have: that is what the rule is there for.
    expect(rifles.unsafe).toBeGreaterThan(0);
    expect(rockets.shots).toBeGreaterThan(0);
    expect(rockets.unsafe).toBe(0);
  });
});
