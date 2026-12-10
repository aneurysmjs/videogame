import type { Box, EnemySpawn, Level, Vec3 } from '@/modules/game/lib/level';
import { createNavGrid, findPath, lineWalkable, type NavGrid } from '@/modules/game/lib/navigation';
import { overlaps, PLAYER_SIZE, playerBox } from '@/modules/game/lib/physics';
import { clearLine } from '@/modules/game/lib/ray';
import type { Shot } from '@/modules/game/lib/shooting';
import { VITALS } from '@/modules/game/lib/vitals';

/**
 * Enemies as plain data plus pure functions. No three.js: the engine steps them at the fixed
 * physics rate and draws what they hold.
 *
 * Each enemy is in one of three moods:
 * - **patrol**: walks its loop of points, pausing at each. It notices the player only in front
 *   of it (a cone of view), within sight range, with nothing in between, or very close by.
 * - **chase**: it can see the player. It closes in to fighting range (finding a way round
 *   blocks), backs off if the player gets too close, and strafes side to side in between, so it
 *   is not a sitting duck. It fires bolts after a visible wind-up.
 * - **search**: it lost sight of the player (or was shot from somewhere it couldn't see). It goes
 *   to where the player was last seen and looks around; after a while it gives up and patrols.
 *
 * Spotting the player alerts other enemies nearby, and they come searching. They take turns to
 * shoot: only one winds up at a time, with a short gap after each bolt, so a crowd is a threat
 * without being a firing squad.
 */

export type EnemyMood = 'patrol' | 'chase' | 'search';

export interface Enemy {
  /** Its index in the level's `enemies`: stable for the whole game, across respawns. */
  id: number;
  /** Feet, like the player's position. */
  position: Vec3;
  /** Which way it looks, as a yaw (0 = +z), like the player's `facing`. */
  facing: number;
  health: number;
  mood: EnemyMood;
  /** The patrol point it is walking to. */
  waypoint: number;
  /** Seconds left to stand at the patrol point it just reached. */
  wait: number;
  /** Where the player was last seen (or shot from), while it is chasing or searching. */
  lastSeen: Vec3 | null;
  /** Seconds left before a search gives up. */
  memory: number;
  /** The way to where it is going: the next point first. */
  path: readonly Vec3[];
  /** Where `path` leads, and seconds until it is worked out again. */
  pathGoal: Vec3 | null;
  repath: number;
  /** Which way it strafes (1 = to its right), and seconds until it switches. */
  strafe: 1 | -1;
  strafeTimer: number;
  /** Seconds until it may start winding up its next shot. */
  cooldown: number;
  /** Seconds into winding up a shot, or `null` when not winding up. */
  windup: number | null;
  /** Seconds left of the flash that shows it was hit. */
  hurt: number;
  /** Seconds since it went down, or `null` while it is up. */
  downFor: number | null;
  /**
   * A laser cut it down: its pieces lie where it stood (`lib/fragments.ts`), so there is no body
   * left to draw until it comes back.
   */
  sliced: boolean;
  /** Seconds since it (re)appeared, so the engine can pop it in. */
  age: number;
}

/** An enemy that can be hit, as a box with its id, for the shooting to sweep against. */
export interface Target extends Box {
  id: number;
}

/** What enemies know of the player each step. */
export interface PlayerView {
  /** Feet. */
  position: Vec3;
  /** Whether the player is up. Enemies forget a player who is down. */
  alive: boolean;
}

/**
 * Where enemies live: the level (blocks, patrols), the walkable grid for finding their way, and
 * how they are tuned. Swap `tuning` for a new one and the next step goes by it.
 */
export interface EnemyWorld {
  level: Level;
  grid: NavGrid;
  tuning: EnemyTuning;
}

/** What the editor can change about enemies while the game runs. Defaults: `ENEMY_TUNING`. */
export interface EnemyTuning {
  /** Hits to take one down. */
  maxHealth: number;
  /** Seconds down before it comes back at the start of its patrol. */
  respawnDelay: number;
  patrolSpeed: number;
  /** Running to fight. Under the player's 6, so you can always get away. */
  chaseSpeed: number;
  strafeSpeed: number;
  /** How far it can see. */
  sightRange: number;
  /** Seconds between one enemy's shots, plus a little per enemy so they don't fire in step. */
  fireInterval: number;
  /** Seconds of wind-up (its eye flares) before the bolt leaves: the warning. */
  windup: number;
  /** After any enemy fires, seconds before another may start winding up: they take turns. */
  volleyGap: number;
  /** Slow enough to sidestep at the default: a third of the player's shots. */
  boltSpeed: number;
  /** Health one bolt takes off the player. */
  boltDamage: number;
  /**
   * How their model is drawn and walks (`engine/enemies.ts`), as the character's is (see
   * `CharacterTuning`): its height (only the look: what can be hit stays `ENEMY`'s box), the
   * speed from which it runs, the ground one loop of the walk and of the run covers, and degrees
   * it is turned about its feet.
   */
  height: number;
  runFrom: number;
  stride: number;
  runStride: number;
  turn: number;
}

