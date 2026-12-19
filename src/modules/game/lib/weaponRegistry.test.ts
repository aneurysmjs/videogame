import { describe, expect, it } from 'vitest';
import { type ContentFiles, readContent } from '@/modules/game/infra/content.schema';
import { STEP } from '@/modules/game/lib/clock';
import {
  type Content,
  contentProblems,
  defaultTuning,
  type LevelDefinition,
} from '@/modules/game/lib/content';
import {
  TEST_BRUTE,
  TEST_CANNON,
  TEST_CONTENT,
  TEST_GRENADE_LAUNCHER,
  TEST_GRENADES,
  TEST_GUN,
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
  TEST_RECOIL,
  TEST_RESERVE,
  TEST_RIFLE,
  TEST_ROCKETS,
  TEST_SALVO,
  TEST_SALVO_FIRE,
  TEST_SALVO_LAUNCHER,
  TEST_SWITCH,
  TEST_SWITCHING_CONTENT,
  TEST_TUNING,
} from '@/modules/game/lib/fixtures';
import { createGameState, type GameInput, gameSetup, stepGame } from '@/modules/game/lib/game';
import { grenadeSettingsOf } from '@/modules/game/lib/grenades';
import { onKey, SLOT_ON_KEY, WEAPON_KEYS } from '@/modules/game/lib/inventory';
import { at } from '@/modules/game/lib/level';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import { unit, sub } from '@/modules/game/lib/vec3';
import {
  carriedBy,
  carriersOf,
  findWeapon,
  firesShots,
  HER_SLOTS,
  herWeapons,
  slotsOf,
  tunedDefinition,
  tunedParts,
  tunedWeapon,
  tunedWeapons,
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
};

