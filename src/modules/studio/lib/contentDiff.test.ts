import { describe, expect, it } from 'vitest';
import { defaultTuning } from '@/modules/game/lib/content';
import {
  TEST_CANNON,
  TEST_CONTENT,
  TEST_DRONE,
  TEST_GRENADE_LAUNCHER,
  TEST_GUN,
  TEST_HANDLING,
  TEST_HANDLING_GUN,
  TEST_HEAT,
  TEST_HITSCAN_GUN,
  TEST_HOT_LASER,
  TEST_LASER,
  TEST_LEVEL_DEFINITION,
  TEST_RESERVE,
  TEST_SALVO,
  TEST_SALVO_LAUNCHER,
  TEST_SWITCH,
  TEST_SWITCHING_CONTENT,
} from '@/modules/game/lib/fixtures';
import { type Look, type LookDefinition, LOOK_BEFORE } from '@/modules/game/lib/look';
import type { Tuning } from '@/modules/game/lib/tuning';
import { contentChanges, lookChanges, tunedContent } from '@/modules/studio/lib/contentDiff';

const TUNING = defaultTuning(TEST_CONTENT);
const [FIRST, SECOND, THIRD] = TEST_CONTENT.enemies;
const [HER] = TEST_CONTENT.characters;
/** `TUNING` with her running at `speed`. */
const running = (speed: number): Tuning => ({
  ...TUNING,
  characters: { ...TUNING.characters, [HER.id]: { ...TUNING.characters[HER.id], speed } },
});

describe('tunedContent', () => {
  it('gives the content back as it is with its own defaults', () => {
    expect(tunedContent(TEST_CONTENT, TUNING)).toEqual(TEST_CONTENT);
  });

  it('puts each group of settings in its own definition, an enemy’s sounds included', () => {
    const tuning: Tuning = {
      ...running(9),
      enemySounds: {
        ...TUNING.enemySounds,
        [SECOND.id]: { ...TUNING.enemySounds[SECOND.id], behaviours: [] },
      },
    };
    const tuned = tunedContent(TEST_CONTENT, tuning);

    expect(tuned.characters[0].tuning.speed).toBe(9);
    expect(tuned.enemies[1].sounds.behaviours).toEqual([]);
    expect(tuned.enemies[0]).toEqual(FIRST);
  });
});

describe('lookChanges', () => {
  const LOOK: Look = {
    ...LOOK_BEFORE,
    curve: 'soft',
    exposure: 1,
    environment: 0.5,
    sky: 0.5,
    sun: 2,
  };
  const FILE: LookDefinition = { notes: 'Why the look is as it is.', look: LOOK };

  it('finds nothing to change while the look is the file’s, in whatever object', () => {
    expect(lookChanges(FILE, LOOK)).toEqual([]);
    expect(lookChanges(FILE, { ...LOOK })).toEqual([]);
  });

  it('gives the file with the look as it now is, its notes kept', () => {
    const brighter = { ...LOOK, exposure: 1.25 };

    expect(lookChanges(FILE, brighter)).toEqual([
      { kind: 'look', definition: { notes: FILE.notes, look: brighter } },
    ]);
    expect(lookChanges(FILE, { ...LOOK, curve: 'aces' })).toHaveLength(1);
    expect(lookChanges(FILE, LOOK_BEFORE)).toEqual([
      { kind: 'look', definition: { notes: FILE.notes, look: LOOK_BEFORE } },
    ]);
  });

  it('takes a slider’s arithmetic noise for no change', () => {
    expect(lookChanges(FILE, { ...LOOK, environment: LOOK.environment + 1e-15 })).toEqual([]);
  });
});

