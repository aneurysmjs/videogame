import { describe, expect, it } from 'vitest';
import { getI18n } from '@/lib/i18n';
import type { WeaponDefinition } from '@/modules/game/lib/content';
import {
  TEST_ASSAULT_RIFLE,
  TEST_C4,
  TEST_C4_ROUNDS,
  TEST_PLANT,
  TEST_BURST_RIFLE,
  TEST_CHARGE,
  TEST_CHARGED_RIFLE,
  TEST_GRENADE_LAUNCHER,
  TEST_GRENADES,
  TEST_GUN,
  TEST_HEAT,
  TEST_HITSCAN,
  TEST_HOT_LASER,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_MAGAZINE,
  TEST_ONE_ROUND,
  TEST_ROCKETS,
  TEST_SALVO,
  TEST_SALVO_LAUNCHER,
  TEST_SWITCH,
  TEST_TUNING,
  TEST_FRAG,
  TEST_FRAG_GRENADE,
  TEST_FRAG_ROUNDS,
  TEST_SHRAPNEL,
} from '@/modules/game/lib/fixtures';
import { tunedWeapon } from '@/modules/game/lib/weaponRegistry';
import {
  sustainedDamage,
  WEAPON_STATS,
  type WeaponStat,
  weaponStats,
} from '@/modules/loadout/lib/weaponStats';

/** `definition` as the rules play it on the test tuning. */
const tuned = (definition: WeaponDefinition) => tunedWeapon(definition, TEST_TUNING);

describe('a weapon’s numbers', () => {
  it('are a gun’s shots: damage, rate, damage a second and how fast they fly', () => {
    const gun = tuned(TEST_GUN);

    expect(weaponStats(gun)).toEqual({
      damage: gun.tuning.damage,
      fireRate: gun.fire.rate,
      sustainedDamage: gun.tuning.damage / (60 / gun.fire.rate),
      shotSpeed: gun.tuning.speed,
    });
  });

  it('are a hitscan rifle’s: its range and magazine, and no speed (nothing flies)', () => {
    const rifle = tuned(TEST_ASSAULT_RIFLE);
    const interval = 60 / rifle.fire.rate;

    expect(weaponStats(rifle)).toEqual({
      damage: rifle.tuning.damage,
      fireRate: rifle.fire.rate,
      sustainedDamage:
        (rifle.tuning.damage * TEST_MAGAZINE.rounds) /
        ((TEST_MAGAZINE.rounds - 1) * interval + TEST_MAGAZINE.reload),
      range: TEST_HITSCAN.range,
      magazine: TEST_MAGAZINE.rounds,
      reload: TEST_MAGAZINE.reload,
    });
  });

  it('are a rocket launcher’s blast, its square hit, its rate and its reach', () => {
    const launcher = tuned(TEST_LAUNCHER);

    expect(weaponStats(launcher)).toEqual({
      blastDamage: TEST_ROCKETS.blastDamage,
      directHit: launcher.tuning.damage,
      blastRadius: TEST_ROCKETS.blastRadius,
      fireRate: launcher.fire.rate,
      range: TEST_ROCKETS.range,
    });
  });

  it('are a thrown grenade’s blast, shrapnel, fuse and spares, and no square hit: only its fuse sets it off', () => {
    expect(weaponStats(tuned(TEST_FRAG_GRENADE))).toEqual({
      blastDamage: TEST_FRAG.blastDamage,
      blastRadius: TEST_FRAG.blastRadius,
      shrapnel: TEST_SHRAPNEL.count,
      shrapnelDamage: TEST_SHRAPNEL.damage,
      fuse: TEST_FRAG.fuse,
      magazine: TEST_FRAG_ROUNDS.rounds,
      spare: TEST_FRAG_ROUNDS.reserve,
      reload: TEST_FRAG_ROUNDS.reload,
    });
  });

  it('are a salvo’s grenades and its furthest, and no rate: it is charged', () => {
    const launcher = tuned(TEST_SALVO_LAUNCHER);

    expect(weaponStats(launcher)).toEqual({
      blastDamage: TEST_GRENADES.blastDamage,
      directHit: launcher.tuning.damage,
      blastRadius: TEST_GRENADES.blastRadius,
      salvo: TEST_SALVO.count,
      range: TEST_SALVO.maxRange,
      magazine: TEST_MAGAZINE.rounds,
      reload: TEST_MAGAZINE.reload,
    });
  });

  it('give a grenade launcher fired at a rate its rate, and no reach (it has no salvo)', () => {
    const stats = weaponStats(tuned(TEST_GRENADE_LAUNCHER));

    expect(stats.fireRate).toBe(TEST_GRENADE_LAUNCHER.fire.rate);
    expect(stats.range).toBeUndefined();
    expect(stats.damage).toBeUndefined();
  });

  it('are a laser’s heat, and no damage: it cuts', () => {
    expect(weaponStats(tuned(TEST_LASER))).toEqual({});
    expect(weaponStats(tuned(TEST_HOT_LASER))).toEqual({
      overheatsAfter: TEST_HEAT.beam,
      coolsIn: TEST_HEAT.cool,
    });
  });

  it('are a charged shot’s damage, its charge’s seconds and its reach, and no rate: it fires itself once charged', () => {
    const rifle = tuned(TEST_CHARGED_RIFLE);

    expect(weaponStats(rifle)).toEqual({
      damage: rifle.tuning.damage,
      chargeTime: TEST_CHARGE.duration,
      range: TEST_HITSCAN.range,
      magazine: TEST_ONE_ROUND.rounds,
      reload: TEST_ONE_ROUND.reload,
    });
  });

  it('are a planted charge’s blast, its reach and when it is armed, and no rate, direct hit or speed', () => {
    const c4 = tuned(TEST_C4);

    expect(weaponStats(c4)).toEqual({
      blastDamage: TEST_PLANT.blastDamage,
      blastRadius: TEST_PLANT.blastRadius,
      armTime: TEST_PLANT.place + TEST_PLANT.arm,
      range: TEST_PLANT.reach,
      magazine: TEST_C4_ROUNDS.rounds,
      reload: TEST_C4_ROUNDS.reload,
    });
    expect(sustainedDamage(c4)).toBeNull();
  });

  it('give the seconds a weapon with a switch takes to come up', () => {
    const stats = weaponStats(tuned({ ...TEST_GUN, switch: TEST_SWITCH }));

    expect(stats.switchTime).toBe(1 / TEST_SWITCH.equip);
  });

  it('follow the tuning: a weapon retuned shows its new numbers', () => {
    const tuning = {
      ...TEST_TUNING,
      weapons: { ...TEST_TUNING.weapons, [TEST_GUN.id]: { speed: 90, damage: 7 } },
    };

    expect(weaponStats(tunedWeapon(TEST_GUN, tuning))).toMatchObject({ damage: 7, shotSpeed: 90 });
  });
});