export const ENEMY_TUNING: EnemyTuning = {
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
  boltDamage: VITALS.boltDamage,
  height: 1.6,
  // Patrolling and strafing they walk; chasing, they run.
  runFrom: 3,
  stride: 1.4,
  runStride: 2.8,
  turn: 0,
};

export const ENEMY = {
  width: 0.9,
  height: 1.5,
  /** Seconds it stands at each patrol point. */
  pause: 0.8,
  hurtFlash: 0.15,
  downDuration: 0.6,

  /** How wide it can see: half the cone, in radians (about 57° either side). */
  fieldOfView: 1,
  /** Closer than this, it notices the player whichever way it faces. */
  hearingRange: 4,
  /** Seconds a search lasts after losing sight of the player. */
  memory: 7,
  /** Spotting the player alerts enemies this close to it. */
  alertRange: 12,

  /** It fights from between these distances: closer, it backs off; further, it closes in. */
  nearRange: 6,
  farRange: 12,
  /** It only shoots this close. */
  attackRange: 20,
  /** Seconds between spotting the player and its first wind-up: time to react. */
  reaction: 0.8,
  /** How far a bolt that misses flies before it is gone: across most of the map. */
  boltReach: 54,
  /** Its eye and muzzle, above its feet. */
  eyeHeight: 1.2,
  /** Seconds between switching strafe direction (plus a little per enemy). */
  strafeSwitch: 1.6,
  /** Seconds between working out its path again while chasing or searching. */
  repathInterval: 0.5,
  /** It keeps at least this far from other enemies. */
  spacing: 1.8,
} as const;

/** Seconds a bolt flies before it is gone: as far as `boltReach`, however fast it goes. */
export function boltLifetime(tuning: EnemyTuning): number {
  return ENEMY.boltReach / tuning.boltSpeed;
}

/**
 * Where enemies in `level` live: the walkable grid, with a little room to spare round their
 * bodies, and how they are tuned.
 */
export function createEnemyWorld(level: Level, tuning: EnemyTuning = ENEMY_TUNING): EnemyWorld {
  return {
    level,
    grid: createNavGrid(level, { radius: ENEMY.width / 2 + 0.1, height: ENEMY.height }),
    tuning,
  };
}

/** The box an enemy fills, standing with its feet at `position`. */
export function enemyBox(position: Vec3): Box {
  const half = ENEMY.width / 2;

  return {
    min: { x: position.x - half, y: position.y, z: position.z - half },
    max: { x: position.x + half, y: position.y + ENEMY.height, z: position.z + half },
  };
}

function isUp(enemy: Enemy): boolean {
  return enemy.downFor === null;
}

function flatDistance(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function yawToward(from: Vec3, to: Vec3, fallback: number): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;

  return Math.hypot(dx, dz) > 1e-6 ? Math.atan2(dx, dz) : fallback;
}

