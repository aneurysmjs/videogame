/**
 * The player's health as plain data plus pure functions: taking hits, healing back, going down
 * and coming back. Kept apart from `physics.ts`, which only knows how the body moves.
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
  maxHealth: 100,
  /** One enemy bolt, unless the editor changes it: ten to go down from full health. */
  boltDamage: 10,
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

export const FRESH_VITALS: Vitals = {
  health: VITALS.maxHealth,
  hurt: 0,
  sinceHit: VITALS.regenDelay,
  downFor: null,
  shield: VITALS.spawnShield,
};

export function isAlive(vitals: Vitals): boolean {
  return vitals.downFor === null;
}

/**
 * Take `hits` bolts at once, `perHit` health each. Ignored while down or shielded. Losing the last
 * health is going down.
 */
export function damage(vitals: Vitals, hits: number, perHit: number = VITALS.boltDamage): Vitals {
  if (hits <= 0 || perHit <= 0 || !isAlive(vitals) || vitals.shield > 0) {
    return vitals;
  }

  const health = Math.max(0, vitals.health - hits * perHit);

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

/**
 * One fixed step: timers run down, health comes back after a quiet spell, and a player who has
 * been down for `respawnDelay` comes back with full health (`respawned` says when, so the engine
 * can put the body back at the spawn).
 */
export function stepVitals(vitals: Vitals, dt: number): VitalsStep {
  if (vitals.downFor !== null) {
    const downFor = vitals.downFor + dt;

    return downFor >= VITALS.respawnDelay
      ? { vitals: FRESH_VITALS, respawned: true }
      : { vitals: { ...vitals, downFor, hurt: Math.max(0, vitals.hurt - dt) }, respawned: false };
  }

  const sinceHit = vitals.sinceHit + dt;
  const healing = sinceHit >= VITALS.regenDelay ? VITALS.regenRate * dt : 0;

  return {
    vitals: {
      ...vitals,
      health: Math.min(VITALS.maxHealth, vitals.health + healing),
      hurt: Math.max(0, vitals.hurt - dt),
      sinceHit,
      shield: Math.max(0, vitals.shield - dt),
    },
    respawned: false,
  };
}
