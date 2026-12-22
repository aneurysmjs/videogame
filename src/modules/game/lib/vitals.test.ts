import { describe, expect, it } from 'vitest';
import { TEST_TUNING } from '@/modules/game/lib/fixtures';
import {
  damage,
  freshVitals,
  isAlive,
  retuneVitals,
  stepVitals,
  type Vitals,
  VITALS,
  type VitalsStep,
} from '@/modules/game/lib/vitals';

const DT = 1 / 60;
/** Her health in the fixtures: the game's as it was, frozen. */
const FULL = TEST_TUNING.characters['test-player'].health;
/** Fresh, with the spawn shield already worn off. */
const exposed: Vitals = { ...freshVitals(FULL), shield: 0 };

function run(vitals: Vitals, seconds: number): VitalsStep {
  let state: VitalsStep = { vitals, respawned: false };
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const next = stepVitals(state.vitals, { dt: DT, maxHealth: FULL });
    state = { vitals: next.vitals, respawned: state.respawned || next.respawned };
  }
  return state;
}

describe('freshVitals', () => {
  it('starts her with all of her character’s health, unhurt and shielded', () => {
    expect(freshVitals(125)).toEqual({
      health: 125,
      hurt: 0,
      sinceHit: VITALS.regenDelay,
      downFor: null,
      shield: VITALS.spawnShield,
    });
  });
});

describe('damage', () => {
  it('takes the points it is given and flashes', () => {
    const hit = damage(exposed, 20);

    expect(hit.health).toBe(FULL - 20);
    expect(hit.hurt).toBe(VITALS.hurtFlash);
    expect(isAlive(hit)).toBe(true);
  });

  it('goes down on losing the last health, and takes nothing more while down', () => {
    const down = damage({ ...exposed, health: 5 }, 10);

    expect(down.health).toBe(0);
    expect(isAlive(down)).toBe(false);
    expect(damage(down, 30)).toBe(down);
  });

  it('takes nothing while shielded, right after coming back', () => {
    const fresh = freshVitals(FULL);

    expect(damage(fresh, 30)).toBe(fresh);
  });
});

describe('stepVitals', () => {
  it('heals back after a quiet spell, up to full', () => {
    const hurt = damage(exposed, 30);
    const soon = run(hurt, VITALS.regenDelay - 0.5).vitals;

    expect(soon.health).toBe(hurt.health);

    const later = run(hurt, VITALS.regenDelay + 30).vitals;
    expect(later.health).toBe(FULL);
  });

  it('comes back fresh and shielded after the respawn delay', () => {
    const down = damage({ ...exposed, health: 1 }, 10);

    expect(run(down, VITALS.respawnDelay - 0.1).respawned).toBe(false);

    const back = run(down, VITALS.respawnDelay + 0.1);
    expect(back.respawned).toBe(true);
    expect(back.vitals.health).toBe(FULL);
    expect(isAlive(back.vitals)).toBe(true);
    expect(back.vitals.shield).toBeGreaterThan(0);
  });
});

describe('damage of nothing', () => {
  it('does nothing at 0 damage: no flash, and the healing clock keeps running', () => {
    expect(damage(exposed, 0)).toBe(exposed);
  });
});

describe('retuneVitals', () => {
  // The rest of the retune is `retuneGame`'s tests' (game.test.ts).
  it('never raises her to a point she has not got, when she has less', () => {
    const faint = { ...exposed, health: 0.5 };

    expect(retuneVitals(faint, { from: FULL, to: 50 })).toBe(faint);
  });
});