/** The test content with her definition changed. */
function withHer(changes: Partial<Content['player']>): Content {
  return { ...TEST_CONTENT, player: { ...TEST_CONTENT.player, ...changes } };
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
      salvo: TEST_SALVO,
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

  it("gives her launcher its own hold, on her shoulder, or her gun's without one", () => {
    const { launcherHold, ...unplaced } = TEST_CONTENT.player;
    const { launcher: _, ...gunOnly } = TEST_CONTENT.player;
    const length = TEST_LAUNCHER.points.muzzle;

    expect(launcherHold).toBeDefined();
    expect(slotsOf(TEST_CONTENT.player, TEST_CONTENT.weapons).launcher?.hold).toEqual({
      ...launcherHold,
      length,
    });
    expect(slotsOf(unplaced, TEST_CONTENT.weapons).launcher?.hold).toEqual({
      ...TEST_CONTENT.player.hold,
      length,
    });
    expect(slotsOf(gunOnly, TEST_CONTENT.weapons).launcher).toBeNull();
  });

  it('gives her grenade launcher her gun’s hold, and none without one', () => {
    const { grenadeLauncher: _, ...without } = TEST_CONTENT.player;
    const lobber = slotsOf(TEST_CONTENT.player, TEST_CONTENT.weapons).grenadeLauncher;

    expect(lobber?.weapon).toBe(TEST_GRENADE_LAUNCHER);
    expect(lobber?.hold).toEqual({
      ...TEST_CONTENT.player.hold,
      length: TEST_GRENADE_LAUNCHER.points.muzzle,
    });
    expect(slotsOf(without, TEST_CONTENT.weapons).grenadeLauncher).toBeNull();
  });

  it('must be there: one that is not says which there are', () => {
    expect(() => weaponOf(TEST_CONTENT.weapons, 'bow')).toThrow(/No weapon "bow".*cannon/);
  });

  it('is carried by whoever names it: the player first, then the types in order', () => {
    const shared: Content = {
      ...TEST_CONTENT,
      player: { ...TEST_CONTENT.player, weapon: TEST_CANNON.id },
    };

    expect(carriersOf(shared, TEST_CANNON.id)).toEqual(['player', 'brute']);
    expect(carriersOf(shared, 'bow')).toEqual([]);
  });

  it('is carried by her on whichever key it is: her launcher and her grenade launcher too', () => {
    expect(carriersOf(TEST_CONTENT, TEST_LAUNCHER.id)).toEqual(['player']);
    expect(carriersOf(TEST_CONTENT, TEST_GRENADE_LAUNCHER.id)).toEqual(['player']);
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

describe('her slots', () => {
  it('are her four keys in order, each the slot its key is', () => {
    expect(HER_SLOTS.map(({ key }) => key)).toEqual(WEAPON_KEYS);
    expect(HER_SLOTS.map(({ field }) => field)).toEqual([
      'weapon',
      'launcher',
      'grenadeLauncher',
      'laser',
    ]);
    expect(Object.keys(SLOT_ON_KEY).map(Number)).toEqual(WEAPON_KEYS);
  });

  it('carry on each key the weapon her definition names there, held where she holds it', () => {
    const slots = slotsOf(TEST_CONTENT.player, TEST_CONTENT.weapons);
    const { player, weapons } = TEST_CONTENT;

    expect(slots.hers).toEqual(carriedBy(player, weapons));
    expect(slots.launcher).toEqual(
      carriedBy({ hold: player.launcherHold ?? player.hold, weapon: TEST_LAUNCHER.id }, weapons),
    );
    expect(slots.grenadeLauncher).toEqual(
      carriedBy({ hold: player.hold, weapon: TEST_GRENADE_LAUNCHER.id }, weapons),
    );
    expect(slots.laser).toEqual(carriedBy({ hold: player.hold, weapon: TEST_LASER.id }, weapons));
    expect(WEAPON_KEYS.map((key) => onKey(slots, key)?.weapon.id)).toEqual(
      herWeapons(TEST_CONTENT.player),
    );
  });

  it('leave a key she names nothing on empty, and leave it out of what she carries', () => {
    const { grenadeLauncher: _, laser: __, ...without } = TEST_CONTENT.player;
    const slots = slotsOf(without, TEST_CONTENT.weapons);

    expect(slots.grenadeLauncher).toBeNull();
    expect(slots.laser).toBeNull();
    expect(herWeapons(without)).toEqual([TEST_GUN.id, TEST_LAUNCHER.id]);
    expect(carriersOf({ ...TEST_CONTENT, player: without }, TEST_LASER.id)).toEqual([]);
  });
});

describe('weaponProblems', () => {
  it('finds nothing wrong with the fixtures, nor with her weapons taking time to switch', () => {
    expect(weaponProblems(TEST_CONTENT)).toEqual([]);
    expect(weaponProblems(TEST_SWITCHING_CONTENT)).toEqual([]);
  });

  it('is what the content checks say of its weapons, in their order', () => {
    const broken = {
      ...withHer({ weapon: TEST_LASER.id }),
      weapons: TEST_CONTENT.weapons.map((each) =>
        each.id === TEST_RIFLE.id ? { ...each, magazine: TEST_MAGAZINE } : each,
      ),
    };
    const library = [
      ...Object.values(TEST_CONTENT.sounds.named).map(({ file }) => file),
      ...Object.values(TEST_CONTENT.sounds.loops).map(({ file }) => file),
      'enemy-type-2_voice-1.mp3',
    ];

    expect(weaponProblems(broken).length).toBeGreaterThan(1);
    expect(contentProblems(broken, library)).toEqual(weaponProblems(broken));
  });

  it('wants a weapon on one of her keys only: its state is kept by its id', () => {
    expect(weaponProblems(withHer({ grenadeLauncher: TEST_LAUNCHER.id }))).toEqual([
      expect.stringContaining(`"${TEST_LAUNCHER.id}", a weapon that fires no grenades`),
      `The player carries "${TEST_LAUNCHER.id}" on keys 2 and 3: a weapon is on one key only (what it has been through is kept by its id, so the two would share one cooldown and one magazine).`,
    ]);
  });

  it('wants one weapon to an id', () => {
    const twice = { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, TEST_CANNON] };

    expect(weaponProblems(twice)).toEqual([
      `Two weapons have the id "${TEST_CANNON.id}": each needs its own.`,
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
      player: content.player,
      drones: content.drones,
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
    filesOf({ ...withHer({ weapon: 'carbine' }), levels: [OPEN] }, [CARBINE]),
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
    expect(slotsOf(content.player, content.weapons).hers.weapon).toBe(carbine);
    expect(defaultTuning(content).fires.carbine).toEqual({ rate: 600 });
  });

  it('fires through the engines its file asks for: bursts, hits at once, a magazine, a spread', () => {
    const setup = gameSetup({
      content,
      level: 'open',
      tuning: { ...defaultTuning(content), drones: { ...TEST_TUNING.drones, count: 0 } },
      seed: 1,
      mode: 'frozen',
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
