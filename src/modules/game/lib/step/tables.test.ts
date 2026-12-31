import { describe, expect, it } from 'vitest';
import { defaultTuning } from '@/modules/game/lib/content';
import { droneKindsOf } from '@/modules/game/lib/droneKinds';
import { boltLifetime } from '@/modules/game/lib/enemies';
import {
  TEST_BRUTE,
  TEST_CANNON,
  TEST_CONTENT,
  TEST_GRENADE_LAUNCHER,
  TEST_GRENADES,
  TEST_GUN,
  TEST_HEAVY_SWITCH,
  TEST_LAUNCHER,
  TEST_ROCKETS,
  TEST_SWITCH,
  TEST_SWITCHING_CONTENT,
} from '@/modules/game/lib/fixtures';
import { type GameSetup, gameSetup, retuneSetup } from '@/modules/game/lib/step/setup';
import {
  blastOf,
  enemyFireOf,
  fighterTablesOf,
  projectilesOf,
  switchesOf,
  tunedWeaponOf,
  tunedWeaponsOf,
  weaponTablesOf,
} from '@/modules/game/lib/step/tables';
import type { Tuning } from '@/modules/game/lib/tuning';
import { tunedParts, tunedWeapon, tunedWeapons } from '@/modules/game/lib/weaponRegistry';

const TUNING = defaultTuning(TEST_CONTENT);

function setupWith(tuning: Tuning = TUNING): GameSetup {
  return gameSetup({ content: TEST_CONTENT, level: 'test-level', tuning, seed: 1 });
}

/** `TUNING` with the cannon's shots taking `damage`. */
function cannonHurting(damage: number): Tuning {
  return {
    ...TUNING,
    weapons: { ...TUNING.weapons, [TEST_CANNON.id]: { ...TUNING.weapons[TEST_CANNON.id], damage } },
  };
}

describe('a setup’s weapon tables', () => {
  it('are the very same for the same setup, however often they are asked for', () => {
    const setup = setupWith();
    const tables = weaponTablesOf(setup);

    expect(weaponTablesOf(setup)).toBe(tables);
    expect(tunedWeaponsOf(setup)).toBe(tables.weapons);
    expect(projectilesOf(setup)).toBe(tables.projectiles);
    expect(switchesOf(setup)).toBe(tables.switches);
    // A weapon asked for twice is one object: what reads it every frame makes nothing.
    expect(tunedWeaponOf(setup, TEST_GUN.id)).toBe(tunedWeaponOf(setup, TEST_GUN.id));
  });

  it('hold every weapon as the registry tunes it, and each part of those that have one', () => {
    const setup = setupWith();
    const weapons = tunedWeapons(TEST_CONTENT.weapons, TUNING);
    const tables = weaponTablesOf(setup);

    expect([...tables.weapons.keys()]).toEqual(TEST_CONTENT.weapons.map(({ id }) => id));
    for (const definition of TEST_CONTENT.weapons) {
      expect(tunedWeaponOf(setup, definition.id)).toEqual(tunedWeapon(definition, TUNING));
    }
    expect(tables.switches).toEqual(tunedParts(weapons, 'switch'));
    expect(tables.magazines).toEqual(tunedParts(weapons, 'magazine'));
    expect(tables.heats).toEqual(tunedParts(weapons, 'heat'));
    expect(tables.handlings).toEqual(tunedParts(weapons, 'handling'));
  });

  it('read each weapon’s switch from the content played', () => {
    const tuning = defaultTuning(TEST_SWITCHING_CONTENT);
    const setup = gameSetup({
      content: TEST_SWITCHING_CONTENT,
      level: 'test-level',
      tuning,
      seed: 1,
    });

    expect(switchesOf(setup)[TEST_GUN.id]).toEqual(TEST_SWITCH);
    expect(switchesOf(setup)[TEST_LAUNCHER.id]).toEqual(TEST_HEAVY_SWITCH);
  });

  it('hold the blast of every weapon that has one, by its id, and of no other', () => {
    const inner = { ...TEST_GRENADES, innerRadius: 2, falloff: 'quadratic' } as const;
    const content = {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((weapon) =>
        weapon.id === TEST_GRENADE_LAUNCHER.id ? { ...weapon, grenade: inner } : weapon,
      ),
    };
    const setup = gameSetup({ content, level: 'test-level', tuning: TUNING, seed: 1 });

    // An inner radius and a curve are its file's: the tuning, which has neither, keeps them.
    expect(weaponTablesOf(setup).blasts).toEqual({
      [TEST_LAUNCHER.id]: TEST_ROCKETS,
      [TEST_GRENADE_LAUNCHER.id]: inner,
    });
    expect(blastOf(setup, TEST_GRENADE_LAUNCHER.id)).toBe(
      weaponTablesOf(setup).blasts[TEST_GRENADE_LAUNCHER.id],
    );
  });

  it('give a launcher its rockets’ blast as tuned, and a gun none', () => {
    const setup = setupWith();
    const rockets = tunedWeaponOf(setup, TEST_LAUNCHER.id).launcher;

    expect(rockets).not.toBeNull();
    expect(blastOf(setup, TEST_LAUNCHER.id)).toMatchObject({
      blastRadius: rockets?.blastRadius,
      blastDamage: rockets?.blastDamage,
    });
    expect(blastOf(setup, TEST_GUN.id)).toBeNull();
  });

  it('are made anew for a retuned setup, and the old setup keeps its own', () => {
    const setup = setupWith();
    const before = tunedWeaponOf(setup, TEST_CANNON.id);
    const retuned = retuneSetup(setup, cannonHurting(before.tuning.damage + 7));

    expect(tunedWeaponOf(retuned, TEST_CANNON.id).tuning.damage).toBe(before.tuning.damage + 7);
    expect(weaponTablesOf(retuned)).not.toBe(weaponTablesOf(setup));
    expect(tunedWeaponOf(setup, TEST_CANNON.id)).toBe(before);
  });

  it('are a setup’s own though it is another spread with new tuning', () => {
    const setup = setupWith();
    const before = tunedWeaponOf(setup, TEST_CANNON.id).tuning.damage;
    const spread: GameSetup = { ...setup, tuning: cannonHurting(before + 3) };

    expect(tunedWeaponOf(spread, TEST_CANNON.id).tuning.damage).toBe(before + 3);
    expect(tunedWeaponOf(setup, TEST_CANNON.id).tuning.damage).toBe(before);
  });

  it('say so for a weapon the content does not have', () => {
    expect(() => tunedWeaponOf(setupWith(), 'nothing')).toThrow('No weapon "nothing"');
  });
});

