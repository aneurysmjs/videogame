import { describe, expect, it } from 'vitest';
import { type ContentFiles, readContent } from '@/modules/game/infra/content.schema';
import { STEP } from '@/modules/game/lib/clock';
import {
  type CharacterDefinition,
  type Content,
  contentProblems,
  defaultTuning,
  type LevelDefinition,
  type WeaponDefinition,
} from '@/modules/game/lib/content';
import {
  TEST_BRUTE,
  TEST_CANNON,
  TEST_CHARGE,
  TEST_CHARGE_FIRE,
  TEST_CONTENT,
  TEST_DRONE,
  TEST_DRONE_GUN,
  TEST_GRENADE_LAUNCHER,
  TEST_GRENADES,
  TEST_GUN,
  TEST_HER_FOUR,
  TEST_HANDLING,
  TEST_HANDLING_GUN,
  TEST_HEAT,
  TEST_HITSCAN,
  TEST_HITSCAN_GUN,
  TEST_HOT_LASER,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_LEVEL_DEFINITION,
  TEST_MAGAZINE,
  TEST_MEDIC,
  TEST_MEDIC_CONTENT,
  TEST_RECOIL,
  TEST_RESERVE,
  TEST_RIFLE,
  TEST_ROCKETS,
  TEST_SALVO,
  TEST_SALVO_FIRE,
  TEST_SALVO_LAUNCHER,
  TEST_SCOPE,
  TEST_SCOPED_GUN,
  TEST_SWITCH,
  TEST_SWITCHING_CONTENT,
  TEST_TUNING,
  TEST_FRAG,
  TEST_C4,
  TEST_FRAG_GRENADE,
  TEST_PLANT,
  TEST_SHRAPNEL,
  TEST_THROW,
} from '@/modules/game/lib/fixtures';
import { stepGame } from '@/modules/game/lib/game';
import { grenadeSettingsOf } from '@/modules/game/lib/grenades';
import { onKey } from '@/modules/game/lib/inventory';
import { at } from '@/modules/game/lib/level';
import { defaultLoadout } from '@/modules/game/lib/loadout';
import { plantSettingsOf } from '@/modules/game/lib/planted';
import type { GameInput } from '@/modules/game/lib/step/input';
import { gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState } from '@/modules/game/lib/step/state';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import { unit, sub } from '@/modules/game/lib/vec3';
import {
  carriedBy,
  carriedOf,
  carriersOf,
  droneWeaponOf,
  findWeapon,
  firesShots,
  heldAt,
  laserOf,
  launcherOf,
  tunedDefinition,
  tunedParts,
  tunedWeapon,
  tunedWeapons,
  readsShots,
  weaponBlast,
  weaponCategory,
  weaponModelProblems,
  weaponOf,
  WEAPON_CATEGORIES,
  weaponProblems,
  type WeaponTuningGroups,
} from '@/modules/game/lib/weaponRegistry';
import { weaponStateOf } from '@/modules/game/lib/weaponState';

/** Tuning that changes nothing: every weapon as its file has it. */
const UNTUNED: WeaponTuningGroups = {
  charges: {},
  scopes: {},
  weapons: {},
  fires: {},
  hitscans: {},
  handlings: {},
  switches: {},
  aims: {},
  launchers: {},
  magazines: {},
  heats: {},
  recoils: {},
  grenades: {},
  salvos: {},
  throws: {},
  plants: {},
  blasts: {},
  shrapnels: {},
};

const [HER] = TEST_CONTENT.characters;

/** The test content with her definition changed. */
function withHer(changes: Partial<CharacterDefinition>): Content {
  return { ...TEST_CONTENT, characters: [{ ...HER, ...changes }] };
}

describe('findWeapon and weaponOf', () => {
  it('find a weapon by its id, the very definition', () => {
    expect(findWeapon(TEST_CONTENT.weapons, TEST_CANNON.id)).toBe(TEST_CANNON);
    expect(weaponOf(TEST_CONTENT.weapons, TEST_CANNON.id)).toBe(TEST_CANNON);
  });

  it('find none of an id there is not: `null`, or a mistake that says which there are', () => {
    expect(findWeapon(TEST_CONTENT.weapons, 'bow')).toBeNull();
    expect(() => weaponOf(TEST_CONTENT.weapons, 'bow')).toThrow(/No weapon "bow".*cannon/);
    expect(() => weaponOf([], 'bow')).toThrow('(there are none)');
  });
});

