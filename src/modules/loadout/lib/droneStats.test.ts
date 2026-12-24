import { describe, expect, it } from 'vitest';
import { getI18n } from '@/lib/i18n';
import type { Content, DroneDefinition } from '@/modules/game/lib/content';
import { droneKindsOf } from '@/modules/game/lib/droneKinds';
import type { DroneTuning } from '@/modules/game/lib/drones';
import {
  TEST_DRONE,
  TEST_DRONE_GUN,
  TEST_INTERCEPTOR,
  TEST_MEDIC,
  TEST_MEDIC_CONTENT,
  TEST_TUNING,
} from '@/modules/game/lib/fixtures';
import type { Tuning } from '@/modules/game/lib/tuning';
import { tunedWeapon } from '@/modules/game/lib/weaponRegistry';
import { DRONE_STATS, type DroneStat, droneStats } from '@/modules/loadout/lib/droneStats';

/** The type `drone` as the rules take it, among `TEST_MEDIC_CONTENT`'s, tuned as `tuning`. */
function statsOf(drone: DroneDefinition, tuning: Tuning = TEST_TUNING) {
  const content: Content = {
    ...TEST_MEDIC_CONTENT,
    drones: [drone, ...TEST_MEDIC_CONTENT.drones.filter(({ id }) => id !== drone.id)],
  };

  return droneStats(droneKindsOf({ content, tuning })[drone.id]);
}

/** `TEST_TUNING` with the test drone's settings changed as `settings` says. */
function retuned(settings: Partial<DroneTuning>): Tuning {
  const own = TEST_TUNING.drones[TEST_DRONE.id];

  return { ...TEST_TUNING, drones: { [TEST_DRONE.id]: { ...own, ...settings } } };
}

describe('a type of drone’s numbers', () => {
  it('are its weapon’s damage, rate and shot speed, and its range: the Sentinel’s four', () => {
    const gun = tunedWeapon(TEST_DRONE_GUN, TEST_TUNING);

    expect(statsOf(TEST_DRONE)).toEqual({
      damage: gun.tuning.damage,
      fireRate: gun.fire.rate,
      shotSpeed: gun.tuning.speed,
      range: TEST_TUNING.drones[TEST_DRONE.id].range,
    });
  });

  it('are its repair alone for the Medic, which follows, aims at nothing and carries nothing', () => {
    expect(statsOf(TEST_MEDIC)).toEqual({
      repairRate: TEST_MEDIC.tuning.repairRate,
      repairRange: TEST_MEDIC.tuning.repairRange,
    });
  });

  it('are what it stops for the Interceptor: its reach, and the ammo and recharge of each slot', () => {
    const { interceptRange, bulletAmmo, bulletRecharge, projectileAmmo, projectileRecharge } =
      TEST_INTERCEPTOR.tuning;

    expect(statsOf(TEST_INTERCEPTOR)).toEqual({
      interceptRange,
      bulletAmmo,
      bulletRecharge,
      projectileAmmo,
      projectileRecharge,
    });
  });

  it('are the first slot’s alone for an Interceptor that stops bullets and nothing else', () => {
    const bullets = { ...TEST_INTERCEPTOR, interceptors: [{ kind: 'bullets' as const }] };

    expect(Object.keys(statsOf(bullets)).sort()).toEqual([
      'bulletAmmo',
      'bulletRecharge',
      'interceptRange',
    ]);
  });

  it('have no weapon’s rows for a type that carries none', () => {
    expect(statsOf({ ...TEST_DRONE, weapons: [] })).toEqual({
      range: TEST_TUNING.drones[TEST_DRONE.id].range,
    });
  });

  it('show what the tuning makes of them: its range, and its weapon', () => {
    const tuning: Tuning = {
      ...retuned({ range: 15 }),
      weapons: { ...TEST_TUNING.weapons, [TEST_DRONE_GUN.id]: { speed: 80, damage: 30 } },
      fires: { ...TEST_TUNING.fires, [TEST_DRONE_GUN.id]: { rate: 40 } },
    };

    expect(statsOf(TEST_DRONE, tuning)).toEqual({
      damage: 30,
      fireRate: 40,
      shotSpeed: 80,
      range: 15,
    });
  });

  it('leave out a setting none of its capabilities reads, whatever it is', () => {
    const repairing = retuned({ repairRate: 9 });
    // The Medic has no settings in the tuning: its file's are read.
    const ranged = { ...TEST_MEDIC, tuning: { ...TEST_MEDIC.tuning, range: 20 } };

    expect(statsOf(TEST_DRONE, repairing)).not.toHaveProperty('repairRate');
    expect(statsOf(ranged)).not.toHaveProperty('range');
  });

  it('show a type’s repair once it can repair, and its range while it aims', () => {
    const both = { ...TEST_DRONE, abilities: [...TEST_DRONE.abilities, ...TEST_MEDIC.abilities] };
    const { range, repairRange } = TEST_TUNING.drones[TEST_DRONE.id];

    expect(statsOf(both, retuned({ repairRate: 2.5 }))).toMatchObject({
      range,
      repairRate: 2.5,
      repairRange,
    });
  });
});

describe('the drones’ stat table', () => {
  const keys = DRONE_STATS.map(({ key }) => key);
  const everyStat = new Set(
    [TEST_DRONE, TEST_MEDIC, TEST_INTERCEPTOR].flatMap(
      (drone) => Object.keys(statsOf(drone)) as DroneStat[],
    ),
  );

  it('has a row for each number once, and each row is some type’s', () => {
    expect(new Set(keys).size).toBe(keys.length);
    expect([...everyStat].sort()).toEqual([...keys].sort());
  });

  it('names each row and its unit in every language a player reads', () => {
    for (const { label, unit } of DRONE_STATS) {
      for (const locale of ['en', 'es', 'ru'] as const) {
        expect(getI18n(locale).exists(label)).toBe(true);
        expect(unit === null || getI18n(locale).exists(unit)).toBe(true);
      }
    }
  });
});