function wrapAngle(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

/** An enemy at the start of its patrol, at full health, facing the next point. */
function spawnEnemy(spawn: EnemySpawn, id: number, tuning: EnemyTuning): Enemy {
  const start = spawn.patrol[0];
  const next = spawn.patrol[1 % spawn.patrol.length];

  return {
    id,
    position: { ...start },
    facing: yawToward(start, next, 0),
    health: tuning.maxHealth,
    mood: 'patrol',
    waypoint: 1 % spawn.patrol.length,
    wait: 0,
    lastSeen: null,
    memory: 0,
    path: [],
    pathGoal: null,
    repath: 0,
    strafe: id % 2 === 0 ? 1 : -1,
    strafeTimer: ENEMY.strafeSwitch,
    cooldown: 0,
    windup: null,
    hurt: 0,
    downFor: null,
    sliced: false,
    age: 0,
  };
}

export function createEnemies(
  spawns: readonly EnemySpawn[],
  tuning: EnemyTuning = ENEMY_TUNING,
): Enemy[] {
  return spawns.map((spawn, id) => spawnEnemy(spawn, id, tuning));
}

/**
 * Bring enemies in line with new tuning (`before` → `after`). Changing the hits it takes to go
 * down changes the health of those already up by the same amount, so a fresh enemy stays fresh
 * and a hurt one stays hurt, but never leaves one at 0 or over the new maximum. Everything else
 * in the tuning is read afresh each step and needs nothing here.
 */
export function retuneEnemies(enemies: Enemy[], before: EnemyTuning, after: EnemyTuning): Enemy[] {
  const change = after.maxHealth - before.maxHealth;

  if (change === 0) {
    return enemies;
  }

  return enemies.map((enemy) =>
    isUp(enemy)
      ? { ...enemy, health: Math.max(1, Math.min(after.maxHealth, enemy.health + change)) }
      : enemy,
  );
}

/** The enemies that are up, as boxes to shoot at and to bump into. */
export function enemyTargets(enemies: readonly Enemy[]): Target[] {
  return enemies.filter(isUp).map((enemy) => ({ id: enemy.id, ...enemyBox(enemy.position) }));
}

function eyeOf(position: Vec3): Vec3 {
  return { x: position.x, y: position.y + ENEMY.eyeHeight, z: position.z };
}

/** Where enemies aim on the player: the middle of the chest. */
export function chestOf(position: Vec3): Vec3 {
  return { x: position.x, y: position.y + PLAYER_SIZE.height * 0.6, z: position.z };
}

/**
 * Whether the enemy notices the player now. Within sight range and in plain view, it sees the
 * player if it is already alert, or if the player is in front of it; it hears a player who is
 * very close, whichever way it faces.
 */
export function seesPlayer(
  enemy: Enemy,
  {
    player,
    level,
    sightRange = ENEMY_TUNING.sightRange,
  }: { player: PlayerView; level: Level; sightRange?: number },
): boolean {
  if (!player.alive) {
    return false;
  }

  const eye = eyeOf(enemy.position);
  const chest = chestOf(player.position);
  const distance = Math.hypot(chest.x - eye.x, chest.y - eye.y, chest.z - eye.z);

  if (distance > sightRange) {
    return false;
  }

  const inFront =
    Math.abs(wrapAngle(yawToward(eye, chest, enemy.facing) - enemy.facing)) <= ENEMY.fieldOfView;
  const noticed = enemy.mood !== 'patrol' || inFront || distance <= ENEMY.hearingRange;

  return noticed && clearLine(eye, chest, level.blocks);
}

/**
 * The direction to walk to reach `goal`: straight there when the way is clear, otherwise along a
 * path round the blocks, worked out again every `repathInterval` or when the goal moves.
 */
function steer(
  enemy: Enemy,
  { goal, grid, dt }: { goal: Vec3; grid: NavGrid; dt: number },
): Pick<Enemy, 'path' | 'pathGoal' | 'repath'> & { toward: Vec3 | null } {
  if (lineWalkable(grid, enemy.position, goal)) {
    return { path: [], pathGoal: null, repath: 0, toward: goal };
  }

  let path = enemy.path;
  let pathGoal = enemy.pathGoal;
  let repath = Math.max(0, enemy.repath - dt);
  const goalMoved = !pathGoal || flatDistance(pathGoal, goal) > 1;

  if (path.length === 0 || repath === 0 || goalMoved) {
    path = findPath(grid, enemy.position, goal) ?? [];
    pathGoal = goal;
    repath = ENEMY.repathInterval;
  }

  // Drop the points already reached.
  while (path.length > 1 && flatDistance(enemy.position, path[0]) < 0.3) {
    path = path.slice(1);
  }

  return { path, pathGoal, repath, toward: path[0] ?? null };
}

function unit(dx: number, dz: number): { x: number; z: number } {
  const length = Math.hypot(dx, dz);

  return length < 1e-6 ? { x: 0, z: 0 } : { x: dx / length, z: dz / length };
}

/**
 * Move by `velocity · dt`, one axis at a time, stopping on an axis that would run into a block,
 * leave the map, or come closer into the player or another enemy. Moving *away* from someone it
 * already overlaps is always allowed, so nobody can get stuck inside anyone else.
 */
function moveBody({
  position,
  velocity,
  dt,
  level,
  others,
}: {
  position: Vec3;
  velocity: { x: number; z: number };
  dt: number;
  level: Level;
  others: readonly Box[];
}): { position: Vec3; blocked: boolean } {
  const half = ENEMY.width / 2;
  const limit = level.halfExtent - half;
  let current = position;
  let blocked = false;

  for (const axis of ['x', 'z'] as const) {
    const step = velocity[axis] * dt;

    if (step === 0) {
      continue;
    }

    const next = { ...current, [axis]: current[axis] + step };
    const box = enemyBox(next);
    const before = enemyBox(current);
    const hitsBlock = level.blocks.some((block) => overlaps(box, block));
    const outside = Math.abs(next[axis]) > limit;
    const crowds = others.some((other) => {
      if (!overlaps(box, other)) {
        return false;
      }
      const otherCenter = (other.min[axis] + other.max[axis]) / 2;
      const wasCenter = (before.min[axis] + before.max[axis]) / 2;
      return Math.abs(next[axis] - otherCenter) < Math.abs(wasCenter - otherCenter);
    });

    if (hitsBlock || outside || crowds) {
      blocked = true;
    } else {
      current = next;
    }
  }

  return { position: current, blocked };
}

function fireIntervalOf(id: number, tuning: EnemyTuning): number {
  return tuning.fireInterval + (id % 3) * 0.3;
}

/** Whether some other enemy is winding up, or fired a moment ago: then it is not this one's turn. */
function someoneElseShooting(
  enemies: readonly Enemy[],
  index: number,
  tuning: EnemyTuning,
): boolean {
  return enemies.some(
    (other, i) =>
      i !== index &&
      isUp(other) &&
      (other.windup !== null ||
        other.cooldown > fireIntervalOf(other.id, tuning) - tuning.volleyGap),
  );
}

/** Back to patrolling: forget the player. */
function calmDown(enemy: Enemy): Enemy {
  return {
    ...enemy,
    mood: 'patrol',
    lastSeen: null,
    memory: 0,
    windup: null,
    path: [],
    pathGoal: null,
  };
}

/** One step of an enemy that is up: notice, decide where to go, move, and maybe fire. */
function think(
  enemy: Enemy,
  {
    index,
    enemies,
    world,
    player,
    dt,
  }: {
    index: number;
    enemies: readonly Enemy[];
    world: EnemyWorld;
    player: PlayerView;
    dt: number;
  },
): { enemy: Enemy; shot: Shot | null; spotted: boolean } {
  const { level, grid, tuning } = world;
  const spawn = level.enemies[enemy.id];
  let next: Enemy = { ...enemy, hurt: Math.max(0, enemy.hurt - dt), age: enemy.age + dt };

  // Notice.
  const sees = seesPlayer(next, { player, level, sightRange: tuning.sightRange });
  const spotted = sees && next.mood !== 'chase';

  if (!player.alive) {
    next = next.mood === 'patrol' ? next : calmDown(next);
  } else if (sees) {
    next = {
      ...next,
      mood: 'chase',
      lastSeen: { ...player.position },
      memory: ENEMY.memory,
      cooldown: spotted ? Math.max(next.cooldown, ENEMY.reaction) : next.cooldown,
    };
  } else if (next.mood === 'chase') {
    next = { ...next, mood: 'search', windup: null };
  }

  if (next.mood === 'search') {
    const memory = next.memory - dt;
    next = memory <= 0 ? calmDown(next) : { ...next, memory };
  }

  // Decide which way to go, and how fast.
  let desired = { x: 0, z: 0 };
  let facing = next.facing;
  let strafing = false;

  if (next.mood === 'chase') {
    const toPlayer = unit(player.position.x - next.position.x, player.position.z - next.position.z);
    const distance = flatDistance(next.position, player.position);
    facing = yawToward(next.position, player.position, facing);

    if (next.windup !== null) {
      // Planted while winding up: steady aim, and a fair chance to hit it back.
    } else if (distance > ENEMY.farRange) {
      const route = steer(next, { goal: player.position, grid, dt });
      next = { ...next, path: route.path, pathGoal: route.pathGoal, repath: route.repath };
      if (route.toward) {
        const way = unit(route.toward.x - next.position.x, route.toward.z - next.position.z);
        desired = { x: way.x * tuning.chaseSpeed, z: way.z * tuning.chaseSpeed };
      }
    } else if (distance < ENEMY.nearRange) {
      desired = { x: -toPlayer.x * tuning.strafeSpeed, z: -toPlayer.z * tuning.strafeSpeed };
    } else {
      // Sideways to the player: its right is (cos, -sin) of its yaw, i.e. (z, -x) of the heading.
      strafing = true;
      desired = {
        x: toPlayer.z * next.strafe * tuning.strafeSpeed,
        z: -toPlayer.x * next.strafe * tuning.strafeSpeed,
      };
    }
  } else if (next.mood === 'search' && next.lastSeen) {
    if (flatDistance(next.position, next.lastSeen) > 0.5) {
      const route = steer(next, { goal: next.lastSeen, grid, dt });
      next = { ...next, path: route.path, pathGoal: route.pathGoal, repath: route.repath };
      if (route.toward) {
        const way = unit(route.toward.x - next.position.x, route.toward.z - next.position.z);
        desired = { x: way.x * tuning.chaseSpeed, z: way.z * tuning.chaseSpeed };
        facing = Math.atan2(way.x, way.z);
      }
    } else {
      // Got there and nobody's home: look around.
      facing = next.facing + 2 * dt;
    }
  } else if (next.wait > 0) {
    next = { ...next, wait: Math.max(0, next.wait - dt) };
  } else {
    const goal = spawn.patrol[next.waypoint];
    const reach = tuning.patrolSpeed * dt;

    if (flatDistance(next.position, goal) <= reach) {
      next = {
        ...next,
        position: { ...next.position, x: goal.x, z: goal.z },
        waypoint: (next.waypoint + 1) % spawn.patrol.length,
        wait: ENEMY.pause,
      };
    } else {
      const route = steer(next, { goal, grid, dt });
      next = { ...next, path: route.path, pathGoal: route.pathGoal, repath: route.repath };
      if (route.toward) {
        const way = unit(route.toward.x - next.position.x, route.toward.z - next.position.z);
        desired = { x: way.x * tuning.patrolSpeed, z: way.z * tuning.patrolSpeed };
        facing = Math.atan2(way.x, way.z);
      }
    }
  }

  // Keep some room from the others, so they spread out instead of queueing in a line.
  const others: Box[] = [playerBox(player.position)];
  for (const [i, other] of enemies.entries()) {
    if (i === index || !isUp(other)) {
      continue;
    }
    others.push(enemyBox(other.position));
    const gap = flatDistance(next.position, other.position);
    if (
      gap < ENEMY.spacing &&
      gap > 1e-6 &&
      (desired.x !== 0 || desired.z !== 0 || next.mood === 'chase')
    ) {
      const push = ((ENEMY.spacing - gap) / ENEMY.spacing) * tuning.strafeSpeed;
      desired = {
        x: desired.x + ((next.position.x - other.position.x) / gap) * push,
        z: desired.z + ((next.position.z - other.position.z) / gap) * push,
      };
    }
  }

  const moved = moveBody({ position: next.position, velocity: desired, dt, level, others });
  let strafe = next.strafe;
  let strafeTimer = next.strafeTimer - (strafing ? dt : 0);

  // Switch sides now and then, and at once when a wall is in the way.
  if (strafing && (moved.blocked || strafeTimer <= 0)) {
    strafe = strafe === 1 ? -1 : 1;
    strafeTimer = ENEMY.strafeSwitch + (enemy.id % 3) * 0.35;
  }

  next = { ...next, position: moved.position, facing: wrapAngle(facing), strafe, strafeTimer };

  // Fire: wind up while it can see the player in range, then let the bolt go.
  let shot: Shot | null = null;
  let cooldown = Math.max(0, next.cooldown - dt);
  let windup = next.windup;
  const inRange = flatDistance(next.position, player.position) <= ENEMY.attackRange;

  if (windup !== null) {
    windup += dt;

    if (!sees) {
      windup = null;
    } else if (windup >= tuning.windup) {
      const eye = eyeOf(next.position);
      shot = {
        origin: {
          x: eye.x + Math.sin(next.facing) * 0.45,
          y: eye.y,
          z: eye.z + Math.cos(next.facing) * 0.45,
        },
        target: chestOf(player.position),
      };
      windup = null;
      cooldown = fireIntervalOf(enemy.id, tuning);
    }
  } else if (
    next.mood === 'chase' &&
    sees &&
    inRange &&
    cooldown === 0 &&
    !someoneElseShooting(enemies, index, tuning)
  ) {
    windup = 0;
  }

  return { enemy: { ...next, cooldown, windup }, shot, spotted };
}

/**
 * One fixed step for every enemy. Those up notice the player, move and maybe fire; those down
 * collapse and, after `respawnDelay`, come back at the start of their patrol (once the player
 * isn't standing there). Enemies never walk into the player, so the player can treat them as
 * solid without being shoved. Returns the bolts fired this step.
 */
export function stepEnemies(
  enemies: readonly Enemy[],
  { world, player, dt }: { world: EnemyWorld; player: PlayerView; dt: number },
): { enemies: Enemy[]; shots: Shot[] } {
  const next: Enemy[] = [...enemies];
  const shots: Shot[] = [];
  const spotters: Enemy[] = [];

  for (const [index, enemy] of enemies.entries()) {
    if (enemy.downFor !== null) {
      const spawn = world.level.enemies[enemy.id];
      const downFor = enemy.downFor + dt;
      const comesBack =
        downFor >= world.tuning.respawnDelay &&
        !overlaps(enemyBox(spawn.patrol[0]), playerBox(player.position));

      next[index] = comesBack
        ? spawnEnemy(spawn, enemy.id, world.tuning)
        : { ...enemy, downFor, hurt: Math.max(0, enemy.hurt - dt) };
      continue;
    }

    // Each enemy sees the others where they have already moved to this step.
    const result = think(enemy, { index, enemies: next, world, player, dt });
    next[index] = result.enemy;

    if (result.shot) {
      shots.push(result.shot);
    }
    if (result.spotted) {
      spotters.push(result.enemy);
    }
  }

  // Whoever spotted the player alerts those nearby who haven't: they come and look.
  for (const spotter of spotters) {
    for (const [index, enemy] of next.entries()) {
      if (
        isUp(enemy) &&
        enemy.mood === 'patrol' &&
        flatDistance(enemy.position, spotter.position) <= ENEMY.alertRange
      ) {
        next[index] = alert(enemy, player.position);
      }
    }
  }

  return { enemies: next, shots };
}

/** Make an enemy come looking for the player at `at`, unless it is already fighting. */
function alert(enemy: Enemy, at: Vec3): Enemy {
  if (enemy.mood === 'chase') {
    return enemy;
  }

  return { ...enemy, mood: 'search', lastSeen: { ...at }, memory: ENEMY.memory, wait: 0 };
}

/**
 * Apply this step's hits (target ids, one per projectile that hit) to the enemies. Each hit costs
 * one health and flashes the enemy; the hit that takes the last health brings it down. A hit
 * enemy that wasn't fighting comes looking for the player (`shooter`, where the shot came from).
 * Hits on an enemy already down are ignored. Returns how many went down, for the score.
 */
export function hitEnemies(
  enemies: Enemy[],
  hits: readonly number[],
  shooter: Vec3,
): { enemies: Enemy[]; downed: number } {
  if (hits.length === 0) {
    return { enemies, downed: 0 };
  }

  let downed = 0;
  const next = enemies.map((enemy) => {
    let health = enemy.health;

    for (const id of hits) {
      if (id === enemy.id && health > 0) {
        health -= 1;
      }
    }

    if (health === enemy.health || !isUp(enemy)) {
      return enemy;
    }

    if (health === 0) {
      downed += 1;
      return { ...enemy, health, hurt: ENEMY.hurtFlash, downFor: 0, windup: null };
    }

    return { ...alert(enemy, shooter), health, hurt: ENEMY.hurtFlash };
  });

  return { enemies: next, downed };
}

/**
 * Cut these enemies down (by id): a laser went through them. Whatever health they had, they are
 * down at once, and marked `sliced`, so the engine draws their pieces rather than a body. Those
 * already down are left alone. Returns how many went down, for the score.
 */
export function sliceEnemies(
  enemies: Enemy[],
  ids: readonly number[],
): { enemies: Enemy[]; downed: number } {
  let downed = 0;
  const next = enemies.map((enemy) => {
    if (!isUp(enemy) || !ids.includes(enemy.id)) {
      return enemy;
    }

    downed += 1;
    return { ...enemy, health: 0, downFor: 0, windup: null, sliced: true };
  });

  return downed === 0 ? { enemies, downed } : { enemies: next, downed };
}

/** The enemies that went down between `before` and `after`: the same enemies, a step apart. */
export function newlyDown(before: readonly Enemy[], after: readonly Enemy[]): Enemy[] {
  return after.filter((enemy, index) => enemy.downFor !== null && before[index]?.downFor === null);
}
