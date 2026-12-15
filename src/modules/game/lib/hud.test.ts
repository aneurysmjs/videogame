import { describe, expect, it } from 'vitest';
import { TEST_CONTENT, TEST_GRENADE_LAUNCHER, TEST_LAUNCHER } from '@/modules/game/lib/fixtures';
import {
  INITIAL_HUD,
  READY_STEPS,
  reportHealth,
  weaponHud,
  weaponSlots,
} from '@/modules/game/lib/hud';

describe('reportHealth', () => {
  it('counts a drop in health as a hit', () => {
    const hit = reportHealth(INITIAL_HUD, 88);

    expect(hit).toEqual({ health: 88, hits: 1 });
    expect(reportHealth(hit, 76).hits).toBe(2);
  });

  it('does not count healing or coming back as a hit', () => {
    const healed = reportHealth({ health: 40, hits: 3 }, 41);

    expect(healed).toEqual({ health: 41, hits: 3 });
  });

  it('keeps the same state for the same health', () => {
    expect(reportHealth(INITIAL_HUD, INITIAL_HUD.health)).toBe(INITIAL_HUD);
  });
});

describe('weaponHud', () => {
  it('reads ready before her launcher has fired, and once it has reloaded', () => {
    expect(weaponHud({ armed: 1, reload: 0, cooldown: 0 })).toEqual({ armed: 1, ready: 1 });
    expect(weaponHud({ armed: 2, reload: 0, cooldown: 3 })).toEqual({ armed: 2, ready: 1 });
  });

  it('shows the reload in steps, rounded down: never ready while there is any left', () => {
    expect(weaponHud({ armed: 2, reload: 3, cooldown: 3 }).ready).toBe(0);
    expect(weaponHud({ armed: 2, reload: 1.5, cooldown: 3 }).ready).toBe(0.5);
    expect(weaponHud({ armed: 2, reload: 1.6, cooldown: 3 }).ready).toBe(9 / READY_STEPS);
    expect(weaponHud({ armed: 2, reload: 0.01, cooldown: 3 }).ready).toBe(1 - 1 / READY_STEPS);
  });

  it('gives as many reports as steps while it reloads, not one a frame', () => {
    const shown = new Set<number>();
    for (let reload = 3; reload >= 0; reload -= 1 / 60) {
      shown.add(weaponHud({ armed: 2, reload: Math.max(0, reload), cooldown: 3 }).ready);
    }

    expect(shown.size).toBeLessThanOrEqual(READY_STEPS + 1);
  });
});

describe('weaponSlots', () => {
  it('puts her gun on 1, her launcher on 2 and her grenade launcher on 3, named as their definitions name them', () => {
    const gun = TEST_CONTENT.weapons.find(({ id }) => id === TEST_CONTENT.player.weapon)!;

    expect(weaponSlots(TEST_CONTENT)).toEqual([
      { key: 1, label: gun.label, reloads: false },
      { key: 2, label: TEST_LAUNCHER.label, reloads: true },
      { key: 3, label: TEST_GRENADE_LAUNCHER.label, reloads: false },
    ]);
  });

  it('has only her gun when she carries nothing else', () => {
    const { launcher: _, grenadeLauncher: __, ...gunOnly } = TEST_CONTENT.player;

    expect(weaponSlots({ ...TEST_CONTENT, player: gunOnly }).map(({ key }) => key)).toEqual([1]);
  });

  it('keeps the grenade launcher on 3 without a launcher on 2', () => {
    const { launcher: _, ...noLauncher } = TEST_CONTENT.player;

    expect(weaponSlots({ ...TEST_CONTENT, player: noLauncher }).map(({ key }) => key)).toEqual([
      1, 3,
    ]);
  });
});
