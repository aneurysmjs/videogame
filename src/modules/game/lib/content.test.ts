import { describe, expect, it } from 'vitest';
import { cameraProblems } from '@/modules/game/lib/camera';
import {
  carriedBy,
  carriedGrenadeLauncher,
  carriedLauncher,
  carriersOf,
  type Content,
  contentProblems,
  defaultTuning,
  type LevelDefinition,
  levelEnemies,
  levelOf,
  rosterOf,
  type RosterTuning,
  tunedWeapon,
  weaponOf,
} from '@/modules/game/lib/content';
import {
  TEST_BRUTE,
  TEST_BURST_FIRE,
  TEST_CANNON,
  TEST_CONTENT,
  TEST_GRENADE_LAUNCHER,
  TEST_GRENADES,
  TEST_GUN,
  TEST_HEAT,
  TEST_HITSCAN,
  TEST_HANDLING,
  TEST_HANDLING_GUN,
  TEST_HITSCAN_GUN,
  TEST_HOT_LASER,
  TEST_LASER,
  TEST_LASER_FIRE,
  TEST_LAUNCHER,
  TEST_MAGAZINE,
  TEST_PROP,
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
import { grenadeSettingsOf } from '@/modules/game/lib/grenades';
import { at, COVER } from '@/modules/game/lib/level';

/** Every file the test content names. */
const LIBRARY = [
  ...Object.values(TEST_CONTENT.sounds.named).map(({ file }) => file),
  ...Object.values(TEST_CONTENT.sounds.loops).map(({ file }) => file),
  'enemy-type-2_voice-1.mp3',
];

/** The test content with its first type of enemy changed. */
function withFirst(changes: Partial<Content['enemies'][number]>): Content {
  const [first, ...rest] = TEST_CONTENT.enemies;
  return { ...TEST_CONTENT, enemies: [{ ...first, ...changes }, ...rest] };
}

/** The test content with `changes` made to one of its weapons, the one with `id`. */
function withWeapon(id: string, changes: Partial<Content['weapons'][number]>): Content {
  return {
    ...TEST_CONTENT,
    weapons: TEST_CONTENT.weapons.map((each) => (each.id === id ? { ...each, ...changes } : each)),
  };
}

/** The test content with its level changed. */
function withLevel(changes: Partial<LevelDefinition>): Content {
  return { ...TEST_CONTENT, levels: [{ ...TEST_CONTENT.levels[0], ...changes }] };
}

describe('defaultTuning', () => {
  it('gives the editor each heat, and of a magazine its rounds and reload, never its reserve', () => {
    const lobber = TEST_GRENADE_LAUNCHER.id;
    const tuning = defaultTuning({
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((weapon) =>
        weapon.id === TEST_LASER.id
          ? TEST_HOT_LASER
          : weapon.id === lobber
            ? { ...weapon, magazine: TEST_RESERVE }
            : weapon,
      ),
    });

    expect(tuning.heats).toEqual({ [TEST_LASER.id]: TEST_HEAT });
    expect(tuning.magazines[lobber]).toEqual({
      rounds: TEST_RESERVE.rounds,
      reload: TEST_RESERVE.reload,
    });
    expect(defaultTuning(TEST_CONTENT).heats).toEqual({});
  });

  it("is each definition's numbers and sounds, by its id", () => {
    const tuning = defaultTuning(TEST_CONTENT);

    expect(Object.keys(tuning.enemies)).toEqual(['enemyType1', 'enemyType2', 'brute']);
    expect(tuning.enemies.brute).toBe(TEST_BRUTE.tuning);
    expect(tuning.enemySounds.enemyType2).toEqual(TEST_TUNING.enemySounds.enemyType2);
    expect(tuning.character).toBe(TEST_CONTENT.player.tuning);
    expect(tuning.drones).toBe(TEST_CONTENT.drones.tuning);
    // What each weapon's shots do, by its id: every weapon's but the laser's, whose beam cuts.
    expect(tuning.weapons.cannon).toBe(TEST_CANNON.tuning);
    expect(Object.keys(tuning.weapons).sort()).toEqual(
      TEST_CONTENT.weapons
        .filter(({ id }) => id !== TEST_LASER.id)
        .map(({ id }) => id)
        .sort(),
    );
    // How fast each fires: every weapon, the laser too.
    expect(tuning.fires[TEST_LASER.id]).toEqual({ rate: TEST_LASER_FIRE.rate });
    expect(Object.keys(tuning.fires).sort()).toEqual(
      TEST_CONTENT.weapons.map(({ id }) => id).sort(),
    );
  });
});

/** Tuning that changes nothing: every type and weapon as its file has it. */
const UNTUNED: RosterTuning = {
  enemies: {},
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
    expect(contentProblems(TEST_SWITCHING_CONTENT, LIBRARY)).toEqual([]);
    expect(
      contentProblems(
        {
          ...TEST_SWITCHING_CONTENT,
          weapons: TEST_SWITCHING_CONTENT.weapons.map((each) =>
            each.id === TEST_RIFLE.id ? { ...each, switch: TEST_SWITCH } : each,
          ),
        },
        LIBRARY,
      ),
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
    const tuning: RosterTuning = {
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

describe('rosterOf', () => {
  it('is every type in order, with the tuning the editor gave it, and its weapon held', () => {
    const tougher = { ...TEST_BRUTE.tuning, maxHealth: 9 };
    const quicker = { ...TEST_CANNON.tuning, speed: 30 };
    const roster = rosterOf(TEST_CONTENT, {
      ...UNTUNED,
      enemies: { brute: tougher },
      weapons: { cannon: quicker },
    });

    expect(roster.map((kind) => kind.id)).toEqual(['enemyType1', 'enemyType2', 'brute']);
    expect(roster[2]).toEqual({
      id: 'brute',
      tuning: tougher,
      hold: { ...TEST_BRUTE.hold, length: TEST_CANNON.points.muzzle },
      weapon: quicker,
      fire: TEST_CANNON.fire,
      launcher: null,
    });
    // A type or a weapon the tuning has nothing for keeps its own numbers.
    expect(roster[0].tuning).toBe(TEST_CONTENT.enemies[0].tuning);
    expect(roster[0].weapon).toBe(TEST_RIFLE.tuning);
  });

  it('gives a type that carries a launcher its rockets: as the editor tuned them, or its own', () => {
    const content = {
      ...TEST_CONTENT,
      enemies: [{ ...TEST_BRUTE, weapon: TEST_LAUNCHER.id }],
    };
    const wider = { ...TEST_ROCKETS, blastRadius: 5 };

    expect(rosterOf(content, UNTUNED)[0].launcher).toBe(TEST_ROCKETS);
    expect(
      rosterOf(content, { ...UNTUNED, launchers: { [TEST_LAUNCHER.id]: wider } })[0].launcher,
    ).toBe(wider);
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
    expect(carriedLauncher(TEST_CONTENT.player, TEST_CONTENT.weapons)?.hold).toEqual({
      ...launcherHold,
      length,
    });
    expect(carriedLauncher(unplaced, TEST_CONTENT.weapons)?.hold).toEqual({
      ...TEST_CONTENT.player.hold,
      length,
    });
    expect(carriedLauncher(gunOnly, TEST_CONTENT.weapons)).toBeNull();
  });

  it('gives her grenade launcher her gun’s hold, and none without one', () => {
    const { grenadeLauncher: _, ...without } = TEST_CONTENT.player;
    const lobber = carriedGrenadeLauncher(TEST_CONTENT.player, TEST_CONTENT.weapons);

    expect(lobber?.weapon).toBe(TEST_GRENADE_LAUNCHER);
    expect(lobber?.hold).toEqual({
      ...TEST_CONTENT.player.hold,
      length: TEST_GRENADE_LAUNCHER.points.muzzle,
    });
    expect(carriedGrenadeLauncher(without, TEST_CONTENT.weapons)).toBeNull();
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

describe('contentProblems', () => {
  it('finds nothing wrong with content that keeps every rule', () => {
    expect(contentProblems(TEST_CONTENT, LIBRARY)).toEqual([]);
  });

  it('names every sound that is not in the library, and lets an empty one be', () => {
    const problems = contentProblems(TEST_CONTENT, LIBRARY.slice(1));

    expect(problems).toEqual([expect.stringContaining('"player-shot.mp3"')]);
    expect(
      contentProblems(
        TEST_CONTENT,
        LIBRARY.filter((file) => !file.includes('voice')),
      ),
    ).toEqual([expect.stringMatching(/enemyType2: its behaviour sound 1 .*voice/)]);
  });

  it('wants a camera that holds together: its checks are the content’s', () => {
    const settings = { ...TEST_CONTENT.camera.settings, tilt: 70 };
    const steep: Content = { ...TEST_CONTENT, camera: { ...TEST_CONTENT.camera, settings } };

    expect(contentProblems(steep, LIBRARY)).toEqual(cameraProblems(settings));
    expect(cameraProblems(settings)).toHaveLength(1);
  });

  it('wants every enemy slower than the player, or nobody gets away', () => {
    const fast = withFirst({ tuning: { ...TEST_CONTENT.enemies[0].tuning, chaseSpeed: 6 } });

    expect(contentProblems(fast, LIBRARY)).toEqual([expect.stringContaining('chases at 6 m/s')]);
  });

  it('wants every weapon held over a barricade, at the eye and within the shoulders', () => {
    const hold = TEST_CONTENT.enemies[0].hold;
    const low = withFirst({ hold: { ...hold, height: COVER.barricade.height } });
    const wide = withFirst({ hold: { ...hold, side: 0.6 } });

    expect(contentProblems(low, LIBRARY).join()).toMatch(/too low to shoot over/);
    expect(contentProblems(low, LIBRARY).join()).toMatch(/not at its eye/);
    expect(contentProblems(wide, LIBRARY)).toEqual([
      expect.stringContaining('outside its shoulders'),
    ]);
    const crouching = {
      ...TEST_CONTENT,
      player: { ...TEST_CONTENT.player, hold: { ...TEST_CONTENT.player.hold, height: 1 } },
    };
    expect(contentProblems(crouching, LIBRARY)).toEqual([
      expect.stringContaining('The player holds her weapon'),
    ]);
    const slung = {
      ...TEST_CONTENT,
      player: { ...TEST_CONTENT.player, launcherHold: { ...TEST_CONTENT.player.hold, height: 1 } },
    };
    expect(contentProblems(slung, LIBRARY)).toEqual([
      expect.stringContaining('The player holds her launcher 1 m up, too low'),
    ]);
  });

  it('wants a weapon gripped before it is steadied, both short of the muzzle', () => {
    const backwards = withWeapon(TEST_RIFLE.id, {
      points: { ...TEST_RIFLE.points, grip: 0.4, support: 0.2 },
    });
    const short = withWeapon(TEST_RIFLE.id, {
      points: { ...TEST_RIFLE.points, muzzle: TEST_RIFLE.points.support },
    });

    expect(contentProblems(backwards, LIBRARY)).toEqual([
      expect.stringContaining(`The weapon ${TEST_RIFLE.id} has its grip at 0.4 m`),
    ]);
    expect(contentProblems(short, LIBRARY)).toEqual([
      expect.stringContaining(`The weapon ${TEST_RIFLE.id}`),
    ]);
  });

  it('wants every character to carry a weapon there is', () => {
    const unarmed = withFirst({ weapon: 'bow' });

    expect(contentProblems(unarmed, LIBRARY)).toEqual([
      expect.stringContaining('carries "bow", which is no weapon'),
    ]);
  });

  it('wants her grenade launcher to be a weapon there is, that fires grenades', () => {
    const lost = { ...TEST_CONTENT, player: { ...TEST_CONTENT.player, grenadeLauncher: 'mortar' } };
    const rifle = {
      ...TEST_CONTENT,
      player: { ...TEST_CONTENT.player, grenadeLauncher: TEST_RIFLE.id },
    };

    expect(contentProblems(lost, LIBRARY)).toEqual([
      expect.stringContaining('"mortar", which is no weapon'),
    ]);
    expect(contentProblems(rifle, LIBRARY)).toEqual([
      expect.stringContaining(`"${TEST_RIFLE.id}", a weapon that fires no grenades`),
    ]);
  });

  it('wants a weapon to fire rockets or grenades, not both', () => {
    const both = withWeapon(TEST_LAUNCHER.id, { grenade: TEST_GRENADES });

    expect(contentProblems(both, LIBRARY)).toEqual([
      expect.stringContaining(`The weapon ${TEST_LAUNCHER.id} has both a launcher and a grenade`),
    ]);
  });

  it('gives grenades to the player only', () => {
    const lobbing = withFirst({ weapon: TEST_GRENADE_LAUNCHER.id });

    expect(contentProblems(lobbing, LIBRARY)).toEqual([
      expect.stringContaining('a grenade launcher: only the player fires grenades'),
      // Its magazine is hers alone too.
      expect.stringContaining('which has a magazine: only the player reloads'),
    ]);
  });

  it('gives a magazine to her weapons only: an enemy never reloads', () => {
    const weapon = TEST_CONTENT.enemies[0].weapon;
    const loaded = {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((each) =>
        each.id === weapon ? { ...each, magazine: { rounds: 30, reload: 2 } } : each,
      ),
    };

    expect(contentProblems(loaded, LIBRARY)).toEqual([
      expect.stringContaining(`carries "${weapon}", which has a magazine: only the player reloads`),
    ]);
  });

  it('wants a salvo its launcher can send: grenades, as far as they reach, as many as it holds', () => {
    const { id } = TEST_SALVO_LAUNCHER;
    const salvoWith = (changes: Partial<typeof TEST_SALVO>) =>
      contentProblems(
        withWeapon(id, { fire: TEST_SALVO_FIRE, salvo: { ...TEST_SALVO, ...changes } }),
        LIBRARY,
      );

    expect(salvoWith({})).toEqual([]);
    expect(salvoWith({ minRange: 12, maxRange: 10 })).toEqual([
      expect.stringContaining('its nearest is past its furthest'),
    ]);
    // 25 m/s under 25 m/s² reaches 25 m: the circle's far edge counts, not only its middle.
    expect(salvoWith({ maxRange: 23, radius: 2 })).toEqual([]);
    expect(salvoWith({ maxRange: 23, radius: 2.5 })).toEqual([
      expect.stringContaining('they would fall short'),
    ]);
    expect(salvoWith({ count: TEST_MAGAZINE.rounds + 1 })).toEqual([
      expect.stringContaining(`its magazine holds ${TEST_MAGAZINE.rounds}`),
    ]);
    expect(
      contentProblems(
        withWeapon(TEST_RIFLE.id, { fire: TEST_SALVO_FIRE, salvo: TEST_SALVO }),
        LIBRARY,
      ),
    ).toEqual([expect.stringContaining(`The weapon ${TEST_RIFLE.id} has a salvo and no grenade`)]);
  });

  it('wants a weapon to fire on a charge exactly when it has a salvo to charge', () => {
    const { id } = TEST_SALVO_LAUNCHER;

    expect(
      contentProblems(withWeapon(id, { fire: TEST_SALVO_FIRE, salvo: TEST_SALVO }), LIBRARY),
    ).toEqual([]);
    expect(
      contentProblems(
        withWeapon(id, { fire: { ...TEST_SALVO_FIRE, mode: 'automatic' }, salvo: TEST_SALVO }),
        LIBRARY,
      ),
    ).toEqual([expect.stringContaining(`The weapon ${id} has a salvo and fires "automatic"`)]);
    expect(contentProblems(withWeapon(TEST_RIFLE.id, { fire: TEST_SALVO_FIRE }), LIBRARY)).toEqual([
      expect.stringContaining(`The weapon ${TEST_RIFLE.id} fires on a charge and has no salvo`),
    ]);
  });

  it('wants a burst to say how many shots it is, and only a burst to say so', () => {
    const { id, fire } = TEST_RIFLE;

    expect(contentProblems(withWeapon(id, { fire: TEST_BURST_FIRE }), LIBRARY)).toEqual([]);
    expect(
      contentProblems(
        withWeapon(id, { fire: { mode: 'burst', rate: TEST_BURST_FIRE.rate } }),
        LIBRARY,
      ),
    ).toEqual([
      expect.stringContaining(`The weapon ${id} fires in bursts and does not say how many shots`),
    ]);
    expect(contentProblems(withWeapon(id, { fire: { ...fire, burst: 3 } }), LIBRARY)).toEqual([
      expect.stringContaining(`The weapon ${id} has a burst of 3 and fires "${fire.mode}"`),
    ]);
  });

  it('wants only a beam to heat', () => {
    expect(contentProblems(withWeapon(TEST_LASER.id, { heat: TEST_HEAT }), LIBRARY)).toEqual([]);
    expect(contentProblems(withWeapon(TEST_RIFLE.id, { heat: TEST_HEAT }), LIBRARY)).toEqual([
      expect.stringContaining(
        `The weapon ${TEST_RIFLE.id} has a heat and fires "${TEST_RIFLE.fire.mode}"`,
      ),
    ]);
  });

  it('wants only shots to hit at once: not rockets, grenades nor a beam', () => {
    const scanning = (id: string) =>
      contentProblems(withWeapon(id, { hitscan: TEST_HITSCAN }), LIBRARY).filter((problem) =>
        problem.includes('has a hitscan'),
      );

    expect(scanning(TEST_GUN.id)).toEqual([]);
    expect(scanning(TEST_LAUNCHER.id)).toEqual([expect.stringContaining('a launcher')]);
    expect(scanning(TEST_GRENADE_LAUNCHER.id)).toEqual([expect.stringContaining('a grenade')]);
    expect(scanning(TEST_LASER.id)).toEqual([expect.stringContaining('fires a beam')]);
  });

  it('lets her gun hit at once, and no enemy: their shots are bolts that fly', () => {
    const hers = {
      ...TEST_CONTENT,
      player: { ...TEST_CONTENT.player, weapon: TEST_HITSCAN_GUN.id },
      weapons: [...TEST_CONTENT.weapons, TEST_HITSCAN_GUN],
    };

    expect(contentProblems(hers, LIBRARY)).toEqual([]);
    expect(
      contentProblems(
        {
          ...hers,
          enemies: hers.enemies.map((each, index) =>
            index === 0 ? { ...each, weapon: TEST_HITSCAN_GUN.id } : each,
          ),
        },
        LIBRARY,
      ),
    ).toEqual([expect.stringContaining(`carries "${TEST_HITSCAN_GUN.id}", which hits at once`)]);
  });

  it('wants only shots to handle: not rockets, grenades nor a beam', () => {
    const handling = (id: string) =>
      contentProblems(withWeapon(id, { handling: TEST_HANDLING }), LIBRARY).filter((problem) =>
        problem.includes('has a handling'),
      );

    expect(handling(TEST_GUN.id)).toEqual([]);
    expect(handling(TEST_LAUNCHER.id)).toEqual([expect.stringContaining('a launcher')]);
    expect(handling(TEST_GRENADE_LAUNCHER.id)).toEqual([expect.stringContaining('a grenade')]);
    expect(handling(TEST_LASER.id)).toEqual([expect.stringContaining('fires a beam')]);
  });

  it('lets her gun handle, and no enemy’s: their AI aims its own shots', () => {
    const hers = {
      ...TEST_CONTENT,
      player: { ...TEST_CONTENT.player, weapon: TEST_HANDLING_GUN.id },
      weapons: [...TEST_CONTENT.weapons, TEST_HANDLING_GUN],
    };

    expect(contentProblems(hers, LIBRARY)).toEqual([]);
    expect(
      contentProblems(
        {
          ...hers,
          enemies: hers.enemies.map((each, index) =>
            index === 0 ? { ...each, weapon: TEST_HANDLING_GUN.id } : each,
          ),
        },
        LIBRARY,
      ),
    ).toEqual([expect.stringContaining(`carries "${TEST_HANDLING_GUN.id}", which has a handling`)]);
  });

  it('wants a beam to fire nothing else: no rockets, no grenades, no salvo, no rounds', () => {
    const { id } = TEST_LASER;
    const beamWith = (changes: Partial<Content['weapons'][number]>) =>
      contentProblems(withWeapon(id, changes), LIBRARY).filter((problem) =>
        problem.includes('fires a beam ("continuous")'),
      );

    expect(contentProblems(TEST_CONTENT, LIBRARY)).toEqual([]);
    expect(beamWith({ launcher: TEST_ROCKETS })).toEqual([expect.stringContaining('a launcher')]);
    expect(beamWith({ grenade: TEST_GRENADES })).toEqual([expect.stringContaining('a grenade')]);
    expect(beamWith({ salvo: TEST_SALVO })).toEqual([expect.stringContaining('a salvo')]);
    expect(beamWith({ magazine: TEST_MAGAZINE })).toEqual([expect.stringContaining('a magazine')]);
  });

  it('wants her laser to be a weapon there is, that fires a beam', () => {
    const her = (changes: Partial<Content['player']>) =>
      contentProblems({ ...TEST_CONTENT, player: { ...TEST_CONTENT.player, ...changes } }, LIBRARY);
    const { laser: _, ...without } = TEST_CONTENT.player;

    expect(her({ laser: 'phaser' })).toEqual([
      expect.stringContaining(`The player's laser is "phaser", which is no weapon`),
    ]);
    expect(her({ laser: TEST_RIFLE.id })).toEqual([
      expect.stringContaining(
        `The player's laser is "${TEST_RIFLE.id}", a weapon that fires "${TEST_RIFLE.fire.mode}"`,
      ),
    ]);
    // None: 4 does nothing, and the content is whole without it.
    expect(contentProblems({ ...TEST_CONTENT, player: without }, LIBRARY)).toEqual([]);
  });

  it('fires a beam from her laser\u2019s key alone, and never from an enemy', () => {
    const her = (changes: Partial<Content['player']>) =>
      contentProblems({ ...TEST_CONTENT, player: { ...TEST_CONTENT.player, ...changes } }, LIBRARY);

    expect(her({ weapon: TEST_LASER.id })).toEqual([
      expect.stringContaining(
        `The player's weapon is "${TEST_LASER.id}", a weapon that fires a beam`,
      ),
    ]);
    expect(contentProblems(withFirst({ weapon: TEST_LASER.id }), LIBRARY)).toEqual([
      expect.stringContaining(`carries "${TEST_LASER.id}", which fires a beam`),
    ]);
  });

  it('wants an enemy firing to be heard over the laser at its loudest', () => {
    const named = { ...TEST_CONTENT.sounds.named };
    named.enemyShot = { ...named.enemyShot, volume: 0.05 };
    const quiet = { ...TEST_CONTENT, sounds: { ...TEST_CONTENT.sounds, named } };

    expect(contentProblems(quiet, LIBRARY)).toEqual([
      expect.stringContaining('the hum would drown it'),
    ]);
  });

  it('wants at least one type of enemy', () => {
    expect(contentProblems({ ...TEST_CONTENT, enemies: [] }, LIBRARY)).toEqual([
      expect.stringContaining('no type of enemy'),
    ]);
  });

  it('wants a level to name only types of enemy and props there are', () => {
    const [level] = TEST_CONTENT.levels;
    const [first, ...rest] = level.blocks;
    const naming = withLevel({
      enemyTypes: ['enemyType1', 'ghost'],
      blocks: [{ ...first, prop: 'statue' }, ...rest],
      decor: [{ prop: 'weeds', min: at(0, 0), max: { x: 1, y: 0.2, z: 1 } }],
    });

    expect(contentProblems(naming, LIBRARY)).toEqual([
      expect.stringMatching(/spawns "ghost"/),
      expect.stringMatching(/block 0 is drawn as "statue"/),
      expect.stringMatching(/decor 0 is "weeds"/),
    ]);
  });

  it('wants decor lower than a barricade, so nothing that looks like cover lets shots through', () => {
    const low = { prop: TEST_PROP.id, min: at(0, 0), max: { x: 1, y: 0.9, z: 1 } };
    const tall = { ...low, max: { ...low.max, y: COVER.barricade.height } };

    expect(contentProblems(withLevel({ decor: [low] }), LIBRARY)).toEqual([]);
    expect(contentProblems(withLevel({ decor: [low, tall] }), LIBRARY)).toEqual([
      expect.stringMatching(/decor 1 is 1 m high, not lower than a barricade/),
    ]);
  });
});

describe('levelEnemies', () => {
  it('is every type for a level that spawns them all, else those it names, in order', () => {
    const level = TEST_CONTENT.levels[0];

    expect(levelEnemies(TEST_CONTENT.enemies, level)).toBe(TEST_CONTENT.enemies);
    expect(
      levelEnemies(TEST_CONTENT.enemies, { enemyTypes: ['brute', 'enemyType1'] }).map(
        ({ id }) => id,
      ),
    ).toEqual(['enemyType1', 'brute']);
  });

  it('is every type for a level whose types are all gone: never a level with nobody in it', () => {
    expect(levelEnemies(TEST_CONTENT.enemies, { enemyTypes: ['ghost'] })).toBe(
      TEST_CONTENT.enemies,
    );
  });
});

describe('levelOf', () => {
  it('is the level by its id, and says which there are when it is not there', () => {
    expect(levelOf(TEST_CONTENT, 'test-level')).toBe(TEST_CONTENT.levels[0]);
    expect(() => levelOf(TEST_CONTENT, 'moon')).toThrow(/No level "moon".*there are test-level/);
  });
});
