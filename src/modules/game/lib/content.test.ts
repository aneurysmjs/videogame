import { describe, expect, it } from 'vitest';
import { cameraProblems } from '@/modules/game/lib/camera';
import {
  type CharacterDefinition,
  type Content,
  contentProblems,
  defaultTuning,
  type LevelDefinition,
  levelEnemies,
  levelOf,
  rosterOf,
  type RosterTuning,
} from '@/modules/game/lib/content';
import {
  TEST_ASSAULT_RIFLE,
  TEST_BRUTE,
  TEST_BURST_FIRE,
  TEST_CANNON,
  TEST_CHARGE,
  TEST_CHARGE_FIRE,
  TEST_CHARGED_RIFLE,
  TEST_CONTENT,
  TEST_DRONE,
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
  TEST_RESERVE,
  TEST_RIFLE,
  TEST_ROCKETS,
  TEST_SALVO,
  TEST_SALVO_FIRE,
  TEST_SALVO_LAUNCHER,
  TEST_TUNING,
  TEST_C4,
  TEST_FRAG_GRENADE,
  TEST_PLANT,
  TEST_SAPPER,
  TEST_SAPPER_CONTENT,
  TEST_SHRAPNEL,
  TEST_THROW,
} from '@/modules/game/lib/fixtures';
import { at, COVER } from '@/modules/game/lib/level';
import { launcherSettingsOf } from '@/modules/game/lib/rockets';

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

const [HER] = TEST_CONTENT.characters;

