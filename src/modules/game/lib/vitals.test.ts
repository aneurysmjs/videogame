import { describe, expect, it } from 'vitest';
import {
  damage,
  FRESH_VITALS,
  isAlive,
  stepVitals,
  type Vitals,
  VITALS,
  type VitalsStep,
} from '@/modules/game/lib/vitals';

const DT = 1 / 60;
/** Fresh, with the spawn shield already worn off. */
const exposed: Vitals = { ...FRESH_VITALS, shield: 0 };

function run(vitals: Vitals, seconds: number): VitalsStep {
  let state: VitalsStep = { vitals, respawned: false };
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const next = stepVitals(state.vitals, DT);
    state = { vitals: next.vitals, respawned: state.respawned || next.respawned };
  }
  return state;
}

describe('damage', () => {
  it('takes the points it is given and flashes', () => {
    const hit = damage(exposed, 20);

    expect(hit.health).toBe(VITALS.maxHealth - 20);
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
    expect(damage(FRESH_VITALS, 30)).toBe(FRESH_VITALS);
  });
});

describe('stepVitals', () => {
  it('heals back after a quiet spell, up to full', () => {
    const hurt = damage(exposed, 30);
    const soon = run(hurt, VITALS.regenDelay - 0.5).vitals;

    expect(soon.health).toBe(hurt.health);

    const later = run(hurt, VITALS.regenDelay + 30).vitals;
    expect(later.health).toBe(VITALS.maxHealth);
  });

  it('comes back fresh and shielded after the respawn delay', () => {
    const down = damage({ ...exposed, health: 1 }, 10);

    expect(run(down, VITALS.respawnDelay - 0.1).respawned).toBe(false);

    const back = run(down, VITALS.respawnDelay + 0.1);
    expect(back.respawned).toBe(true);
    expect(back.vitals.health).toBe(VITALS.maxHealth);
    expect(isAlive(back.vitals)).toBe(true);
    expect(back.vitals.shield).toBeGreaterThan(0);
  });
});

describe('damage of nothing', () => {
  const exposed = { ...FRESH_VITALS, shield: 0 };

  it('does nothing at 0 damage: no flash, and the healing clock keeps running', () => {
    expect(damage(exposed, 0)).toBe(exposed);
  });
});