describe('weaponCategory', () => {
  it('is what a weapon fires, from what its file has', () => {
    expect(weaponCategory(TEST_LASER)).toBe('beam');
    expect(weaponCategory(TEST_LAUNCHER)).toBe('rockets');
    expect(weaponCategory(TEST_GRENADE_LAUNCHER)).toBe('grenades');
    expect(weaponCategory(TEST_SALVO_LAUNCHER)).toBe('grenades');
    expect(weaponCategory(TEST_C4)).toBe('planted');
    expect(weaponCategory(TEST_HITSCAN_GUN)).toBe('hitscan');
    expect(weaponCategory(TEST_GUN)).toBe('shots');
    expect(weaponCategory(TEST_CANNON)).toBe('shots');
  });

  it('is the same of a weapon as tuned: its parts are `null`, not missing', () => {
    for (const weapon of [...TEST_CONTENT.weapons, TEST_HITSCAN_GUN, TEST_SALVO_LAUNCHER]) {
      expect(weaponCategory(tunedWeapon(weapon, UNTUNED))).toBe(weaponCategory(weapon));
    }
  });

  it('fires shots for a hitscan and a gun whose shots fly, and nothing else', () => {
    expect(WEAPON_CATEGORIES.filter(firesShots)).toEqual(['hitscan', 'shots']);
  });
});
describe('tunedWeapon', () => {
  it('is the weapon as its file has it, where the tuning has nothing for it', () => {
    const tuned = tunedWeapon(TEST_SALVO_LAUNCHER, UNTUNED);

    expect(tuned).toEqual({
      id: TEST_SALVO_LAUNCHER.id,
      tuning: TEST_SALVO_LAUNCHER.tuning,
      fire: TEST_SALVO_FIRE,
      hitscan: null,
      magazine: TEST_MAGAZINE,
      heat: null,
      recoil: TEST_RECOIL,
      handling: null,
      aim: null,
      switch: null,
      launcher: null,
      grenade: TEST_GRENADES,
      shrapnel: null,
      salvo: TEST_SALVO,
      throw: null,
      plant: null,
      charge: null,
      scope: null,
    });
    // Its own numbers, not copies of them.
    expect(tuned.tuning).toBe(TEST_SALVO_LAUNCHER.tuning);
    expect(tuned.recoil).toBe(TEST_RECOIL);
  });

  it('gives a gun its handling and a weapon its aim as tuned, or as its file has them, and none to one without', () => {
    const id = TEST_HANDLING_GUN.id;
    const aiming = { ...TEST_HANDLING_GUN, aim: { speed: 0.5 } };

    expect(tunedWeapon(TEST_HANDLING_GUN, UNTUNED).handling).toBe(TEST_HANDLING);
    expect(
      tunedWeapon(TEST_HANDLING_GUN, {
        ...UNTUNED,
        handlings: { [id]: { ...TEST_HANDLING, spread: 3 } },
      }).handling,
    ).toEqual({ ...TEST_HANDLING, spread: 3 });
    expect(
      tunedWeapon(TEST_GUN, { ...UNTUNED, handlings: { [TEST_GUN.id]: TEST_HANDLING } }).handling,
    ).toBeNull();
    expect(tunedWeapon(aiming, UNTUNED).aim).toEqual({ speed: 0.5 });
    expect(tunedWeapon(aiming, { ...UNTUNED, aims: { [id]: { speed: 1.5 } } }).aim).toEqual({
      speed: 1.5,
    });
    expect(
      tunedWeapon(TEST_GUN, { ...UNTUNED, aims: { [TEST_GUN.id]: { speed: 2 } } }).aim,
    ).toBeNull();
  });

  it('gives a weapon its scope as tuned, or as its file has it, and none to one without', () => {
    const id = TEST_SCOPED_GUN.id;

    expect(tunedWeapon(TEST_SCOPED_GUN, UNTUNED).scope).toBe(TEST_SCOPE);
    expect(
      tunedWeapon(TEST_SCOPED_GUN, { ...UNTUNED, scopes: { [id]: { zoom: 6, time: 0.1 } } }).scope,
    ).toEqual({ zoom: 6, time: 0.1 });
    expect(
      tunedWeapon(TEST_GUN, { ...UNTUNED, scopes: { [TEST_GUN.id]: TEST_SCOPE } }).scope,
    ).toBeNull();
  });

  it('gives a weapon its switch as tuned, or as its file has it, and none to one without', () => {
    const switching = { ...TEST_GUN, switch: TEST_SWITCH };

    expect(tunedWeapon(switching, UNTUNED).switch).toBe(TEST_SWITCH);
    expect(
      tunedWeapon(switching, {
        ...UNTUNED,
        switches: { [TEST_GUN.id]: { ...TEST_SWITCH, equip: 10 } },
      }).switch,
    ).toEqual({ ...TEST_SWITCH, equip: 10 });
    expect(
      tunedWeapon(TEST_LASER, { ...UNTUNED, switches: { [TEST_LASER.id]: TEST_SWITCH } }).switch,
    ).toBeNull();
  });

  it('lets a weapon an enemy carries have a switch: she may carry it too, and an enemy never switches', () => {
    expect(weaponProblems(TEST_SWITCHING_CONTENT)).toEqual([]);
    expect(
      weaponProblems({
        ...TEST_SWITCHING_CONTENT,
        weapons: TEST_SWITCHING_CONTENT.weapons.map((each) =>
          each.id === TEST_RIFLE.id ? { ...each, switch: TEST_SWITCH } : each,
        ),
      }),
    ).toEqual([]);
  });

  it('gives a hitscan gun its range as tuned, or as its file has it, and none to a gun whose shots fly', () => {
    const id = TEST_HITSCAN_GUN.id;

    expect(tunedWeapon(TEST_HITSCAN_GUN, UNTUNED).hitscan).toBe(TEST_HITSCAN);
    expect(
      tunedWeapon(TEST_HITSCAN_GUN, { ...UNTUNED, hitscans: { [id]: { range: 50 } } }).hitscan,
    ).toEqual({ range: 50 });
    expect(
      tunedWeapon(TEST_GUN, { ...UNTUNED, hitscans: { [TEST_GUN.id]: { range: 50 } } }).hitscan,
    ).toBeNull();
  });

  it("takes each group the editor tuned for its id, and keeps its file's fire mode", () => {
    const id = TEST_SALVO_LAUNCHER.id;
    const tuning: WeaponTuningGroups = {
      ...UNTUNED,
      weapons: { [id]: { speed: 9, damage: 1 } },
      fires: { [id]: { rate: 30 } },
      magazines: { [id]: { rounds: 8, reload: 1 } },
      recoils: { [id]: { ...TEST_RECOIL, kick: 0.2 } },
      grenades: { [id]: grenadeSettingsOf({ ...TEST_GRENADES, fuse: 4 }) },
      salvos: { [id]: { ...TEST_SALVO, count: 2 } },
    };
    const tuned = tunedWeapon(TEST_SALVO_LAUNCHER, tuning);

    expect(tuned.tuning).toBe(tuning.weapons[id]);
    expect(tuned.fire).toEqual({ mode: TEST_SALVO_FIRE.mode, rate: 30 });
    expect(tuned.magazine).toEqual(tuning.magazines[id]);
    expect(tuned.recoil).toBe(tuning.recoils[id]);
    expect(tuned.salvo).toBe(tuning.salvos[id]);
    // What the editor changes of a grenade, over the rest of it as its file has it.
    expect(tuned.grenade).toEqual({ ...TEST_GRENADES, fuse: 4 });
  });

  it("keeps a magazine's spare rounds, its file's alone, under the rounds and reload the editor tuned", () => {
    const launcher = { ...TEST_SALVO_LAUNCHER, magazine: TEST_RESERVE };
    const tuned = tunedWeapon(launcher, {
      ...UNTUNED,
      magazines: { [launcher.id]: { rounds: 8, reload: 1 } },
    });

    expect(tuned.magazine).toEqual({ rounds: 8, reload: 1, reserve: TEST_RESERVE.reserve });
    expect(tunedWeapon(launcher, UNTUNED).magazine).toEqual(TEST_RESERVE);
  });

  it('takes a throw’s loft, its shrapnel and its blast’s shape as tuned, its cooking its file’s', () => {
    const { id } = TEST_FRAG_GRENADE;
    const own = tunedWeapon(TEST_FRAG_GRENADE, UNTUNED);
    const tuned: WeaponTuningGroups = {
      ...UNTUNED,
      throws: { [id]: { loft: 5 } },
      shrapnels: { [id]: { count: 9, damage: 1, range: 2 } },
      blasts: { [id]: { innerRadius: 3, falloff: 'linear' } },
    };

    expect(own).toMatchObject({ throw: TEST_THROW, shrapnel: TEST_SHRAPNEL, grenade: TEST_FRAG });
    expect(tunedWeapon(TEST_FRAG_GRENADE, tuned)).toMatchObject({
      throw: { loft: 5, cook: TEST_THROW.cook },
      shrapnel: { count: 9, damage: 1, range: 2 },
      grenade: { ...TEST_FRAG, innerRadius: 3, falloff: 'linear' },
    });
    // What Export and Save write back: the same.
    expect(tunedDefinition(TEST_FRAG_GRENADE, tuned)).toEqual({
      ...TEST_FRAG_GRENADE,
      throw: { loft: 5, cook: TEST_THROW.cook },
      shrapnel: { count: 9, damage: 1, range: 2 },
      grenade: { ...TEST_FRAG, innerRadius: 3, falloff: 'linear' },
    });
    // A weapon with none of them gains none.
    expect(
      tunedDefinition(TEST_GRENADE_LAUNCHER, {
        ...UNTUNED,
        throws: { [TEST_GRENADE_LAUNCHER.id]: { loft: 5 } },
        shrapnels: { [TEST_GRENADE_LAUNCHER.id]: TEST_SHRAPNEL },
      }),
    ).toEqual(TEST_GRENADE_LAUNCHER);
  });

  it('takes a plant as tuned, its blast’s shape too, its expiry its file’s', () => {
    const { id } = TEST_C4;
    const tuned: WeaponTuningGroups = {
      ...UNTUNED,
      plants: { [id]: { ...plantSettingsOf(TEST_PLANT), arm: 2, blastDamage: 7 } },
      blasts: { [id]: { innerRadius: 3, falloff: 'linear' } },
    };
    const plant = { ...TEST_PLANT, arm: 2, blastDamage: 7, innerRadius: 3, falloff: 'linear' };

    expect(tunedWeapon(TEST_C4, UNTUNED).plant).toEqual(TEST_PLANT);
    expect(tunedWeapon(TEST_C4, tuned).plant).toEqual(plant);
    expect(tunedDefinition(TEST_C4, tuned)).toEqual({ ...TEST_C4, plant });
    // Its blast is the plant's: what every reader of a blast asks.
    expect(weaponBlast(tunedWeapon(TEST_C4, tuned))).toEqual(plant);
    expect(
      tunedDefinition(TEST_GUN, { ...UNTUNED, plants: { [TEST_GUN.id]: TEST_PLANT } }),
    ).toEqual(TEST_GUN);
  });

  it('has no shots to tune: nothing reads the speed and damage of a charge or a beam', () => {
    expect([TEST_C4, TEST_LASER, TEST_GUN, TEST_LAUNCHER].map(readsShots)).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  it('takes a heat the editor tuned, or its own', () => {
    const { id } = TEST_HOT_LASER;

    expect(tunedWeapon(TEST_HOT_LASER, UNTUNED).heat).toBe(TEST_HEAT);
    expect(
      tunedWeapon(TEST_HOT_LASER, { ...UNTUNED, heats: { [id]: { beam: 3, cool: 1 } } }).heat,
    ).toEqual({ beam: 3, cool: 1 });
    expect(tunedWeapon(TEST_LASER, { ...UNTUNED, heats: { [id]: TEST_HEAT } }).heat).toBeNull();
  });

  it('has none of a group its weapon has none of, whatever the tuning says', () => {
    const id = TEST_RIFLE.id;
    const tuned = tunedWeapon(TEST_RIFLE, {
      ...UNTUNED,
      magazines: { [id]: TEST_MAGAZINE },
      launchers: { [id]: TEST_ROCKETS },
    });

    expect(tuned.magazine).toBeNull();
    expect(tuned.launcher).toBeNull();
    expect(tuned.grenade).toBeNull();
  });

  it('never changes the definition nor the tuning it reads', () => {
    const definition = structuredClone(TEST_SALVO_LAUNCHER);
    const tuning = structuredClone({
      ...UNTUNED,
      fires: { [definition.id]: { rate: 30 } },
      grenades: { [definition.id]: grenadeSettingsOf({ ...TEST_GRENADES, fuse: 4 }) },
    });
    const before = structuredClone({ definition, tuning });

    tunedWeapon(definition, tuning).grenade!.fuse = 9;

    expect({ definition, tuning }).toEqual(before);
  });
});

describe("a character's weapon", () => {
  it('is the weapon its definition names, held where it holds one, to its own muzzle', () => {
    const carried = carriedBy(TEST_BRUTE, TEST_CONTENT.weapons);

    expect(carried.weapon).toBe(TEST_CANNON);
    expect(carried.hold).toEqual({ ...TEST_BRUTE.hold, length: TEST_CANNON.points.muzzle });
    expect(carried.design).toEqual({
      ...TEST_CANNON.look,
      grip: TEST_CANNON.points.grip,
      support: TEST_CANNON.points.support,
    });
  });

  it('is another with one line changed: the same hold, the other weapon', () => {
    const rifled = carriedBy({ ...TEST_BRUTE, weapon: TEST_RIFLE.id }, TEST_CONTENT.weapons);

    expect(rifled.weapon).toBe(TEST_RIFLE);
    expect(rifled.hold).toEqual({ ...TEST_BRUTE.hold, length: TEST_RIFLE.points.muzzle });
    expect(rifled.design.body).toBe(TEST_RIFLE.look.body);
  });

  it('gives a weapon of hers its hold of its own, her launcher on her shoulder, or her hold without one', () => {
    const player = HER;
    const { holds, ...unplaced } = player;

    expect(holds?.[TEST_LAUNCHER.id]).toBeDefined();
    expect(heldAt(player, TEST_LAUNCHER.id)).toBe(holds?.[TEST_LAUNCHER.id]);
    expect(heldAt(player, TEST_GRENADE_LAUNCHER.id)).toBe(player.hold);
    expect(heldAt(unplaced, TEST_LAUNCHER.id)).toBe(player.hold);
  });

  it('must be there: one that is not says which there are', () => {
    expect(() => weaponOf(TEST_CONTENT.weapons, 'bow')).toThrow(/No weapon "bow".*cannon/);
  });

  it('is carried by whoever names it: the characters first (it is in her arsenal), then the types in order', () => {
    const shared = withHer({ arsenal: [...HER.arsenal, TEST_CANNON.id] });

    expect(carriersOf(shared, TEST_CANNON.id)).toEqual([HER.id, 'brute']);
    expect(carriersOf(shared, 'bow')).toEqual([]);
  });

  it('is carried by her whatever it fires, in her loadout or only in her arsenal', () => {
    const gunOnly = withHer({ loadout: { ...HER.loadout, weapons: [TEST_GUN.id] } });

    expect(carriersOf(TEST_CONTENT, TEST_LAUNCHER.id)).toEqual([HER.id]);
    expect(carriersOf(TEST_CONTENT, TEST_GRENADE_LAUNCHER.id)).toEqual([HER.id]);
    expect(carriersOf(gunOnly, TEST_LASER.id)).toEqual([HER.id]);
  });
});

describe('tunedWeapons and tunedParts', () => {
  it('give every weapon as tuned, by its id, in their order', () => {
    const tuned = tunedWeapons(TEST_CONTENT.weapons, TEST_TUNING);

    expect([...tuned.keys()]).toEqual(TEST_CONTENT.weapons.map(({ id }) => id));
    for (const weapon of TEST_CONTENT.weapons) {
      expect(tuned.get(weapon.id)).toEqual(tunedWeapon(weapon, TEST_TUNING));
    }
  });

  it('give a part of every weapon that has one, as tuned, and none of those without', () => {
    const weapons = [TEST_GUN, TEST_HOT_LASER, TEST_SALVO_LAUNCHER];
    const tuning = { ...UNTUNED, heats: { [TEST_HOT_LASER.id]: { beam: 3, cool: 1 } } };
    const tuned = tunedWeapons(weapons, tuning);

    expect(tunedParts(tuned, 'heat')).toEqual({ [TEST_HOT_LASER.id]: { beam: 3, cool: 1 } });
    expect(tunedParts(tuned, 'magazine')).toEqual({
      [TEST_SALVO_LAUNCHER.id]: TEST_SALVO_LAUNCHER.magazine,
    });
    expect(tunedParts(tuned, 'launcher')).toEqual({});
  });

  it('keep nothing: what they give follows the tuning they are given', () => {
    const tuning = { ...UNTUNED, fires: { [TEST_GUN.id]: { rate: 1200 } } };

    expect(tunedWeapons([TEST_GUN], UNTUNED).get(TEST_GUN.id)?.fire.rate).toBe(TEST_GUN.fire.rate);
    expect(tunedWeapons([TEST_GUN], tuning).get(TEST_GUN.id)?.fire.rate).toBe(1200);
  });
});

describe('tunedDefinition', () => {
  it('is the file itself where the tuning has nothing for it, its parts in its order', () => {
    for (const weapon of [...TEST_CONTENT.weapons, TEST_HANDLING_GUN, TEST_SALVO_LAUNCHER]) {
      const written = tunedDefinition(weapon, UNTUNED);

      expect(written).toEqual(weapon);
      expect(Object.keys(written)).toEqual(Object.keys(weapon));
    }
  });

  it('writes every part the editor tuned, keeps what the file alone has, adds none it lacks', () => {
    const id = TEST_SALVO_LAUNCHER.id;
    const reserved = { ...TEST_SALVO_LAUNCHER, magazine: TEST_RESERVE };
    const tuning: WeaponTuningGroups = {
      ...UNTUNED,
      weapons: { [id]: { speed: 9, damage: 1 } },
      fires: { [id]: { rate: 30 } },
      magazines: { [id]: { rounds: 8, reload: 1 } },
      recoils: { [id]: { ...TEST_RECOIL, kick: 0.2 } },
      grenades: { [id]: grenadeSettingsOf({ ...TEST_GRENADES, fuse: 4 }) },
      salvos: { [id]: { ...TEST_SALVO, count: 2 } },
      // Not its parts: it has no hitscan, heat nor launcher, and gains none.
      hitscans: { [id]: TEST_HITSCAN },
      heats: { [id]: TEST_HEAT },
      launchers: { [id]: TEST_ROCKETS },
    };

    expect(tunedDefinition(reserved, tuning)).toEqual({
      ...reserved,
      tuning: { speed: 9, damage: 1 },
      fire: { ...TEST_SALVO_FIRE, rate: 30 },
      magazine: { rounds: 8, reload: 1, reserve: TEST_RESERVE.reserve },
      recoil: { ...TEST_RECOIL, kick: 0.2 },
      grenade: { ...TEST_GRENADES, fuse: 4 },
      salvo: { ...TEST_SALVO, count: 2 },
    });
  });
});

describe('what she carries', () => {
  const { weapons } = TEST_CONTENT;
  const player = HER;

  it('is her loadout on her keys in its order, each held where she holds it', () => {
    const carried = carriedOf(player, weapons);

    expect(carried.map(({ weapon }) => weapon.id)).toEqual(player.loadout.weapons);
    expect(carried[0]).toEqual(carriedBy({ hold: player.hold, weapon: TEST_GUN.id }, weapons));
    expect(carried[1]).toEqual(
      carriedBy({ hold: heldAt(player, TEST_LAUNCHER.id), weapon: TEST_LAUNCHER.id }, weapons),
    );
    expect(carriedOf(player, weapons, TEST_HER_FOUR)[3]).toEqual(
      carriedBy({ hold: player.hold, weapon: TEST_LASER.id }, weapons),
    );
  });

  it('is another loadout when given one: any weapon of hers on any key, held where she holds it', () => {
    const carried = carriedOf(player, weapons, { weapons: [TEST_LAUNCHER.id, TEST_LASER.id] });

    expect(onKey(carried, 1)?.weapon).toBe(TEST_LAUNCHER);
    expect(onKey(carried, 1)?.hold).toEqual({
      ...heldAt(player, TEST_LAUNCHER.id),
      length: TEST_LAUNCHER.points.muzzle,
    });
    expect(onKey(carried, 2)?.weapon).toBe(TEST_LASER);
    expect(onKey(carried, 3)).toBeNull();
  });

  it('is a loadout of one to four weapons: none, or more than her keys, is a mistake', () => {
    expect(() => carriedOf(player, weapons, { weapons: [] })).toThrow(/carries 1 to 4.*carries 0/);
    expect(() =>
      carriedOf(player, weapons, { weapons: [...TEST_HER_FOUR.weapons, TEST_RIFLE.id] }),
    ).toThrow(/carries 5/);
  });

  it('has her laser and her launcher among them, on whichever keys, or none', () => {
    const carried = carriedOf(player, weapons, TEST_HER_FOUR);
    const gunOnly = carriedOf(player, weapons, { weapons: [TEST_GUN.id] });

    expect(laserOf(carried)?.weapon).toBe(TEST_LASER);
    expect(launcherOf(carried)?.weapon).toBe(TEST_LAUNCHER);
    expect(laserOf(gunOnly)).toBeNull();
    expect(launcherOf(gunOnly)).toBeNull();
  });
});

describe('weaponProblems', () => {
  /** Every recording the fixtures name: the content checks find no sound missing. */
  const LIBRARY = [
    ...Object.values(TEST_CONTENT.sounds.named).map(({ file }) => file),
    ...Object.values(TEST_CONTENT.sounds.loops).map(({ file }) => file),
    'enemy-type-2_voice-1.mp3',
  ];

  it('finds nothing wrong with the fixtures, nor with her weapons taking time to switch', () => {
    expect(weaponProblems(TEST_CONTENT)).toEqual([]);
    expect(weaponProblems(TEST_SWITCHING_CONTENT)).toEqual([]);
  });

  it('is what the content checks say of its weapons, in their order', () => {
    const broken = {
      ...withHer({ arsenal: [...HER.arsenal, TEST_GUN.id] }),
      // A burst of 3 on a weapon that does not fire in bursts.
      weapons: TEST_CONTENT.weapons.map((each) =>
        each.id === TEST_RIFLE.id ? { ...each, fire: { ...each.fire, burst: 3 } } : each,
      ),
    };

    expect(weaponProblems(broken).length).toBeGreaterThan(1);
    expect(contentProblems(broken, LIBRARY)).toEqual(weaponProblems(broken));
  });

  it('leaves what she carries to the loadout’s rules: a weapon on two of her keys is theirs', () => {
    const twice = withHer({
      loadout: { ...HER.loadout, weapons: [TEST_LAUNCHER.id, TEST_LAUNCHER.id] },
    });

    expect(weaponProblems(twice)).toEqual([]);
    expect(contentProblems(twice, LIBRARY)).toEqual([
      `${HER.label}'s loadout carries "${TEST_LAUNCHER.id}" on more than one key: a weapon is on one key only (what it has been through is kept by its id, so the keys would share one cooldown and one magazine).`,
    ]);
  });

  it('wants one weapon to an id', () => {
    const twice = { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, TEST_CANNON] };

    expect(weaponProblems(twice)).toEqual([
      `Two weapons have the id "${TEST_CANNON.id}": each needs its own.`,
    ]);
  });
});

describe('what a type of drone carries', () => {
  /** The fixtures' content, the test drone carrying `weapons` in place of its gun. */
  function carrying(...weapons: string[]): Content {
    return { ...TEST_CONTENT, drones: [{ ...TEST_DRONE, weapons }] };
  }

  /** The fixtures' content, the drone gun changed as `changes` say. */
  function gunWith(changes: Partial<WeaponDefinition>): Content {
    return {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((each) =>
        each.id === TEST_DRONE_GUN.id ? { ...each, ...changes } : each,
      ),
    };
  }

  const DRONE = `The drone ${TEST_DRONE.id} carries`;
  const GUN = TEST_DRONE_GUN.id;

  it('is the weapon its file names, or none', () => {
    expect(droneWeaponOf(TEST_DRONE, TEST_CONTENT.weapons)).toBe(TEST_DRONE_GUN);
    expect(droneWeaponOf({ weapons: [] }, TEST_CONTENT.weapons)).toBeNull();
    expect(() => droneWeaponOf({ weapons: ['bow'] }, TEST_CONTENT.weapons)).toThrow(/bow/);
  });

  it('is counted among who carries it, after the characters and the types of enemy', () => {
    expect(carriersOf(TEST_CONTENT, GUN)).toEqual([TEST_DRONE.id]);
    expect(carriersOf(carrying(TEST_RIFLE.id), TEST_RIFLE.id)).toEqual([
      'enemyType1',
      TEST_DRONE.id,
    ]);
    expect(carriersOf(carrying(), GUN)).toEqual([]);
  });

  it('may be any weapon that fires shots that fly, or none at all', () => {
    expect(weaponProblems(TEST_CONTENT)).toEqual([]);
    expect(weaponProblems(carrying())).toEqual([]);
    expect(weaponProblems(carrying(TEST_RIFLE.id))).toEqual([]);
  });

  it('is a weapon there is', () => {
    expect(weaponProblems(carrying('bow'))).toEqual([
      `${DRONE} "bow", which is no weapon in content/weapons/.`,
    ]);
  });

  it('fires no beam, rockets, grenades nor shots that hit at once', () => {
    const only = 'a drone fires shots that fly, nothing else.';

    expect(weaponProblems(carrying(TEST_LASER.id))).toEqual([
      `${DRONE} "${TEST_LASER.id}", which fires a beam: ${only}`,
    ]);
    expect(weaponProblems(carrying(TEST_LAUNCHER.id))).toEqual([
      `${DRONE} "${TEST_LAUNCHER.id}", a launcher: ${only}`,
    ]);
    expect(weaponProblems(carrying(TEST_GRENADE_LAUNCHER.id))).toEqual([
      `${DRONE} "${TEST_GRENADE_LAUNCHER.id}", a grenade launcher: ${only}`,
      // Its magazine is no drone's either.
      expect.stringContaining(`"${TEST_GRENADE_LAUNCHER.id}", which has a magazine`),
    ]);
    expect(weaponProblems(gunWith({ hitscan: TEST_HITSCAN }))).toEqual([
      `${DRONE} "${GUN}", which hits at once (a hitscan): ${only}`,
    ]);
  });

  it('has no magazine, handling nor charge', () => {
    expect(weaponProblems(gunWith({ magazine: TEST_MAGAZINE }))).toEqual([
      `${DRONE} "${GUN}", which has a magazine: a drone never reloads, so it would fire on without one.`,
    ]);
    expect(weaponProblems(gunWith({ handling: TEST_HANDLING }))).toEqual([
      `${DRONE} "${GUN}", which has a handling (recoil and spread): a drone aims its own shots, and only a character's spread and kick.`,
    ]);
    expect(weaponProblems(gunWith({ fire: TEST_CHARGE_FIRE, charge: TEST_CHARGE }))).toEqual([
      `${DRONE} "${GUN}", which fires on a charge: a drone fires at its weapon's rate when it is its turn, and only a character charges a shot.`,
    ]);
  });

  it('is none on a type that aims at nothing, as it would never fire it', () => {
    const blind = { ...TEST_DRONE, targeting: { kind: 'none' as const } };
    const armedMedic = { ...TEST_MEDIC, weapons: [GUN] };

    expect(weaponProblems(TEST_MEDIC_CONTENT)).toEqual([]);
    expect(weaponProblems({ ...TEST_CONTENT, drones: [blind] })).toEqual([
      `The drone ${TEST_DRONE.id} aims at nothing (its targeting is "none") and carries "${GUN}": it would never fire it. Give it a targeting that picks a target, or no weapon.`,
    ]);
    expect(weaponProblems({ ...TEST_MEDIC_CONTENT, drones: [TEST_DRONE, armedMedic] })).toEqual([
      expect.stringContaining(`The drone ${TEST_MEDIC.id} aims at nothing`),
    ]);
  });

  it('is one weapon at most: a drone keeps one time since its last shot', () => {
    expect(weaponProblems(carrying(GUN, TEST_RIFLE.id))).toEqual([
      `The drone ${TEST_DRONE.id} carries 2 weapons: a drone carries one at most, as it keeps one time since its last shot.`,
    ]);
  });
});

describe('weaponModelProblems', () => {
  const modelled = { weapons: [{ ...TEST_CANNON, model: 'cannon' }, TEST_GUN] };

  it('names a weapon drawn as a model there is not', () => {
    expect(weaponModelProblems(modelled, ['iron-reaper'])).toEqual([
      `The weapon ${TEST_CANNON.id} is drawn as the model "cannon", which is not in assets/weapons/ (there are iron-reaper).`,
    ]);
    expect(weaponModelProblems(modelled, [])).toEqual([
      expect.stringContaining('(there are none)'),
    ]);
  });

  it('lets be a weapon whose model is there, and one drawn from its look', () => {
    expect(weaponModelProblems(modelled, ['cannon'])).toEqual([]);
    expect(weaponModelProblems(TEST_CONTENT, [])).toEqual([]);
  });
});

describe('a weapon made only of data (phase 11 of the weapon spec)', () => {
  /**
   * A weapon no code names, written here as its file would be: a carbine firing bursts of three
   * that hit at once, from a magazine of six, climbing and spreading as it fires.
   */
  const CARBINE: unknown = {
    id: 'carbine',
    label: 'Carbine',
    notes: 'Made only of data, to show the registry needs no code for a new weapon.',
    look: { body: '#404850', accent: '#66ddff', bulk: 1 },
    points: { grip: 0.13, support: 0.28, muzzle: 0.5 },
    shot: { color: '#66ddff', impactColor: '#ccf6ff', width: 0.05, length: 0.6, impactSize: 0.2 },
    cutFace: { color: '#30343a', glow: '#99eeff' },
    tuning: { speed: 40, damage: 10 },
    fire: { mode: 'burst', rate: 600, burst: 3 },
    hitscan: { range: 40 },
    magazine: { rounds: 6, reload: 0.5 },
    handling: {
      spread: 0.2,
      bloom: 0.1,
      maxBloom: 1,
      moving: 1,
      jumping: 2,
      vertical: 0.1,
      horizontal: 0.05,
      recovery: 10,
    },
  };

  /** Every definition of `content` as the files `readContent` reads, and `more` weapon files. */
  function filesOf(content: Content, more: unknown[]): ContentFiles {
    const byId = (folder: string, definitions: readonly { id: string }[]) =>
      Object.fromEntries(definitions.map((each) => [`${folder}/${each.id}.json`, each]));

    return {
      enemies: byId('enemies', content.enemies),
      characters: byId('characters', content.characters),
      drones: byId('drones', content.drones),
      squad: content.squad,
      camera: content.camera,
      sounds: content.sounds,
      weapons: {
        ...byId('weapons', content.weapons),
        ...byId('weapons', more as { id: string }[]),
      },
      props: byId('props', content.props),
      levels: byId('levels', content.levels),
    };
  }

  /** An open floor with one soldier standing still 6 m in front of her spawn. */
  const OPEN: LevelDefinition = {
    ...TEST_LEVEL_DEFINITION,
    id: 'open',
    blocks: [],
    enemies: [{ patrol: [at(0, 0), at(0, -4)] }],
    enemyTypes: ['enemyType1'],
  };
  const content = readContent(
    filesOf(
      {
        ...withHer({
          arsenal: [...HER.arsenal, 'carbine'],
          loadout: { ...HER.loadout, weapons: ['carbine', ...HER.loadout.weapons.slice(1)] },
        }),
        levels: [OPEN],
      },
      [CARBINE],
    ),
  );
  const library = [
    ...Object.values(content.sounds.named).map(({ file }) => file),
    ...Object.values(content.sounds.loops).map(({ file }) => file),
    'enemy-type-2_voice-1.mp3',
  ];

  it('is read as a file, passes every check, and is on her key 1 as her definition says', () => {
    const carbine = weaponOf(content.weapons, 'carbine');

    expect(contentProblems(content, library)).toEqual([]);
    expect(weaponCategory(carbine)).toBe('hitscan');
    expect(carriedOf(content.characters[0], content.weapons)[0].weapon).toBe(carbine);
    expect(defaultTuning(content).fires.carbine).toEqual({ rate: 600 });
  });

  it('fires through the engines its file asks for: bursts, hits at once, a magazine, a spread', () => {
    const setup = gameSetup({
      content,
      level: 'open',
      tuning: defaultTuning(content),
      seed: 1,
      mode: 'frozen',
      loadout: { ...defaultLoadout(content.characters[0]), drones: [] },
    });
    const camera = { x: 0, y: 2, z: 9 };
    const chest = { x: 0, y: 1, z: 0 };
    /** A press at steps 0 and 30, on the soldier's chest; nothing else. */
    const input = (n: number): GameInput => ({
      intent: { forward: 0, strafe: 0, turn: 0, jump: false },
      cameraYaw: Math.PI,
      trigger: { held: false, pressed: n === 0 || n === 30 },
      aim: { origin: camera, direction: unit(sub(chest, camera))!, near: 3 },
    });
    const port = createBoxLaserPort();
    let state = createGameState(setup);
    const health = state.enemies[0].health;
    const fired: number[] = [];
    const rounds: number[] = [];
    const thrown: boolean[] = [];

    for (let n = 0; n < 90; n++) {
      const step = stepGame(state, { input: input(n), dt: STEP, setup, ports: { laser: port } });
      state = step.state;
      if (step.events.some(({ kind }) => kind === 'playerFired')) {
        fired.push(n);
      }
      const carbine = weaponStateOf(state.weapons, 'carbine');
      rounds.push(carbine.magazine?.rounds ?? 6);
      thrown.push(carbine.handling !== null);
    }

    // Two presses, three shots each, 0.1 s (six steps) apart: the burst its file says.
    expect(fired).toEqual([0, 6, 12, 30, 36, 42]);
    // Each hit the soldier at once, in its step, and took the carbine's damage off.
    expect(state.enemies[0].health).toBe(health - 6 * 10);
    // Six rounds gone, then a reload of its 0.5 s (30 steps), the magazine full again.
    expect(rounds[12]).toBe(3);
    expect(rounds[42]).toBe(0);
    expect(rounds[71]).toBe(0);
    expect(rounds[89]).toBe(6);
    // Each shot kicked and spread her aim, and it came back once the carbine stopped.
    expect([thrown[0], thrown[12], thrown[42]]).toEqual([true, true, true]);
    expect(thrown[89]).toBe(false);
  });
});