describe('damage a second, reloads included', () => {
  it('is a shot an interval without a magazine, bursts too (a press as soon as it can)', () => {
    const burst = tuned(TEST_BURST_RIFLE);

    expect(sustainedDamage(burst)).toBeCloseTo(burst.tuning.damage * (burst.fire.rate / 60), 9);
  });

  it('spreads a magazine over its rounds and its reload, which waits for nothing', () => {
    const rifle = {
      ...tuned(TEST_ASSAULT_RIFLE),
      tuning: { speed: 0, damage: 10 },
      fire: { mode: 'automatic' as const, rate: 600 },
      magazine: { rounds: 3, reload: 1 },
    };

    // Three rounds 0.1 s apart, then a second's reload: 30 in 1.2 s.
    expect(sustainedDamage(rifle)).toBeCloseTo(25, 9);
  });

  it('waits for the interval when a reload is quicker than it', () => {
    const rifle = {
      ...tuned(TEST_ASSAULT_RIFLE),
      tuning: { speed: 0, damage: 10 },
      fire: { mode: 'automatic' as const, rate: 60 },
      magazine: { rounds: 2, reload: 0.5 },
    };

    // A shot a second either way.
    expect(sustainedDamage(rifle)).toBeCloseTo(10, 9);
  });

  it('is none for what fires no shots, or not at a rate', () => {
    expect(sustainedDamage(tuned(TEST_LAUNCHER))).toBeNull();
    expect(sustainedDamage(tuned(TEST_SALVO_LAUNCHER))).toBeNull();
    expect(sustainedDamage(tuned(TEST_LASER))).toBeNull();
    expect(sustainedDamage(tuned(TEST_CHARGED_RIFLE))).toBeNull();
  });
});

describe('the weapons’ stat table', () => {
  const keys = WEAPON_STATS.map(({ key }) => key);
  const everyStat = new Set(
    [
      TEST_GUN,
      TEST_ASSAULT_RIFLE,
      TEST_LAUNCHER,
      TEST_SALVO_LAUNCHER,
      TEST_HOT_LASER,
      TEST_CHARGED_RIFLE,
      { ...TEST_GUN, switch: TEST_SWITCH },
      TEST_FRAG_GRENADE,
      TEST_C4,
    ].flatMap((weapon) => Object.keys(weaponStats(tuned(weapon))) as WeaponStat[]),
  );

  it('has a row for each number once, and each row is some weapon’s', () => {
    expect(new Set(keys).size).toBe(keys.length);
    expect([...everyStat].sort()).toEqual([...keys].sort());
  });

  it('names each row in every language a player reads', () => {
    for (const { label } of WEAPON_STATS) {
      for (const locale of ['en', 'es', 'ru'] as const) {
        expect(getI18n(locale).exists(label)).toBe(true);
      }
    }
  });
});
