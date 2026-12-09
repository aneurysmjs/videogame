import type { Box, EnemySpawn, Vec3 } from '@/modules/game/lib/level';
import { overlaps } from '@/modules/game/lib/physics';

/**
 * Enemies as plain data plus pure functions: they walk their patrols, take hits, go down and come
 * back. No three.js: the engine steps them at the fixed physics rate and draws what they hold.
 */

export interface Enemy {
  /** Its index in the level's `enemies`: stable for the whole game, across respawns. */
  id: number;
  /** Feet, like the player's position. */
  position: Vec3;
  /** Which way it looks, as a yaw (0 = +z), like the player's `facing`. */
  facing: number;
  health: number;
  /** The patrol point it is walking to. */
  waypoint: number;
  /** Seconds left to stand at the point it just reached. */
  wait: number;
  /** Seconds left of the flash that shows it was hit. */
  hurt: number;
  /** Seconds since it went down, or `null` while it is up. */
  downFor: number | null;
  /** Seconds since it (re)appeared, so the engine can pop it in. */
  age: number;
}

/** An enemy that can be hit, as a box with its id, for the shooting to sweep against. */
export interface Target extends Box {
  id: number;
}

export const ENEMY = {
  width: 0.9,
  height: 1.5,
  /** Hits to take it down. */
  maxHealth: 3,
  /** Walking speed: a third of the player's, so it is a moving target but an easy one. */
  speed: 2.2,
  /** Seconds it stands at each patrol point before walking to the next. */
  pause: 0.8,
  hurtFlash: 0.15,
  /** Seconds it takes to collapse once down. */
  downDuration: 0.6,
  /** Seconds after going down before it comes back at the start of its patrol. */
  respawnDelay: 5,
} as const;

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

/** An enemy at the start of its patrol, at full health, facing the next point. */
function spawnEnemy(spawn: EnemySpawn, id: number): Enemy {
  const start = spawn.patrol[0];
  const next = spawn.patrol[1 % spawn.patrol.length];

  return {
    id,
    position: { ...start },
    facing: next === start ? 0 : Math.atan2(next.x - start.x, next.z - start.z),
    health: ENEMY.maxHealth,
    waypoint: 1 % spawn.patrol.length,
    wait: 0,
    hurt: 0,
    downFor: null,
    age: 0,
  };
}

export function createEnemies(spawns: readonly EnemySpawn[]): Enemy[] {
  return spawns.map((spawn, id) => spawnEnemy(spawn, id));
}

/** The enemies that are up, as boxes to shoot at and to bump into. */
export function enemyTargets(enemies: readonly Enemy[]): Target[] {
  return enemies.filter(isUp).map((enemy) => ({ id: enemy.id, ...enemyBox(enemy.position) }));
}

/** Walk one enemy along its patrol for `dt`; it waits rather than walk into the player. */
function patrol(enemy: Enemy, spawn: EnemySpawn, player: Box, dt: number): Enemy {
  if (enemy.wait > 0) {
    return { ...enemy, wait: Math.max(0, enemy.wait - dt) };
  }

  const target = spawn.patrol[enemy.waypoint];
  const dx = target.x - enemy.position.x;
  const dz = target.z - enemy.position.z;
  const distance = Math.hypot(dx, dz);
  const reach = ENEMY.speed * dt;
  const arrived = distance <= reach;
  const position = arrived
    ? { ...target }
    : {
        x: enemy.position.x + (dx / distance) * reach,
        y: enemy.position.y,
        z: enemy.position.z + (dz / distance) * reach,
      };

  // Enemies never move into the player, so the player can treat them as solid without ever
  // being shoved: they stop, and walk on once the way is clear.
  if (overlaps(enemyBox(position), player)) {
    return enemy;
  }

  return {
    ...enemy,
    position,
    facing: distance > 1e-6 ? Math.atan2(dx, dz) : enemy.facing,
    waypoint: arrived ? (enemy.waypoint + 1) % spawn.patrol.length : enemy.waypoint,
    wait: arrived ? ENEMY.pause : 0,
  };
}

/**
 * One fixed step for every enemy: those up walk their patrols, those down collapse and, after
 * `respawnDelay`, come back at the start of their patrol (once the player isn't standing there).
 * `player` is the player's box, which enemies walk around by waiting for it to move.
 */
export function stepEnemies(
  enemies: readonly Enemy[],
  spawns: readonly EnemySpawn[],
  player: Box,
  dt: number,
): Enemy[] {
  return enemies.map((enemy) => {
    const spawn = spawns[enemy.id];

    if (enemy.downFor !== null) {
      const downFor = enemy.downFor + dt;
      const comesBack =
        downFor >= ENEMY.respawnDelay && !overlaps(enemyBox(spawn.patrol[0]), player);

      return comesBack
        ? spawnEnemy(spawn, enemy.id)
        : { ...enemy, downFor, hurt: Math.max(0, enemy.hurt - dt) };
    }

    const walked = patrol(enemy, spawn, player, dt);

    return {
      ...walked,
      hurt: Math.max(0, enemy.hurt - dt),
      age: enemy.age + dt,
    };
  });
}

/**
 * Apply this step's hits (target ids, one per projectile that hit) to the enemies. Each hit costs
 * one health and flashes the enemy; the hit that takes the last health brings it down. Hits on an
 * enemy already down are ignored. Returns how many went down, for the score.
 */
export function hitEnemies(
  enemies: Enemy[],
  hits: readonly number[],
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
    }

    return {
      ...enemy,
      health,
      hurt: ENEMY.hurtFlash,
      downFor: health === 0 ? 0 : null,
    };
  });

  return { enemies: next, downed };
}