describe('a setup’s fighter tables', () => {
  it('are the very same for the same setup, and hold its drones’ kinds', () => {
    const setup = setupWith();
    const tables = fighterTablesOf(setup);

    expect(fighterTablesOf(setup)).toBe(tables);
    expect(tables.droneKinds).toEqual(droneKindsOf(setup));
  });

  it('hold what each type of enemy fires, in the content’s order', () => {
    const setup = setupWith();
    const { enemyFires } = fighterTablesOf(setup);

    expect(enemyFires.map(({ type }) => type)).toEqual(TEST_CONTENT.enemies.map(({ id }) => id));
    for (const { id, weapon } of TEST_CONTENT.enemies) {
      const bolt = tunedWeaponOf(setup, weapon).tuning;

      expect(enemyFireOf(setup, id)).toEqual({
        type: id,
        weapon,
        bolt,
        lifetime: boltLifetime(bolt),
        damage: bolt.damage * TUNING.enemies[id].damageShare,
      });
    }
  });

  it('take a type’s share of its weapon’s damage from the tuning, as tuned now', () => {
    const setup = setupWith();
    const whole = enemyFireOf(setup, TEST_BRUTE.id);
    const halved = retuneSetup(setup, {
      ...TUNING,
      enemies: {
        ...TUNING.enemies,
        [TEST_BRUTE.id]: { ...TUNING.enemies[TEST_BRUTE.id], damageShare: 0.5 },
      },
    });

    expect(whole.weapon).toBe(TEST_CANNON.id);
    expect(enemyFireOf(halved, TEST_BRUTE.id).damage).toBe(whole.bolt.damage * 0.5);
    expect(enemyFireOf(setup, TEST_BRUTE.id)).toBe(whole);
  });

  it('follow a weapon retuned: its bolts’ damage and how long they fly', () => {
    const setup = setupWith();
    const { bolt } = enemyFireOf(setup, TEST_BRUTE.id);
    const tuning = cannonHurting(bolt.damage + 11);
    const faster: Tuning = {
      ...tuning,
      weapons: {
        ...tuning.weapons,
        [TEST_CANNON.id]: { ...tuning.weapons[TEST_CANNON.id], speed: bolt.speed * 2 },
      },
    };
    const fire = enemyFireOf(retuneSetup(setup, faster), TEST_BRUTE.id);

    expect(fire.bolt.damage).toBe(bolt.damage + 11);
    expect(fire.lifetime).toBe(boltLifetime({ ...bolt, speed: bolt.speed * 2 }));
  });

  it('say so for a type of enemy the content does not have', () => {
    expect(() => enemyFireOf(setupWith(), 'nobody')).toThrow('No weapon ""');
  });
});