describe('contentChanges', () => {
  it('finds nothing to change while the settings are the project’s', () => {
    expect(contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, TUNING))).toEqual([]);
  });

  it('gives the one definition a setting changed, as it now is', () => {
    const tuning: Tuning = {
      ...TUNING,
      enemies: { ...TUNING.enemies, [THIRD.id]: { ...TUNING.enemies[THIRD.id], sightRange: 12 } },
    };
    const changes = contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, tuning));

    expect(changes).toEqual([
      { kind: 'enemies', id: THIRD.id, definition: { ...THIRD, tuning: tuning.enemies[THIRD.id] } },
    ]);
  });

  it('gives only the character tuned, by id, when there are two', () => {
    const other = { ...HER, id: 'other', label: 'Other', order: 2 };
    const content = { ...TEST_CONTENT, characters: [HER, other] };
    const base = defaultTuning(content);
    const tuning: Tuning = {
      ...base,
      characters: { ...base.characters, other: { ...base.characters.other, speed: 9 } },
    };

    expect(contentChanges(content, tunedContent(content, tuning))).toEqual([
      {
        kind: 'characters',
        id: 'other',
        definition: { ...other, tuning: { ...other.tuning, speed: 9 } },
      },
    ]);
  });

  it('gives a weapon whose shots were tuned, in its own file, its carriers untouched', () => {
    const tuning: Tuning = {
      ...TUNING,
      weapons: { ...TUNING.weapons, [TEST_CANNON.id]: { ...TEST_CANNON.tuning, speed: 30 } },
    };
    const changes = contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, tuning));

    expect(changes).toEqual([
      {
        kind: 'weapons',
        id: TEST_CANNON.id,
        definition: { ...TEST_CANNON, tuning: { ...TEST_CANNON.tuning, speed: 30 } },
      },
    ]);
  });

  it('gives a weapon whose fire rate was tuned, its mode as its file has it', () => {
    const tuning: Tuning = {
      ...TUNING,
      fires: { ...TUNING.fires, [TEST_CANNON.id]: { rate: 30 } },
    };
    const changes = contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, tuning));

    // Before phase 2 of the weapon spec the rate was played and never exported: no change.
    expect(changes).toEqual([
      {
        kind: 'weapons',
        id: TEST_CANNON.id,
        definition: { ...TEST_CANNON, fire: { mode: TEST_CANNON.fire.mode, rate: 30 } },
      },
    ]);
  });

  it('gives the grenade launcher with its magazine, its recoil and its grenades as tuned, in its own file', () => {
    const id = TEST_GRENADE_LAUNCHER.id;
    const tuning: Tuning = {
      ...TUNING,
      magazines: { ...TUNING.magazines, [id]: { ...TUNING.magazines[id], rounds: 8 } },
      recoils: { ...TUNING.recoils, [id]: { ...TUNING.recoils[id], view: 3 } },
      grenades: { ...TUNING.grenades, [id]: { ...TUNING.grenades[id], fuse: 2, blastRadius: 5 } },
    };
    const changes = contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, tuning));

    expect(changes).toEqual([
      {
        kind: 'weapons',
        id,
        definition: {
          ...TEST_GRENADE_LAUNCHER,
          magazine: { ...TEST_GRENADE_LAUNCHER.magazine, rounds: 8 },
          recoil: { ...TEST_GRENADE_LAUNCHER.recoil, view: 3 },
          // What the editor has no row for (how it goes off, the ball) stays the file's.
          grenade: { ...TEST_GRENADE_LAUNCHER.grenade, fuse: 2, blastRadius: 5 },
        },
      },
    ]);
  });

  it('gives her laser its heat as tuned, and a magazine its spare rounds as its file has them', () => {
    const laser = TEST_LASER.id;
    const lobber = TEST_GRENADE_LAUNCHER.id;
    const content = {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((each) =>
        each.id === laser
          ? TEST_HOT_LASER
          : each.id === lobber
            ? { ...each, magazine: TEST_RESERVE }
            : each,
      ),
    };
    const tuning: Tuning = {
      ...TUNING,
      heats: { [laser]: { ...TEST_HEAT, cool: 2 } },
      magazines: { ...TUNING.magazines, [lobber]: { rounds: 8, reload: TEST_RESERVE.reload } },
    };

    expect(contentChanges(content, tunedContent(content, tuning))).toEqual([
      {
        kind: 'weapons',
        id: lobber,
        definition: { ...TEST_GRENADE_LAUNCHER, magazine: { ...TEST_RESERVE, rounds: 8 } },
      },
      {
        kind: 'weapons',
        id: laser,
        definition: { ...TEST_HOT_LASER, heat: { ...TEST_HEAT, cool: 2 } },
      },
    ]);
  });

  it('gives a hitscan gun its range as tuned, and none to a gun whose shots fly', () => {
    const content = {
      ...TEST_CONTENT,
      weapons: [...TEST_CONTENT.weapons, TEST_HITSCAN_GUN],
    };
    const hitscans = { [TEST_HITSCAN_GUN.id]: { range: 55 }, [TEST_GUN.id]: { range: 55 } };

    expect(contentChanges(content, tunedContent(content, { ...TUNING, hitscans }))).toEqual([
      {
        kind: 'weapons',
        id: TEST_HITSCAN_GUN.id,
        definition: { ...TEST_HITSCAN_GUN, hitscan: { range: 55 } },
      },
    ]);
  });

  it('gives a gun its handling and a weapon its aim as tuned, and none to one without', () => {
    const content = {
      ...TEST_CONTENT,
      weapons: [...TEST_CONTENT.weapons, { ...TEST_HANDLING_GUN, aim: { speed: 1 } }],
    };
    const handlings = {
      [TEST_HANDLING_GUN.id]: { ...TEST_HANDLING, spread: 2 },
      [TEST_GUN.id]: { ...TEST_HANDLING, spread: 2 },
    };
    const aims = { [TEST_HANDLING_GUN.id]: { speed: 0.5 }, [TEST_GUN.id]: { speed: 0.5 } };

    expect(contentChanges(content, tunedContent(content, { ...TUNING, handlings, aims }))).toEqual([
      {
        kind: 'weapons',
        id: TEST_HANDLING_GUN.id,
        definition: {
          ...TEST_HANDLING_GUN,
          handling: { ...TEST_HANDLING, spread: 2 },
          aim: { speed: 0.5 },
        },
      },
    ]);
  });

  it('gives a weapon its switch as tuned, and none to one without', () => {
    const content = TEST_SWITCHING_CONTENT;
    const switches = {
      [TEST_GUN.id]: { ...TEST_SWITCH, equip: 8 },
      // Her rifle has none: a switch tuned for it is written nowhere.
      [TEST_CANNON.id]: TEST_SWITCH,
    };
    const gun = content.weapons.find(({ id }) => id === TEST_GUN.id)!;

    expect(contentChanges(content, tunedContent(content, { ...TUNING, switches }))).toEqual([
      {
        kind: 'weapons',
        id: TEST_GUN.id,
        definition: { ...gun, switch: { ...TEST_SWITCH, equip: 8 } },
      },
    ]);
  });

  it('gives a launcher its salvo as tuned, and none to one without', () => {
    const id = TEST_SALVO_LAUNCHER.id;
    const content = {
      ...TEST_CONTENT,
      weapons: TEST_CONTENT.weapons.map((each) => (each.id === id ? TEST_SALVO_LAUNCHER : each)),
    };
    const salvos = { [id]: { ...TEST_SALVO, count: 2 } };

    expect(contentChanges(content, tunedContent(content, { ...TUNING, salvos }))).toEqual([
      {
        kind: 'weapons',
        id,
        definition: { ...TEST_SALVO_LAUNCHER, salvo: { ...TEST_SALVO, count: 2 } },
      },
    ]);
    // The launcher that charges none is left as its file has it.
    expect(contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, { ...TUNING, salvos }))).toEqual(
      [],
    );
  });

  it('gives the characters, the squad, each type of drone, the enemies and the weapons, in the editor’s order', () => {
    const tuning: Tuning = {
      ...running(9),
      squad: { ...TUNING.squad, volleyGap: 1 },
      drones: { [TEST_DRONE.id]: { ...TEST_DRONE.tuning, range: 20 } },
      enemies: { ...TUNING.enemies, [FIRST.id]: { ...TUNING.enemies[FIRST.id], share: 0 } },
      weapons: { ...TUNING.weapons, [TEST_CANNON.id]: { ...TEST_CANNON.tuning, damage: 0 } },
    };

    expect(
      contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, tuning)).map(({ kind }) => kind),
    ).toEqual(['characters', 'squad', 'drones', 'enemies', 'weapons']);
  });

  it('gives the camera when it is set up another way, after the squad', () => {
    const camera = {
      ...TEST_CONTENT.camera,
      settings: { ...TEST_CONTENT.camera.settings, distance: 5 },
    };
    const after = {
      ...tunedContent(TEST_CONTENT, { ...TUNING, squad: { ...TUNING.squad, volleyGap: 1 } }),
      camera,
    };

    expect(contentChanges(TEST_CONTENT, after)).toEqual([
      { kind: 'squad', definition: after.squad },
      { kind: 'camera', definition: camera },
    ]);
    // The same settings in another object are no change.
    expect(
      contentChanges(TEST_CONTENT, {
        ...TEST_CONTENT,
        camera: { ...TEST_CONTENT.camera, settings: { ...TEST_CONTENT.camera.settings } },
      }),
    ).toEqual([]);
  });

  it('gives a type of drone tuned another way, by its id, with its new settings', () => {
    const tuning: Tuning = {
      ...TUNING,
      drones: { [TEST_DRONE.id]: { ...TEST_DRONE.tuning, orbitSize: 1.5 } },
    };

    expect(contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, tuning))).toEqual([
      {
        kind: 'drones',
        id: TEST_DRONE.id,
        definition: { ...TEST_DRONE, tuning: tuning.drones[TEST_DRONE.id] },
      },
    ]);
  });

  it('takes a slider’s arithmetic noise for no change', () => {
    const tuning = running(TUNING.characters[HER.id].speed + 1e-15);

    expect(contentChanges(TEST_CONTENT, tunedContent(TEST_CONTENT, tuning))).toEqual([]);
  });

  it('gives a level moved or drawn anew, after the rest: a new level is a new file', () => {
    const moved = { ...TEST_LEVEL_DEFINITION, spawn: { x: 1, y: 0, z: 6 } };
    const drawn = { ...TEST_LEVEL_DEFINITION, id: 'drawn', name: 'Drawn' };
    const after = {
      ...tunedContent(TEST_CONTENT, running(9)),
      levels: [moved, drawn],
    };

    expect(contentChanges(TEST_CONTENT, after)).toEqual([
      { kind: 'characters', id: HER.id, definition: after.characters[0] },
      { kind: 'levels', id: TEST_LEVEL_DEFINITION.id, definition: moved },
      { kind: 'levels', id: 'drawn', definition: drawn },
    ]);
  });
});
