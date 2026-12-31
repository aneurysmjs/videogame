import { describe, expect, it } from 'vitest';
import {
  TEST_CHARGED_RIFLE,
  TEST_CONTENT,
  TEST_GRENADE_LAUNCHER,
  TEST_GUN,
  TEST_HER_FOUR,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_MAGAZINE,
  TEST_SALVO_LAUNCHER,
  TEST_SCOPED_GUN,
  TEST_TUNING,
  TEST_FRAG_GRENADE,
  TEST_FRAG_ROUNDS,
} from '@/modules/game/lib/fixtures';
import {
  heatHud,
  initialHud,
  INITIAL_WEAPON_HUD,
  magazineHud,
  READY_STEPS,
  reportHealth,
  retuneHealth,
  sameWeaponHud,
  weaponHud,
  weaponSlots,
} from '@/modules/game/lib/hud';
import type { Magazine } from '@/modules/game/lib/magazine';

/** The HUD as a game starts with her health in the fixtures. */
const FULL_HUD = initialHud(TEST_TUNING.characters['test-player'].health);

describe('initialHud', () => {
  it('starts full at her character’s health, no hit taken', () => {
    expect(FULL_HUD).toEqual({ health: 100, hits: 0 });
    expect(initialHud(125)).toEqual({ health: 125, hits: 0 });
  });
});

describe('reportHealth', () => {
  it('counts a drop in health as a hit', () => {
    const hit = reportHealth(FULL_HUD, 88);

    expect(hit).toEqual({ health: 88, hits: 1 });
    expect(reportHealth(hit, 76).hits).toBe(2);
  });

  it('does not count healing or coming back as a hit', () => {
    const healed = reportHealth({ health: 40, hits: 3 }, 41);

    expect(healed).toEqual({ health: 41, hits: 3 });
  });

  it('keeps the same state for the same health', () => {
    expect(reportHealth(FULL_HUD, FULL_HUD.health)).toBe(FULL_HUD);
  });
});

describe('retuneHealth', () => {
  it('shows her health moved by new tuning, and counts no hit either way', () => {
    const hurt = { health: 60, hits: 2 };

    expect(retuneHealth(hurt, 85)).toEqual({ health: 85, hits: 2 });
    expect(retuneHealth(hurt, 35)).toEqual({ health: 35, hits: 2 });
    expect(retuneHealth(hurt, 60)).toBe(hurt);
  });
});

