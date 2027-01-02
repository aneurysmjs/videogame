/**
 * The player's health as plain data plus pure functions: taking hits, healing back (by herself, and
 * by her drones: `repair`), going down and coming back. Kept apart from `physics.ts`, which only knows how the body moves. How much
 * health she has is her character's (`CharacterTuning.health`), given as `maxHealth`; the rest
 * (`VITALS`) is the same for everyone.
 */

export interface Vitals {
  health: number;
  /** Seconds left of the flash that shows a hit landed. */
  hurt: number;
  /** Seconds since the last hit, for healing back. */
  sinceHit: number;
  /** Seconds since going down, or `null` while up. */
  downFor: number | null;
  /** Seconds left of not taking damage, right after coming back. */
  shield: number;
}

export const VITALS = {
  hurtFlash: 0.3,
  /** Health comes back after this long without a hit... */
  regenDelay: 5,
  /** ...at this many points per second. */
  regenRate: 12,
  /** Seconds down before coming back at the spawn. */
  respawnDelay: 3,
  /** Seconds of protection after coming back, so nobody is shot again on arrival. */
  spawnShield: 2,
} as const;

/**
 * Her vitals as she starts and as she comes back: all of her health (`maxHealth`, her
 * character's), unhurt, and shielded a moment.
 */
export function freshVitals(maxHealth: number): Vitals {
  return {
    health: maxHealth,
    hurt: 0,
    sinceHit: VITALS.regenDelay,
    downFor: null,
    shield: VITALS.spawnShield,
  };
}

export function isAlive(vitals: Vitals): boolean {
  return vitals.downFor === null;
}

/**
 * Take `amount` points of health off her at once: what hurt her this time, all together
 * (`lib/damage.ts`). Ignored while down or shielded. Losing the last health is going down.
 */
export function damage(vitals: Vitals, amount: number): Vitals {
  if (amount <= 0 || !isAlive(vitals) || vitals.shield > 0) {
    return vitals;
  }

  const health = Math.max(0, vitals.health - amount);

  return {
    ...vitals,
    health,
    hurt: VITALS.hurtFlash,
    sinceHit: 0,
    downFor: health === 0 ? 0 : null,
  };
}

export interface VitalsStep {
  vitals: Vitals;
  respawned: boolean;
}

export interface StepVitalsParams {
  /** Seconds: the fixed step. */
  dt: number;
  /** Her character's health as tuned now: she heals up to it, and comes back with it. */
  maxHealth: number;
}

/** Whether she comes back in a step of `dt`: she has then been down for `respawnDelay`. */
export function comesBack({ downFor }: Vitals, dt: number): boolean {
  return downFor !== null && downFor + dt >= VITALS.respawnDelay;
}

/**
 * One fixed step: timers run down, health comes back after a quiet spell, up to `maxHealth` and
 * never past it, and a player who has been down for `respawnDelay` comes back with all of it
 * (`respawned` says when, so the engine can put the body back at the spawn).
 */
export function stepVitals(vitals: Vitals, { dt, maxHealth }: StepVitalsParams): VitalsStep {
  if (vitals.downFor !== null) {
    const downFor = vitals.downFor + dt;

    return comesBack(vitals, dt)
      ? { vitals: freshVitals(maxHealth), respawned: true }
      : { vitals: { ...vitals, downFor, hurt: Math.max(0, vitals.hurt - dt) }, respawned: false };
  }

  const sinceHit = vitals.sinceHit + dt;
  const healing = sinceHit >= VITALS.regenDelay ? VITALS.regenRate * dt : 0;

  return {
    vitals: {
      ...vitals,
      health: Math.min(maxHealth, vitals.health + healing),
      hurt: Math.max(0, vitals.hurt - dt),
      sinceHit,
      shield: Math.max(0, vitals.shield - dt),
    },
    respawned: false,
  };
}

export interface RepairParams {
  /** Points of health her drones give back this step (`squadRepair`, `lib/drones.ts`). */
  points: number;
  /** Her character's health as tuned now: a repair takes her up to it, never past it. */
  maxHealth: number;
}

/**
 * Her vitals with `points` of health given back by her drones (`squadRepair`): up to `maxHealth`,
 * never past it, and never while she is down (no repair brings her back). It is no regeneration:
 * the seconds since her last hit (`sinceHit`) stay as they are, so her own healing still waits
 * `regenDelay` after a hit, and a repair adds to it once it starts. Nothing to give, or nobody to
 * give it to, and she is as she was (the same object).
 */
export function repair(vitals: Vitals, { points, maxHealth }: RepairParams): Vitals {
  if (points <= 0 || !isAlive(vitals) || vitals.health >= maxHealth) {
    return vitals;
  }

  return { ...vitals, health: Math.min(maxHealth, vitals.health + points) };
}

export interface RetuneVitalsParams {
  /** Her character's health before the tuning changed. */
  from: number;
  /** And after. */
  to: number;
}

/**
 * Her vitals under a new health for her character (`from` → `to`), as an enemy's under its type's
 * (`retuneEnemies`): while she is up, her health moves by as much, so full stays full and hurt
 * stays hurt, but never under a point (nor under what she has, if she has less) or over `to`.
 * Down, nothing changes: she comes back with `to` (`stepVitals`).
 */
export function retuneVitals(vitals: Vitals, { from, to }: RetuneVitalsParams): Vitals {
  if (from === to || !isAlive(vitals)) {
    return vitals;
  }
  const health = Math.max(Math.min(1, vitals.health), Math.min(to, vitals.health + to - from));

  return health === vitals.health ? vitals : { ...vitals, health };
}