/** `TEST_CONTENT` with her definition changed as `changes` say. */
function her(changes: Partial<CharacterDefinition>): Content {
  return { ...TEST_CONTENT, characters: [{ ...HER, ...changes }] };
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
    expect(tuning.characters).toEqual({ [HER.id]: HER.tuning });
    expect(tuning.characters[HER.id]).toBe(HER.tuning);
    expect(tuning.drones).toEqual({ [TEST_DRONE.id]: TEST_DRONE.tuning });
    expect(tuning.drones[TEST_DRONE.id]).toBe(TEST_DRONE.tuning);
    expect(tuning.squad).toBe(TEST_CONTENT.squad.tuning);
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
      magazine: null,
      rocket: null,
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
    // The editor tunes its settings; its body (its weight, its drag) is its file's.
    const tuned = { [TEST_LAUNCHER.id]: launcherSettingsOf(wider) };

    // Its rockets as they leave the tube, as wide as its shot.
    const rocket = {
      speed: TEST_LAUNCHER.tuning.speed,
      radius: TEST_LAUNCHER.shot.width / 2,
      launcher: TEST_ROCKETS,
    };

    expect(rosterOf(content, UNTUNED)[0].rocket).toEqual(rocket);
    expect(rosterOf(content, { ...UNTUNED, launchers: tuned })[0].rocket).toEqual({
      ...rocket,
      launcher: wider,
    });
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

  it('wants every enemy slower than every character, not only the first', () => {
    // A second character who runs only as fast as the fastest enemy chases.
    const [fastest] = [...TEST_CONTENT.enemies].sort(
      (a, b) => b.tuning.chaseSpeed - a.tuning.chaseSpeed,
    );
    const { chaseSpeed } = fastest.tuning;
    const slow: CharacterDefinition = {
      ...HER,
      id: 'slow',
      label: 'Slow',
      order: 2,
      tuning: { ...HER.tuning, speed: chaseSpeed },
    };
    const two = { ...TEST_CONTENT, characters: [HER, slow] };

    expect(contentProblems(two, LIBRARY)).toEqual([
      `${fastest.id} chases at ${chaseSpeed} m/s, not under Slow's run of ${chaseSpeed}: nobody playing Slow could get away.`,
    ]);
  });

  it('wants no specials yet: a character with one is refused, by name', () => {
    expect(contentProblems(her({ specials: ['dash'] }), LIBRARY)).toEqual([
      `${HER.label} has the special "dash", and there are no specials yet: the list stays empty.`,
    ]);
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
    const crouching = her({ hold: { ...HER.hold, height: 1 } });
    expect(contentProblems(crouching, LIBRARY)).toEqual([
      expect.stringContaining(`${HER.label} holds weapons 1 m up, too low`),
    ]);
    const slung = her({ holds: { [TEST_LAUNCHER.id]: { ...HER.hold, height: 1 } } });
    expect(contentProblems(slung, LIBRARY)).toEqual([
      expect.stringContaining(`${HER.label} holds "${TEST_LAUNCHER.id}" 1 m up, too low`),
    ]);
    // Every character's, not only the first's.
    const second = { ...HER, id: 'second', label: 'Second', order: 2 };
    const twoCrouching = {
      ...TEST_CONTENT,
      characters: [HER, { ...second, hold: { ...HER.hold, height: 1 } }],
    };
    expect(contentProblems(twoCrouching, LIBRARY)).toEqual([
      expect.stringContaining('Second holds weapons 1 m up, too low'),
    ]);
  });

  it('wants a blast’s inner radius from 0 to its radius, and says whose it is', () => {
    const rockets = (innerRadius: number) =>
      withWeapon(TEST_LAUNCHER.id, { launcher: { ...TEST_ROCKETS, innerRadius } });
    const grenades = (innerRadius: number) =>
      withWeapon(TEST_GRENADE_LAUNCHER.id, { grenade: { ...TEST_GRENADES, innerRadius } });
    const { blastRadius } = TEST_ROCKETS;

    for (const fine of [0, blastRadius / 2, blastRadius]) {
      expect(contentProblems(rockets(fine), LIBRARY)).toEqual([]);
    }
    expect(contentProblems(rockets(blastRadius + 1), LIBRARY)).toEqual([
      `The weapon ${TEST_LAUNCHER.id} has a blast with an inner radius of ${blastRadius + 1} m: it goes from 0 to the blast's radius (${blastRadius} m) at most.`,
    ]);
    expect(contentProblems(grenades(-1), LIBRARY)).toEqual([
      expect.stringContaining(
        `The weapon ${TEST_GRENADE_LAUNCHER.id} has a blast with an inner radius of -1 m`,
      ),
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

  it('wants her arsenal to be weapons there are, each once', () => {
    const lost = her({ arsenal: [...HER.arsenal, 'mortar'] });
    const twice = her({ arsenal: [...HER.arsenal, TEST_GUN.id] });

    expect(contentProblems(lost, LIBRARY)).toEqual([
      expect.stringContaining(`${HER.label}'s arsenal has "mortar", which is no weapon`),
    ]);
    expect(contentProblems(twice, LIBRARY)).toEqual([
      expect.stringContaining(`${HER.label}'s arsenal has "${TEST_GUN.id}" more than once`),
    ]);
  });

  it('wants her loadout to be weapons of her arsenal, one to her cap, each on one key, as a pick', () => {
    const { arsenal, id } = HER;
    const carrying = (weapons: string[]) =>
      her({ arsenal: [...arsenal, TEST_RIFLE.id], loadout: { ...HER.loadout, weapons } });

    expect(contentProblems(carrying([]), LIBRARY)).toEqual([
      `${HER.label}'s loadout carries 0 weapons: "${id}" carries 1 to 2, one a key.`,
    ]);
    // Her cap of 2 holds her own as it holds a pick: her four keys are not enough.
    expect(contentProblems(carrying(arsenal), LIBRARY)).toEqual([
      `${HER.label}'s loadout carries 4 weapons: "${id}" carries 1 to 2, one a key.`,
    ]);
    expect(contentProblems(carrying([TEST_RIFLE.id, TEST_LASER.id]), LIBRARY)).toEqual([]);
    expect(
      contentProblems(her({ loadout: { ...HER.loadout, weapons: [TEST_RIFLE.id] } }), LIBRARY),
    ).toEqual([
      `${HER.label}'s loadout carries "${TEST_RIFLE.id}", which is not in the arsenal of "${id}".`,
    ]);
    expect(contentProblems(carrying([TEST_GUN.id, TEST_GUN.id]), LIBRARY)).toEqual([
      expect.stringContaining(`carries "${TEST_GUN.id}" on more than one key`),
    ]);
    expect(contentProblems(her({ holds: { [TEST_RIFLE.id]: HER.hold } }), LIBRARY)).toEqual([
      expect.stringContaining(
        `${HER.label} has a hold of its own for "${TEST_RIFLE.id}", which is not in the arsenal`,
      ),
    ]);
  });

  it('wants her own drones to fill her slots, each a type of drone there is', () => {
    const { id, carries, loadout } = HER;
    const flying = (drones: string[]) => her({ loadout: { ...loadout, drones } });
    const one = TEST_DRONE.id;

    expect(carries.drones).toBe(4);
    expect(contentProblems(flying([one, one, one, one]), LIBRARY)).toEqual([]);
    expect(contentProblems(flying([one]), LIBRARY)).toEqual([
      `${HER.label}'s loadout flies 1 drone: "${id}" flies 4.`,
    ]);
    expect(contentProblems(flying([one, one, one, one, one]), LIBRARY)).toEqual([
      `${HER.label}'s loadout flies 5 drones: "${id}" flies 4.`,
    ]);
    expect(contentProblems(flying([one, one, one, 'medic']), LIBRARY)).toEqual([
      `${HER.label}'s loadout flies "medic", which is no type of drone in content/drones/.`,
    ]);
    // A character who flies none, and her own loadout none.
    const none = her({ carries: { ...carries, drones: 0 }, loadout: { ...loadout, drones: [] } });
    expect(contentProblems(none, LIBRARY)).toEqual([]);
  });

  it('wants a weapon to fire rockets or grenades, not both', () => {
    const both = withWeapon(TEST_LAUNCHER.id, { grenade: TEST_GRENADES });

    expect(contentProblems(both, LIBRARY)).toEqual([
      expect.stringContaining(`The weapon ${TEST_LAUNCHER.id} has both a launcher and a grenade`),
    ]);
  });

  it('gives grenades to the characters only', () => {
    const lobbing = withFirst({ weapon: TEST_GRENADE_LAUNCHER.id });

    expect(contentProblems(lobbing, LIBRARY)).toEqual([
      expect.stringContaining('a grenade launcher: only a character fires grenades'),
    ]);
  });

  it('lets an enemy’s weapon have a magazine: it fires out of it, and reloads', () => {
    const weapon = TEST_CONTENT.enemies[0].weapon;
    const loaded = {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((each) =>
        each.id === weapon ? { ...each, magazine: { rounds: 30, reload: 2 } } : each,
      ),
    };

    expect(contentProblems(loaded, LIBRARY)).toEqual([]);
    // The roster gives its kind the magazine, as tuned: what it fires before it reloads.
    expect(rosterOf(loaded, defaultTuning(loaded))[0].magazine).toEqual({ rounds: 30, reload: 2 });
    expect(
      rosterOf(loaded, {
        ...defaultTuning(loaded),
        magazines: { [weapon]: { rounds: 12, reload: 1 } },
      })[0].magazine,
    ).toEqual({ rounds: 12, reload: 1 });
    // A weapon without one: none.
    expect(rosterOf(TEST_CONTENT, TEST_TUNING)[0].magazine).toBeNull();
  });

  it('lets an enemy carry her assault rifle, whole: its shots fly from it, its type aims them', () => {
    const hers = { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, TEST_ASSAULT_RIFLE] };
    const armed = {
      ...hers,
      enemies: hers.enemies.map((each) => ({ ...each, weapon: TEST_ASSAULT_RIFLE.id })),
    };

    expect(contentProblems(armed, LIBRARY)).toEqual([]);
    const [kind] = rosterOf(armed, defaultTuning(armed));
    // What its shots do, how fast it fires and what it holds are the weapon's.
    expect(kind.weapon).toEqual(TEST_ASSAULT_RIFLE.tuning);
    expect(kind.fire).toEqual(TEST_ASSAULT_RIFLE.fire);
    expect(kind.magazine).toEqual(TEST_MAGAZINE);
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

  it('wants a weapon to fire on a charge exactly when it has a salvo or a charge to charge', () => {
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
      expect.stringContaining(
        `The weapon ${TEST_RIFLE.id} fires on a charge and has neither a salvo nor a charge`,
      ),
    ]);
  });

  it('wants a charge on shots fired on a charge, never beside a salvo', () => {
    const { id } = TEST_CHARGED_RIFLE;
    const hers = { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, TEST_CHARGED_RIFLE] };
    const charged = (changes: Partial<Content['weapons'][number]>) =>
      contentProblems(
        {
          ...hers,
          weapons: hers.weapons.map((each) => (each.id === id ? { ...each, ...changes } : each)),
        },
        LIBRARY,
      );

    expect(contentProblems(hers, LIBRARY)).toEqual([]);
    expect(charged({ fire: { ...TEST_CHARGE_FIRE, mode: 'single' } })).toEqual([
      expect.stringContaining(`The weapon ${id} has a charge and fires "single"`),
    ]);
    expect(charged({ salvo: TEST_SALVO })).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`The weapon ${id} has both a salvo and a charge`),
      ]),
    );
    expect(contentProblems(withWeapon(TEST_LAUNCHER.id, { charge: TEST_CHARGE }), LIBRARY)).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`The weapon ${TEST_LAUNCHER.id} has a charge and`),
      ]),
    );
  });

  it('lets her charge a shot, and no enemy: their AI says when they fire', () => {
    const hers = { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, TEST_CHARGED_RIFLE] };

    expect(
      contentProblems(
        {
          ...hers,
          enemies: hers.enemies.map((each, index) =>
            index === 0 ? { ...each, weapon: TEST_CHARGED_RIFLE.id } : each,
          ),
        },
        LIBRARY,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining(`carries "${TEST_CHARGED_RIFLE.id}", which fires on a charge`),
      ]),
    );
  });

  it('wants a throw on a grenade held and let go of, beside no salvo nor charge', () => {
    const { id } = TEST_FRAG_GRENADE;
    const thrown = (changes: Partial<Content['weapons'][number]>) =>
      contentProblems(
        {
          ...TEST_CONTENT,
          weapons: [...TEST_CONTENT.weapons, { ...TEST_FRAG_GRENADE, ...changes }],
        },
        LIBRARY,
      );
    const says = (text: string) => expect.arrayContaining([expect.stringContaining(text)]);

    expect(thrown({})).toEqual([]);
    expect(thrown({ fire: { ...TEST_FRAG_GRENADE.fire, mode: 'single' } })).toEqual([
      expect.stringContaining(`The weapon ${id} has a throw and fires "single"`),
    ]);
    expect(thrown({ grenade: undefined })).toEqual(
      says(`The weapon ${id} has a throw and no grenade`),
    );
    expect(thrown({ salvo: { ...TEST_SALVO, count: 1 } })).toEqual(
      says(`The weapon ${id} has both a throw and a salvo`),
    );
    expect(thrown({ charge: TEST_CHARGE })).toEqual(
      says(`The weapon ${id} has both a throw and a charge`),
    );
    expect(thrown({ throw: undefined })).toEqual(
      says(`The weapon ${id} fires on a charge and has neither`),
    );
  });

  it('wants a plant pressed for, beside nothing else that bursts, and armed before it expires', () => {
    const { id } = TEST_C4;
    const planted = (changes: Partial<Content['weapons'][number]>) =>
      contentProblems(
        {
          ...TEST_SAPPER_CONTENT,
          weapons: [...TEST_CONTENT.weapons, { ...TEST_C4, ...changes }],
        },
        LIBRARY,
      );
    const says = (text: string) => expect.arrayContaining([expect.stringContaining(text)]);

    expect(planted({})).toEqual([]);
    expect(planted({ fire: { ...TEST_C4.fire, mode: 'automatic' } })).toEqual(
      says(`The weapon ${id} has a plant and fires "automatic"`),
    );
    expect(planted({ grenade: TEST_FRAG_GRENADE.grenade })).toEqual(
      says(`The weapon ${id} has both a plant and a grenade`),
    );
    expect(planted({ hitscan: { range: 9 } })).toEqual(
      says(`The weapon ${id} has a hitscan and a plant`),
    );
    expect(planted({ plant: { ...TEST_PLANT, innerRadius: TEST_PLANT.blastRadius + 1 } })).toEqual(
      says(id),
    );
    // Shrapnel may come out of it: it bursts.
    expect(planted({ shrapnel: TEST_SHRAPNEL })).toEqual([]);
    const { place, arm } = TEST_PLANT;
    expect(planted({ plant: { ...TEST_PLANT, expires: place + arm } })).toEqual(
      says('it would never go off'),
    );
    expect(planted({ plant: { ...TEST_PLANT, expires: place + arm + 1 } })).toEqual([]);
  });

  it('wants a planted charge in the hands of a character who may have one planted, and no one else’s', () => {
    const { id } = TEST_C4;
    const [soldier, ...others] = TEST_SAPPER_CONTENT.enemies;
    const [drone] = TEST_SAPPER_CONTENT.drones;
    const says = (text: string) => expect.arrayContaining([expect.stringContaining(text)]);
    const problems = (changes: Partial<Content>) =>
      contentProblems({ ...TEST_SAPPER_CONTENT, ...changes }, LIBRARY);

    expect(problems({ enemies: [{ ...soldier, weapon: id }, ...others] })).toEqual(
      says(`carries "${id}", which is planted`),
    );
    expect(problems({ drones: [{ ...drone, weapons: [id] }] })).toEqual(says('which is planted'));
    expect(
      problems({
        characters: [
          TEST_CONTENT.characters[0],
          { ...TEST_SAPPER, carries: { ...TEST_SAPPER.carries, charges: 0 } },
        ],
      }),
    ).toEqual([expect.stringContaining(`may have no charge planted`)]);
  });

  it('wants shrapnel out of a blast, and on no enemy’s nor drone’s weapon', () => {
    expect(contentProblems(withWeapon(TEST_GUN.id, { shrapnel: TEST_SHRAPNEL }), LIBRARY)).toEqual([
      expect.stringContaining(`The weapon ${TEST_GUN.id} has shrapnel and no blast`),
    ]);
    expect(
      contentProblems(withWeapon(TEST_GRENADE_LAUNCHER.id, { shrapnel: TEST_SHRAPNEL }), LIBRARY),
    ).toEqual([]);

    const content = { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, TEST_FRAG_GRENADE] };
    const [soldier, ...others] = content.enemies;
    const [drone] = content.drones;
    const { id } = TEST_FRAG_GRENADE;
    expect(
      contentProblems({ ...content, enemies: [{ ...soldier, weapon: id }, ...others] }, LIBRARY),
    ).toEqual(expect.arrayContaining([expect.stringContaining('which throws shrapnel')]));
    expect(contentProblems({ ...content, drones: [{ ...drone, weapons: [id] }] }, LIBRARY)).toEqual(
      expect.arrayContaining([expect.stringContaining('a grenade launcher')]),
    );
    expect(TEST_THROW.cook).toBe(false);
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

  it('lets her gun hit at once, and an enemy carry it: in its hands its shots fly', () => {
    const hers = {
      ...TEST_CONTENT,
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
    ).toEqual([]);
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

  it('lets her gun handle, and an enemy carry it: its type aims and spreads its own shots', () => {
    const hers = {
      ...TEST_CONTENT,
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
    ).toEqual([]);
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

  it('lets her carry any weapon of her arsenal on any key, whatever it fires', () => {
    // Her laser on key 1 and her grenade launcher on 2, or her launcher alone: each is whole.
    const laserFirst = her({
      loadout: { ...HER.loadout, weapons: [TEST_LASER.id, TEST_GRENADE_LAUNCHER.id] },
    });
    const launcherAlone = her({ loadout: { ...HER.loadout, weapons: [TEST_LAUNCHER.id] } });

    expect(contentProblems(laserFirst, LIBRARY)).toEqual([]);
    expect(contentProblems(launcherAlone, LIBRARY)).toEqual([]);
  });

  it('gives her one beam at most, and never one to an enemy', () => {
    const second = { ...TEST_LASER, id: 'second-laser' };
    const twoBeams = {
      ...TEST_CONTENT,
      weapons: [...TEST_CONTENT.weapons, second],
      characters: [
        {
          ...HER,
          arsenal: [...HER.arsenal, second.id],
          loadout: { ...HER.loadout, weapons: [TEST_LASER.id, second.id] },
        },
      ],
    };

    expect(contentProblems(twoBeams, LIBRARY)).toEqual([
      expect.stringContaining(
        `carries 2 weapons that fire a beam (${TEST_LASER.id}, ${second.id})`,
      ),
    ]);
    // In her arsenal, picked into one loadout at a time, the two are whole.
    expect(
      contentProblems(
        {
          ...twoBeams,
          characters: twoBeams.characters.map((each) => ({ ...each, loadout: HER.loadout })),
        },
        LIBRARY,
      ),
    ).toEqual([]);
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