describe('weaponHud', () => {
  it('reads ready before her launcher has fired, and once it has reloaded', () => {
    expect(weaponHud({ armed: 1, reload: 0, cooldown: 0 })).toEqual({
      armed: 1,
      switching: null,
      ready: 1,
      magazines: {},
      heats: {},
      planted: {},
    });
    expect(weaponHud({ armed: 2, reload: 0, cooldown: 3 })).toEqual({
      armed: 2,
      switching: null,
      ready: 1,
      magazines: {},
      heats: {},
      planted: {},
    });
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

describe('weaponHud with a switch', () => {
  it('shows how far the switch has gone in steps, rounded down, and none once it is up', () => {
    const at = (switching: number | null) =>
      weaponHud({ armed: 2, switching, reload: 0, cooldown: 0 }).switching;

    expect(at(null)).toBeNull();
    expect(at(0)).toBe(0);
    expect(at(0.52)).toBe(10 / READY_STEPS);
    expect(at(0.999)).toBe(1 - 1 / READY_STEPS);
  });

  it('is due a report as the switch goes on, and once it is over', () => {
    const going = weaponHud({ armed: 2, switching: 0.25, reload: 0, cooldown: 0 });

    expect(sameWeaponHud(going, { ...going, switching: 0.3 })).toBe(false);
    expect(sameWeaponHud(going, { ...going, switching: null })).toBe(false);
    expect(sameWeaponHud(going, { ...going })).toBe(true);
  });
});

describe('magazineHud', () => {
  const report = (magazine: Magazine) => magazineHud({ magazine, tuning: TEST_MAGAZINE });

  it('shows the rounds left of those it holds, and no reload', () => {
    expect(report({ rounds: 2, loading: null })).toEqual({
      rounds: 2,
      of: TEST_MAGAZINE.rounds,
      loading: null,
    });
  });

  it('shows the spares of a magazine that has some, and one fewer is news', () => {
    const shown = (spare: number) =>
      magazineHud({ magazine: { rounds: 1, loading: null, spare }, tuning: TEST_FRAG_ROUNDS });
    const hud = (spare: number) => ({ ...INITIAL_WEAPON_HUD, magazines: { 2: shown(spare) } });

    expect(shown(3)).toEqual({ rounds: 1, of: 1, spare: 3, loading: null });
    expect(sameWeaponHud(hud(3), hud(3))).toBe(true);
    expect(sameWeaponHud(hud(3), hud(2))).toBe(false);
  });

  it('shows how far it has reloaded in steps, rounded down', () => {
    expect(report({ rounds: 0, loading: 0 }).loading).toBe(0);
    expect(report({ rounds: 0, loading: TEST_MAGAZINE.reload / 2 }).loading).toBe(0.5);
    expect(report({ rounds: 0, loading: TEST_MAGAZINE.reload * 0.99 }).loading).toBe(
      1 - 1 / READY_STEPS,
    );
  });

  it('gives as many reports as steps while it reloads, not one a frame', () => {
    const shown = new Set<number | null>();
    for (let loading = 0; loading < TEST_MAGAZINE.reload; loading += 1 / 60) {
      shown.add(report({ rounds: 0, loading }).loading);
    }

    expect(shown.size).toBeLessThanOrEqual(READY_STEPS);
  });
});

describe('weaponHud with magazines', () => {
  it('reports each magazine by the key it is on', () => {
    const hud = weaponHud({
      armed: 3,
      reload: 0,
      cooldown: 0,
      magazines: { 3: { magazine: { rounds: 1, loading: null }, tuning: TEST_MAGAZINE } },
    });

    expect(hud.magazines).toEqual({ 3: { rounds: 1, of: TEST_MAGAZINE.rounds, loading: null } });
  });
});

describe('heatHud', () => {
  it('is cold for no heat', () => {
    expect(heatHud(null)).toEqual({ level: 0, overheated: false });
  });

  it('heating, rounds down: full only once it has overheated', () => {
    expect(heatHud({ level: 0.99, overheated: false })).toEqual({
      level: 1 - 1 / READY_STEPS,
      overheated: false,
    });
    expect(heatHud({ level: 1, overheated: true })).toEqual({ level: 1, overheated: true });
  });

  it('overheated, rounds up: empty only once it is cold', () => {
    expect(heatHud({ level: 0.01, overheated: true })).toEqual({
      level: 1 / READY_STEPS,
      overheated: true,
    });
  });
});

describe('weaponHud with heats', () => {
  it('reports each heat by the key its weapon is on', () => {
    const hud = weaponHud({
      armed: 4,
      reload: 0,
      cooldown: 0,
      heats: { 4: { level: 0.5, overheated: false } },
    });

    expect(hud.heats).toEqual({ 4: { level: 0.5, overheated: false } });
    expect(weaponHud({ armed: 4, reload: 0, cooldown: 0, heats: { 4: null } }).heats).toEqual({
      4: { level: 0, overheated: false },
    });
  });
});

describe('sameWeaponHud', () => {
  const with3 = (rounds: number, loading: number | null = null) => ({
    ...INITIAL_WEAPON_HUD,
    armed: 3 as const,
    magazines: { 3: { rounds, of: 3, loading } },
  });

  it('is the same for the same weapon, reload and magazines, as new objects', () => {
    expect(sameWeaponHud(with3(2), with3(2))).toBe(true);
    expect(sameWeaponHud(INITIAL_WEAPON_HUD, { ...INITIAL_WEAPON_HUD, magazines: {} })).toBe(true);
  });

  it('differs on a round spent, a reload step, a weapon taken up, or a magazine more', () => {
    expect(sameWeaponHud(with3(2), with3(1))).toBe(false);
    expect(sameWeaponHud(with3(0, 0.25), with3(0, 0.3))).toBe(false);
    expect(sameWeaponHud(with3(2), { ...with3(2), armed: 1 })).toBe(false);
    expect(sameWeaponHud(with3(2), { ...with3(2), ready: 0.5 })).toBe(false);
    expect(sameWeaponHud(INITIAL_WEAPON_HUD, with3(3))).toBe(false);
  });

  it('differs on a step of heat, or on overheating', () => {
    const hot = (level: number, overheated = false) => ({
      ...INITIAL_WEAPON_HUD,
      heats: { 4: { level, overheated } },
    });

    expect(sameWeaponHud(hot(0.5), hot(0.5))).toBe(true);
    expect(sameWeaponHud(hot(0.5), hot(0.55))).toBe(false);
    expect(sameWeaponHud(hot(1), hot(1, true))).toBe(false);
    expect(sameWeaponHud(INITIAL_WEAPON_HUD, hot(0))).toBe(false);
  });
});

describe('the charges she has planted, in the HUD', () => {
  it('differ with their count, or their cap', () => {
    const with2 = (count: number, of = 2) => ({
      ...INITIAL_WEAPON_HUD,
      planted: { 2: { count, of } },
    });

    expect(sameWeaponHud(with2(1), with2(1))).toBe(true);
    expect(sameWeaponHud(with2(1), with2(2))).toBe(false);
    expect(sameWeaponHud(with2(1), with2(1, 3))).toBe(false);
    expect(sameWeaponHud(INITIAL_WEAPON_HUD, with2(0))).toBe(false);
  });
});

describe('weaponSlots', () => {
  it('says which she throws by hand', () => {
    const content = { weapons: [TEST_GUN, TEST_FRAG_GRENADE] };

    expect(weaponSlots(content, { weapons: [TEST_GUN.id, TEST_FRAG_GRENADE.id] })).toEqual([
      expect.objectContaining({ key: 1, throws: false }),
      expect.objectContaining({ key: 2, fires: 'grenades', throws: true, salvo: false }),
    ]);
  });

  it('puts the weapons of her loadout on her keys in its order, named as their definitions name them', () => {
    expect(weaponSlots(TEST_CONTENT, TEST_CONTENT.characters[0].loadout)).toEqual([
      {
        key: 1,
        label: TEST_GUN.label,
        reloads: false,
        fires: 'shots',
        salvo: false,
        throws: false,
        charges: false,
        scoped: false,
      },
      {
        key: 2,
        label: TEST_LAUNCHER.label,
        reloads: true,
        fires: 'rockets',
        salvo: false,
        throws: false,
        charges: false,
        scoped: false,
      },
    ]);
    expect(weaponSlots(TEST_CONTENT, TEST_HER_FOUR)).toEqual([
      {
        key: 1,
        label: TEST_GUN.label,
        reloads: false,
        fires: 'shots',
        salvo: false,
        throws: false,
        charges: false,
        scoped: false,
      },
      {
        key: 2,
        label: TEST_LAUNCHER.label,
        reloads: true,
        fires: 'rockets',
        salvo: false,
        throws: false,
        charges: false,
        scoped: false,
      },
      {
        key: 3,
        label: TEST_GRENADE_LAUNCHER.label,
        reloads: false,
        fires: 'grenades',
        salvo: false,
        throws: false,
        charges: false,
        scoped: false,
      },
      {
        key: 4,
        label: TEST_LASER.label,
        reloads: false,
        fires: 'beam',
        salvo: false,
        throws: false,
        charges: false,
        scoped: false,
      },
    ]);
  });

  it('says which charges a salvo, for the controls to name its key', () => {
    // The grenade launcher with a salvo (it keeps its id): in place of the one without.
    const content = { weapons: [TEST_GUN, TEST_SALVO_LAUNCHER] };

    expect(weaponSlots(content, { weapons: [TEST_GUN.id, TEST_SALVO_LAUNCHER.id] })).toEqual([
      expect.objectContaining({ key: 1, salvo: false, charges: false }),
      expect.objectContaining({ key: 2, fires: 'grenades', salvo: true }),
    ]);
  });

  it('says which fires itself on a charge, for the controls to name its key', () => {
    const content = { weapons: [TEST_GUN, TEST_CHARGED_RIFLE] };

    expect(weaponSlots(content, { weapons: [TEST_GUN.id, TEST_CHARGED_RIFLE.id] })).toEqual([
      expect.objectContaining({ key: 1, charges: false }),
      expect.objectContaining({ key: 2, fires: 'hitscan', salvo: false, charges: true }),
    ]);
  });

  it('says which she looks through, for the controls to name its key', () => {
    const content = { weapons: [TEST_GUN, TEST_SCOPED_GUN] };

    expect(weaponSlots(content, { weapons: [TEST_GUN.id, TEST_SCOPED_GUN.id] })).toEqual([
      expect.objectContaining({ key: 1, scoped: false }),
      expect.objectContaining({ key: 2, scoped: true }),
    ]);
  });

  it('puts any weapon on any key: two carried are on 1 and 2, a launcher first reloading on 1', () => {
    expect(weaponSlots(TEST_CONTENT, { weapons: [TEST_LAUNCHER.id, TEST_LASER.id] })).toEqual([
      {
        key: 1,
        label: TEST_LAUNCHER.label,
        reloads: true,
        fires: 'rockets',
        salvo: false,
        throws: false,
        charges: false,
        scoped: false,
      },
      {
        key: 2,
        label: TEST_LASER.label,
        reloads: false,
        fires: 'beam',
        salvo: false,
        throws: false,
        charges: false,
        scoped: false,
      },
    ]);
  });
});
