import { describe, expect, it } from 'vitest';
import camera from '@/modules/game/content/camera.json';
import moltar from '@/modules/game/content/characters/moltar.json';
import player from '@/modules/game/content/characters/player.json';
import interceptor from '@/modules/game/content/drones/interceptor.json';
import medic from '@/modules/game/content/drones/medic.json';
import sentinel from '@/modules/game/content/drones/sentinel.json';
import runner from '@/modules/game/content/enemies/runner.json';
import soldier from '@/modules/game/content/enemies/soldier.json';
import sounds from '@/modules/game/content/sounds.json';
import squad from '@/modules/game/content/squad.json';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import {
  type ContentFiles,
  droneDefinitionSchema,
  grenadeSchema,
  launcherSchema,
  readContent,
} from '@/modules/game/infra/content.schema';
import { SOUND_FILES } from '@/modules/game/infra/soundFiles';
import { tuningSchema } from '@/modules/game/infra/tuning.schema';
import { CAMERA_FIELDS } from '@/modules/game/lib/camera';
import { contentProblems, defaultTuning, type WeaponDefinition } from '@/modules/game/lib/content';
import {
  TEST_ASSAULT_RIFLE,
  TEST_DRONE,
  TEST_GRENADES,
  TEST_HOT_LASER,
  TEST_LAUNCHER,
  TEST_INTERCEPTOR,
  TEST_MEDIC,
  TEST_ROCKETS,
  TEST_SWITCH,
} from '@/modules/game/lib/fixtures';
import { TUNING_FIELDS } from '@/modules/game/lib/tuning';
import { HOLD_FIELDS, WEAPON_FIELDS } from '@/modules/game/lib/weapon';

/** Definitions as the files of a folder where each is named for its id: `levels/yard.json`. */
function byId(folder: string, definitions: readonly Named[]): Record<string, unknown> {
  return Object.fromEntries(definitions.map((each) => [`${folder}/${each.id}.json`, each]));
}

/** A definition with an id. */
interface Named {
  id: string;
}

/** The shipped files with `definition` as her file, `characters/player.json`, the only one. */
function withHer(definition: unknown): ContentFiles {
  return files({ characters: { 'characters/player.json': definition } });
}

/** The shipped files, as the registry finds them, with `changes` made. */
function files(changes: Partial<ContentFiles> = {}): ContentFiles {
  return {
    enemies: { 'enemies/soldier.json': soldier, 'enemies/runner.json': runner },
    characters: { 'characters/player.json': player, 'characters/moltar.json': moltar },
    drones: {
      'drones/sentinel.json': sentinel,
      'drones/medic.json': medic,
      'drones/interceptor.json': interceptor,
    },
    squad,
    camera,
    sounds,
    weapons: byId('weapons', CONTENT.weapons),
    props: byId('props', CONTENT.props),
    levels: byId('levels', CONTENT.levels),
    ...changes,
  };
}

describe('the shipped content', () => {
  it('parses, every file of it', () => {
    expect(() => readContent(files())).not.toThrow();
    expect(CONTENT.enemies.length).toBeGreaterThan(0);
  });

  it('has nothing wrong with it the schema cannot see', () => {
    expect(contentProblems(CONTENT, Object.keys(SOUND_FILES))).toEqual([]);
  });

  it('reads every character’s file, Moltar’s after Alice’s, and finds nothing wrong with his', () => {
    const read = readContent(files());

    // These files are every character there is: what the game reads, read here too.
    expect(read.characters).toEqual(CONTENT.characters);
    expect(read.characters.map(({ id }) => id)).toEqual([player.id, moltar.id]);
    expect(contentProblems(read, Object.keys(SOUND_FILES))).toEqual([]);
  });

  it('gives a tuning the editor accepts', () => {
    expect(DEFAULT_TUNING).toEqual(defaultTuning(CONTENT));
    expect(tuningSchema.parse(DEFAULT_TUNING)).toEqual(DEFAULT_TUNING);
  });

  it('puts the types of enemy in their order, whatever their files are called', () => {
    const orders = CONTENT.enemies.map((type) => type.order);

    expect(orders).toEqual([...orders].sort((a, b) => a - b));
    expect(new Set(CONTENT.enemies.map((type) => type.id)).size).toBe(CONTENT.enemies.length);
  });
});

describe('readContent', () => {
  it('takes a new type of enemy from a file alone', () => {
    const brute = { ...soldier, id: 'brute', label: 'Brute', order: 3 };
    const content = readContent(
      files({ enemies: { ...files().enemies, 'enemies/brute.json': brute } }),
    );

    expect(content.enemies.map((type) => type.id)).toEqual(['enemyType1', 'enemyType2', 'brute']);
    expect(defaultTuning(content).enemies.brute).toEqual(soldier.tuning);
  });

  it('sorts the types by their order, not by their files', () => {
    const first = { ...runner, order: 0 };
    const content = readContent(files({ enemies: { 'a.json': soldier, 'z.json': first } }));

    expect(content.enemies.map((type) => type.id)).toEqual(['enemyType2', 'enemyType1']);
  });

  it('refuses two types with one id, or one place', () => {
    const twin = { ...soldier, order: 3 };
    const sharing = { ...soldier, id: 'brute' };

    expect(() => readContent(files({ enemies: { 'a.json': soldier, 'b.json': twin } }))).toThrow(
      /id "enemyType1"/,
    );
    expect(() => readContent(files({ enemies: { 'a.json': soldier, 'b.json': sharing } }))).toThrow(
      /order 1/,
    );
  });

  it.each(CAMERA_FIELDS.map((row) => [row.key, row] as const))(
    'takes the camera’s %s at both ends of its row, and refuses it beyond, naming its file',
    (key, { min, max, step }) => {
      const set = (value: number) =>
        files({ camera: { ...camera, settings: { ...camera.settings, [key]: value } } });

      expect(readContent(set(min)).camera.settings[key]).toBe(min);
      expect(readContent(set(max)).camera.settings[key]).toBe(max);
      expect(() => readContent(set(max + step))).toThrow(
        new RegExp(`camera\\.json[\\s\\S]*${key}`),
      );
      expect(() => readContent(set(min - step))).toThrow(/camera\.json/);
    },
  );

  it('refuses a camera with a setting missing, or one it does not have', () => {
    const { trail: _trail, ...short } = camera.settings;

    expect(() => readContent(files({ camera: { ...camera, settings: short } }))).toThrow(
      /camera\.json[\s\S]*trail/,
    );
    expect(() =>
      readContent(files({ camera: { ...camera, settings: { ...camera.settings, roll: 3 } } })),
    ).toThrow(/camera\.json[\s\S]*roll/);
  });

  it('names the file and the setting that is wrong', () => {
    const fast = { ...soldier, tuning: { ...soldier.tuning, chaseSpeed: 99 } };
    const { sightRange: _range, ...tuning } = soldier.tuning;
    const missing = { ...soldier, tuning };

    expect(() => readContent(files({ enemies: { 'enemies/fast.json': fast } }))).toThrow(
      /enemies\/fast\.json[\s\S]*chaseSpeed/,
    );
    expect(() => readContent(files({ enemies: { 'enemies/missing.json': missing } }))).toThrow(
      /sightRange/,
    );
  });

  it('refuses what is not a definition: a stray key, a colour that is not one, a missing sound', () => {
    const stray = { ...soldier, speed: 3 };
    const colour = { ...soldier, standIn: { ...soldier.standIn, body: 'red' } };
    const { jump: _jump, ...named } = sounds.named;

    expect(() => readContent(files({ enemies: { 'stray.json': stray } }))).toThrow(/speed/);
    expect(() => readContent(files({ enemies: { 'colour.json': colour } }))).toThrow(/#rrggbb/);
    expect(() => readContent(files({ sounds: { ...sounds, named } }))).toThrow(
      /sounds\.json[\s\S]*jump/,
    );
  });

  it('takes a level from a file named for its id, and refuses one named otherwise', () => {
    const [level] = CONTENT.levels;
    const other = { ...level, id: 'other', name: 'Another' };

    expect(
      readContent(files({ levels: { ...files().levels, 'levels/other.json': other } })).levels.map(
        ({ id }) => id,
      ),
    ).toContain('other');
    expect(() => readContent(files({ levels: { 'levels/misnamed.json': other } }))).toThrow(
      /levels\/misnamed\.json holds the level "other"/,
    );
  });

  it('refuses a level with a block of no kind, or of no size, or its spawn off the floor', () => {
    const [level] = CONTENT.levels;
    const [first] = level.blocks;
    const at = (change: Record<string, unknown>) =>
      files({ levels: { [`levels/${level.id}.json`]: { ...level, ...change } } });

    expect(() => readContent(at({ blocks: [{ ...first, kind: 'tower' }] }))).toThrow(/kind/);
    expect(() => readContent(at({ blocks: [{ ...first, max: first.min }] }))).toThrow(/max past/);
    expect(() => readContent(at({ spawn: { x: level.halfExtent + 1, y: 0, z: 0 } }))).toThrow(
      /spawn/,
    );
  });
});

describe('the characters', () => {
  /** Her file copied as another character's, `id` at `order`. */
  const another = (id: string, order: number) => ({ ...player, id, label: id, order });

  it('are every file of content/characters/, first by order, whatever the files’ order', () => {
    const read = readContent(
      files({
        characters: {
          'characters/moltar.json': another('moltar', 2),
          'characters/player.json': player,
        },
      }),
    );

    expect(read.characters.map(({ id }) => id)).toEqual([player.id, 'moltar']);
    expect(defaultTuning(read).characters.moltar).toEqual(player.tuning);
  });

  it('are one at least', () => {
    expect(() => readContent(files({ characters: {} }))).toThrow(
      'There is no character: content/characters/ needs at least one definition.',
    );
  });

  it('each have an id and an order of their own', () => {
    const twice = (second: unknown) =>
      files({
        characters: { 'characters/player.json': player, 'characters/other.json': second },
      });

    expect(() => readContent(twice(another(player.id, 2)))).toThrow(
      `Two characters have the id "${player.id}": each needs its own.`,
    );
    expect(() => readContent(twice(another('other', player.order)))).toThrow(
      `Two characters have the order ${player.order}: each needs its own place.`,
    );
  });

  it('have a name, and no specials yet: the list is there, and empty', () => {
    const { label: _label, ...unnamed } = player;
    const { specials: _specials, ...without } = player;

    expect(player.label).toBe('Alice');
    expect(readContent(files()).characters[0].specials).toEqual([]);
    expect(() => readContent(withHer(unnamed))).toThrow(/characters\/player\.json.*label/s);
    expect(() => readContent(withHer(without))).toThrow(/characters\/player\.json.*specials/s);
    expect(() => readContent(withHer({ ...player, specials: ['dash'] }))).toThrow(
      /There are no specials yet/,
    );
  });
});

describe('the types of drone', () => {
  /** The Sentinel's file copied as another type's, `id` at `order`. */
  const another = (id: string, order: number) => ({ ...sentinel, id, label: id, order });

  it('are every file of content/drones/, first by order, whatever the files’ order', () => {
    const read = readContent(
      files({
        drones: { 'drones/scout.json': another('scout', 0), 'drones/sentinel.json': sentinel },
      }),
    );

    expect(read.drones.map(({ id }) => id)).toEqual(['scout', sentinel.id]);
    expect(defaultTuning(read).drones.scout).toEqual(sentinel.tuning);
  });

  it('are one at least', () => {
    expect(() => readContent(files({ drones: {} }))).toThrow(
      'There is no type of drone: content/drones/ needs at least one definition.',
    );
  });

  it('each have a file named for their id, and a place of their own', () => {
    expect(() =>
      readContent(files({ drones: { 'drones/misnamed.json': another('other', 2) } })),
    ).toThrow(/drones\/misnamed\.json holds the drone "other"/);
    expect(() =>
      readContent(
        files({
          drones: {
            'drones/sentinel.json': sentinel,
            'drones/other.json': another('other', sentinel.order),
          },
        }),
      ),
    ).toThrow(`Two types of drone have the order ${sentinel.order}: each needs its own place.`);
  });

  it('refuses a capability of a kind it has no rule for, or with more than its kind', () => {
    const withSentinel = (changes: object) =>
      readContent(files({ drones: { 'drones/sentinel.json': { ...sentinel, ...changes } } }));

    expect(() => withSentinel({ movement: { kind: 'hover' } })).toThrow(
      /drones\/sentinel\.json.*movement/s,
    );
    expect(() => withSentinel({ targeting: { kind: 'everyone' } })).toThrow(/targeting/);
    expect(() => withSentinel({ abilities: [{ kind: 'lift' }, { kind: 'shield' }] })).toThrow(
      /abilities/,
    );
    expect(() => withSentinel({ movement: { kind: 'orbit', speed: 2 } })).toThrow(/movement/);
    expect(() => withSentinel({ abilities: { kind: 'lift' } })).toThrow(/abilities/);
  });

  it('refuses a type with a capability missing, and takes one with no ability', () => {
    const { movement, targeting, abilities, ...bare } = sentinel;
    const withSentinel = (data: object) =>
      readContent(files({ drones: { 'drones/sentinel.json': data } }));

    expect(() => withSentinel({ ...bare, targeting, abilities })).toThrow(/movement/);
    expect(() => withSentinel({ ...bare, movement, abilities })).toThrow(/targeting/);
    expect(() => withSentinel({ ...bare, movement, targeting })).toThrow(/abilities/);
    expect(() => withSentinel({ ...sentinel, movement: {} })).toThrow(/movement/);
    expect(withSentinel({ ...sentinel, abilities: [] }).drones[0].abilities).toEqual([]);
  });

  it('takes the test drone, capabilities, weapon and all', () => {
    expect(droneDefinitionSchema.parse(TEST_DRONE)).toEqual(TEST_DRONE);
  });

  it('takes a type that follows her, aims at nothing and repairs her: the test Medic', () => {
    expect(droneDefinitionSchema.parse(TEST_MEDIC)).toEqual(TEST_MEDIC);
  });

  it('reads the Medic’s own file, which passes every check', () => {
    const read = readContent(files());
    const file = read.drones.find(({ id }) => id === medic.id);

    expect(read.drones.map(({ id }) => id)).toEqual([sentinel.id, medic.id, interceptor.id]);
    expect(file).toMatchObject({
      movement: { kind: 'follow' },
      targeting: { kind: 'none' },
      interceptors: [],
      abilities: [{ kind: 'repair' }],
      weapons: [],
    });
    expect(contentProblems(read, Object.keys(SOUND_FILES))).toEqual([]);
  });

  it('takes a type that stops what is fired at her, with both interceptors: the test Interceptor', () => {
    expect(droneDefinitionSchema.parse(TEST_INTERCEPTOR)).toEqual(TEST_INTERCEPTOR);
  });

  it('reads the Interceptor’s own file: a lap, no target, no weapon, a slot for bullets and one for projectiles', () => {
    const file = readContent(files()).drones.find(({ id }) => id === interceptor.id);

    expect(file).toMatchObject({
      role: 'defense',
      movement: { kind: 'orbit' },
      targeting: { kind: 'none' },
      interceptors: [{ kind: 'bullets' }, { kind: 'projectiles' }],
      abilities: [],
      weapons: [],
    });
    // Twenty of thirty bolts, and a rocket or two: what was asked of it.
    expect(file?.tuning).toMatchObject({ bulletAmmo: 20, projectileAmmo: 2 });
  });

  it('wants every type to say what it stops, none or more, one of a kind at most, each a kind it has a rule for', () => {
    const withInterceptor = (changes: object) =>
      readContent(
        files({
          drones: {
            'drones/sentinel.json': sentinel,
            'drones/interceptor.json': { ...interceptor, ...changes },
          },
        }),
      );
    const { interceptors: _interceptors, ...bare } = sentinel;

    expect(sentinel.interceptors).toEqual([]);
    expect(medic.interceptors).toEqual([]);
    expect(() => readContent(files({ drones: { 'drones/sentinel.json': bare } }))).toThrow(
      /drones\/sentinel\.json.*interceptors/s,
    );
    // The first slot alone: it stops bullets and nothing else.
    expect(withInterceptor({ interceptors: [{ kind: 'bullets' }] }).drones[1].interceptors).toEqual(
      [{ kind: 'bullets' }],
    );
    expect(() =>
      withInterceptor({ interceptors: [{ kind: 'bullets' }, { kind: 'bullets' }] }),
    ).toThrow(/drones\/interceptor\.json.*A drone has one interceptor of a kind at most/s);
    expect(() => withInterceptor({ interceptors: [{ kind: 'lasers' }] })).toThrow(/interceptors/);
    expect(() => withInterceptor({ interceptors: [{ kind: 'bullets', ammo: 20 }] })).toThrow(
      /interceptors/,
    );
  });

  it('wants every type’s file to give the interceptors’ settings, the Sentinel’s and the Medic’s ammo 0', () => {
    const { bulletAmmo: _ammo, ...tuning } = sentinel.tuning;

    expect(sentinel.tuning).toMatchObject({ bulletAmmo: 0, projectileAmmo: 0 });
    expect(medic.tuning).toMatchObject({ bulletAmmo: 0, projectileAmmo: 0 });
    expect(() =>
      readContent(files({ drones: { 'drones/sentinel.json': { ...sentinel, tuning } } })),
    ).toThrow(/drones\/sentinel\.json.*bulletAmmo/s);
  });

  it('refuses follow, none or repair with more than their kind, and a kind it has no rule for', () => {
    const withMedic = (changes: object) =>
      readContent(
        files({
          drones: {
            'drones/sentinel.json': sentinel,
            'drones/medic.json': { ...medic, ...changes },
          },
        }),
      );

    expect(() => withMedic({ movement: { kind: 'follow', spot: 1 } })).toThrow(
      /drones\/medic\.json.*movement/s,
    );
    expect(() => withMedic({ targeting: { kind: 'none', range: 3 } })).toThrow(/targeting/);
    expect(() => withMedic({ abilities: [{ kind: 'repair', rate: 4 }] })).toThrow(/abilities/);
    expect(() => withMedic({ abilities: [{ kind: 'revive' }] })).toThrow(/abilities/);
    expect(() => withMedic({ movement: { kind: 'lead' } })).toThrow(/movement/);
  });

  it('wants a look for every type with a repairing colour, though a Sentinel never shows it', () => {
    const { repairing: _repairing, ...look } = sentinel.look;

    expect(() =>
      readContent(files({ drones: { 'drones/sentinel.json': { ...sentinel, look } } })),
    ).toThrow(/drones\/sentinel\.json.*repairing/s);
  });

  it('wants every type’s file to give a repair rate and range, the Sentinel’s rate 0', () => {
    const { repairRate: _rate, ...tuning } = sentinel.tuning;

    expect(sentinel.tuning.repairRate).toBe(0);
    expect(() =>
      readContent(files({ drones: { 'drones/sentinel.json': { ...sentinel, tuning } } })),
    ).toThrow(/drones\/sentinel\.json.*repairRate/s);
  });

  it('carries a weapon of content/weapons/ by its id, one at most, or none', () => {
    const withSentinel = (weapons: unknown) =>
      readContent(files({ drones: { 'drones/sentinel.json': { ...sentinel, weapons } } }));

    expect(sentinel.weapons).toEqual(['drone-gun']);
    expect(withSentinel([]).drones[0].weapons).toEqual([]);
    expect(() => withSentinel(['bow'])).toThrow(
      /drones\/sentinel\.json carries the weapon "bow", which is not in content\/weapons\//,
    );
    expect(() => withSentinel(['drone-gun', 'compact-gun'])).toThrow(
      /drones\/sentinel\.json.*A drone carries one weapon at most/s,
    );
    const { weapons: _weapons, ...unarmed } = sentinel;
    expect(() => readContent(files({ drones: { 'drones/sentinel.json': unarmed } }))).toThrow(
      /weapons/,
    );
  });

  it('refuses a role it does not know, and a squad with a setting missing', () => {
    expect(() =>
      readContent(files({ drones: { 'drones/sentinel.json': { ...sentinel, role: 'tank' } } })),
    ).toThrow(/drones\/sentinel\.json/);
    expect(() => readContent(files({ squad: { ...squad, tuning: { count: 4 } } }))).toThrow(
      /squad\.json/,
    );
  });
});

describe('holds and weapons', () => {
  // The rows the workbench draws its sliders from: the files are held to the same ranges.
  it.each(HOLD_FIELDS)('hold the hold’s $key to its row', ({ key, min, max, step }) => {
    const at = (value: number) => withHer({ ...player, hold: { ...player.hold, [key]: value } });

    expect(() => readContent(at(min))).not.toThrow();
    expect(() => readContent(at(max))).not.toThrow();
    expect(() => readContent(at(max + step))).toThrow(/hold/);
  });

  it.each(WEAPON_FIELDS)('hold the weapon’s $key to its row', ({ key, max, min, step }) => {
    const [weapon] = CONTENT.weapons;
    // Its bulk is a part of its look; its grip, support and muzzle are its points.
    const part = key === 'bulk' ? 'look' : 'points';
    const at = (value: number) =>
      files({
        weapons: {
          ...files().weapons,
          [`weapons/${weapon.id}.json`]: { ...weapon, [part]: { ...weapon[part], [key]: value } },
        },
      });

    expect(() => readContent(at(max))).not.toThrow();
    expect(() => readContent(at(min - step))).toThrow(
      new RegExp(`weapons/${weapon.id}\\.json[\\s\\S]*${key}`),
    );
  });

  it.each(TUNING_FIELDS.weapons)(
    'hold what the weapon’s shots do, its $key, to its row',
    ({ key, max, min, step }) => {
      const [weapon] = CONTENT.weapons;
      const at = (value: number) =>
        files({
          weapons: {
            ...files().weapons,
            [`weapons/${weapon.id}.json`]: {
              ...weapon,
              tuning: { ...weapon.tuning, [key]: value },
            },
          },
        });

      expect(() => readContent(at(min))).not.toThrow();
      expect(() => readContent(at(max))).not.toThrow();
      expect(() => readContent(at(max + step))).toThrow(new RegExp(key));
    },
  );

  it('refuses her arsenal naming a weapon there is not, naming her file', () => {
    const lost = { ...player, arsenal: [...player.arsenal, 'no-such-weapon'] };

    expect(() => readContent(withHer(lost))).toThrow(
      'characters/player.json carries the weapon "no-such-weapon"',
    );
  });

  it('refuses her loadout naming a weapon there is not, naming her file', () => {
    const lost = { ...player, loadout: { ...player.loadout, weapons: ['no-such-weapon'] } };

    expect(() => readContent(withHer(lost))).toThrow(
      'characters/player.json carries the weapon "no-such-weapon"',
    );
  });

  it('wants her file to say who she is and how many weapons a pick of hers carries', () => {
    const { id: _id, ...nameless } = player;
    const carrying = (weapons: number) =>
      withHer({ ...player, carries: { ...player.carries, weapons } });

    expect(readContent(files()).characters[0].id).toBe(player.id);
    expect(readContent(files()).characters[0].carries).toEqual(player.carries);
    expect(() => readContent(withHer(nameless))).toThrow(/characters\/player\.json.*id/s);
    expect(() => readContent(withHer({ ...player, id: 'her name' }))).toThrow(
      /characters\/player\.json.*id/s,
    );
    // One at least, and no more than she has keys.
    expect(() => readContent(carrying(1))).not.toThrow();
    expect(() => readContent(carrying(4))).not.toThrow();
    for (const wrong of [0, 5, 1.5]) {
      expect(() => readContent(carrying(wrong))).toThrow(/characters\/player\.json.*carries/s);
    }
  });

  it('wants her file to say how many drones fly with her: none to twelve', () => {
    const flying = (drones: number) =>
      withHer({ ...player, carries: { ...player.carries, drones }, loadout: player.loadout });
    const { drones: _drones, ...weaponsOnly } = player.carries;

    for (const right of [0, 2, 12]) {
      expect(readContent(flying(right)).characters[0].carries.drones).toBe(right);
    }
    for (const wrong of [-1, 13, 1.5]) {
      expect(() => readContent(flying(wrong))).toThrow(/characters\/player\.json.*carries/s);
    }
    expect(() => readContent(withHer({ ...player, carries: weaponsOnly }))).toThrow(
      /characters\/player\.json.*drones/s,
    );
  });

  it('reads her own drones as types by id, one more than once, twelve at most', () => {
    const [type] = CONTENT.drones;
    const flying = (drones: string[]) =>
      withHer({ ...player, loadout: { ...player.loadout, drones } });
    const twelve = Array.from({ length: 12 }, () => type.id);

    expect(readContent(files()).characters[0].loadout.drones).toEqual(player.loadout.drones);
    expect(readContent(flying([])).characters[0].loadout.drones).toEqual([]);
    expect(readContent(flying(twelve)).characters[0].loadout.drones).toEqual(twelve);
    expect(() => readContent(flying([...twelve, type.id]))).toThrow(
      /characters\/player\.json.*drones/s,
    );
    const { drones: _drones, ...weaponsOnly } = player.loadout;
    expect(() => readContent(withHer({ ...player, loadout: weaponsOnly }))).toThrow(
      /characters\/player\.json.*drones/s,
    );
  });

  it('refuses her own loadout flying a type of drone there is not, naming her file', () => {
    const lost = { ...player, loadout: { ...player.loadout, drones: ['scout'] } };

    expect(() => readContent(withHer(lost))).toThrow(
      `characters/player.json flies the drone "scout", which is not in content/drones/ (there are ${CONTENT.drones.map(({ id }) => id).join(', ')}).`,
    );
  });

  it('refuses her file with a weapon on a field of its own, as her keys once were', () => {
    const old = { ...player, weapon: player.loadout.weapons[0] };

    expect(() => readContent(withHer(old))).toThrow(/characters\/player\.json.*weapon/s);
  });

  it('refuses a grenade that goes off in no way it knows, or is a ball of no size', () => {
    const lobber = CONTENT.weapons.find(({ grenade }) => grenade)!;
    const path = `weapons/${lobber.id}.json`;
    const grenade = (changes: Record<string, unknown>) =>
      files({
        weapons: {
          ...files().weapons,
          [path]: { ...lobber, grenade: { ...lobber.grenade, ...changes } },
        },
      });

    expect(() => readContent(grenade({}))).not.toThrow();
    expect(() => readContent(grenade({ detonation: 'sticky' }))).toThrow(
      new RegExp(`${path}[\\s\\S]*detonation`),
    );
    expect(() => readContent(grenade({ radius: 0 }))).toThrow(/radius/);
    expect(() => readContent(grenade({ wobble: 1 }))).toThrow(/wobble/);
  });

  it.each([
    ['launcher', launcherSchema, TEST_ROCKETS],
    ['grenade', grenadeSchema, TEST_GRENADES],
  ] as const)(
    'reads a %s’s inner radius and curve from its file, or neither',
    (_, schema, part) => {
      const both = { ...part, innerRadius: 1.5, falloff: 'quadratic' };

      // Nothing is filled in: a file with neither reads as it is.
      expect(schema.parse(part)).toEqual(part);
      expect(schema.parse(both)).toEqual(both);
      expect(schema.safeParse({ ...part, innerRadius: -1 }).success).toBe(false);
      expect(schema.safeParse({ ...part, falloff: 'cubic' }).success).toBe(false);
    },
  );

  /** The shipped files with the grenade launcher's `part` changed. */
  const lobberWith = (
    part: 'magazine' | 'recoil' | 'grenade' | 'salvo',
    changes: Record<string, unknown>,
  ) => {
    const lobber = CONTENT.weapons.find(({ grenade }) => grenade)!;

    return files({
      weapons: {
        ...files().weapons,
        [`weapons/${lobber.id}.json`]: { ...lobber, [part]: { ...lobber[part], ...changes } },
      },
    });
  };

  it.each([
    ...TUNING_FIELDS.magazines.map((row) => ['magazine', row] as const),
    ...TUNING_FIELDS.recoils.map((row) => ['recoil', row] as const),
    ...TUNING_FIELDS.grenades.map((row) => ['grenade', row] as const),
    ...TUNING_FIELDS.salvos.map((row) => ['salvo', row] as const),
  ])('hold the grenade launcher’s %s, its %o, to its row', (part, { key, min, max, step }) => {
    expect(() => readContent(lobberWith(part, { [key]: min }))).not.toThrow();
    expect(() => readContent(lobberWith(part, { [key]: max }))).not.toThrow();
    expect(() => readContent(lobberWith(part, { [key]: max + step }))).toThrow(new RegExp(key));
  });

  it('refuses a magazine or a recoil with a setting missing, or one it does not have', () => {
    const lobber = CONTENT.weapons.find(({ grenade }) => grenade)!;
    const { reload: _, ...noReload } = lobber.magazine!;
    const path = `weapons/${lobber.id}.json`;

    expect(() =>
      readContent(
        files({ weapons: { ...files().weapons, [path]: { ...lobber, magazine: noReload } } }),
      ),
    ).toThrow(/reload/);
    expect(() => readContent(lobberWith('recoil', { wobble: 1 }))).toThrow(/wobble/);
  });

  it('refuses a weapon that does not say how it fires, in a mode it knows, as fast as its row allows', () => {
    const [weapon] = CONTENT.weapons;
    const path = `weapons/${weapon.id}.json`;
    const firing = (fire: unknown) =>
      readContent(files({ weapons: { ...files().weapons, [path]: { ...weapon, fire } } }));
    const { fire: _, ...unsaid } = weapon;
    const [row] = TUNING_FIELDS.fires;

    expect(() => readContent(files({ weapons: { ...files().weapons, [path]: unsaid } }))).toThrow(
      /fire/,
    );
    expect(() => firing({ ...weapon.fire, mode: 'spray' })).toThrow(/mode/);
    expect(() => firing({ mode: 'burst', rate: row.min, burst: 1 })).toThrow(/burst/);
    expect(() => firing({ mode: 'burst', rate: row.min, burst: 3.5 })).toThrow(/burst/);
    expect(() => firing({ ...weapon.fire, rate: row.max * 2 })).toThrow(/rate/);
    expect(() => firing({ ...weapon.fire, interval: 0.1 })).toThrow(/interval/);
    expect(firing({ mode: 'single', rate: row.min }).weapons[0].fire).toEqual({
      mode: 'single',
      rate: row.min,
    });
    // Three shots a press: the schema takes it, and the content's checks ask the rest.
    expect(firing({ mode: 'burst', rate: row.min, burst: 3 }).weapons[0].fire).toEqual({
      mode: 'burst',
      rate: row.min,
      burst: 3,
    });
  });

  it('takes a weapon with no magazine and no recoil: it fires on and does not kick', () => {
    const lobber = CONTENT.weapons.find(({ grenade }) => grenade)!;
    const { magazine: _, recoil: __, ...plain } = lobber;
    const read = readContent(
      files({ weapons: { ...files().weapons, [`weapons/${lobber.id}.json`]: plain } }),
    );
    const parsed = read.weapons.find(({ id }) => id === lobber.id)!;

    expect(parsed.magazine).toBeUndefined();
    expect(parsed.recoil).toBeUndefined();
  });

  it("takes a magazine's spare rounds, a whole number, and a beam's heat within its rows", () => {
    const lobber = CONTENT.weapons.find(({ magazine }) => magazine)!;
    const laser = CONTENT.weapons.find(({ heat }) => heat)!;
    const withFile = (weapon: unknown, id: string) =>
      readContent(files({ weapons: { ...files().weapons, [`weapons/${id}.json`]: weapon } }));
    const reserving = (reserve: number) =>
      withFile({ ...lobber, magazine: { ...lobber.magazine, reserve } }, lobber.id);
    const heating = (heat: unknown) => withFile({ ...laser, heat }, laser.id);
    const [beam] = TUNING_FIELDS.heats;

    expect(reserving(12).weapons.find(({ id }) => id === lobber.id)!.magazine).toEqual({
      ...lobber.magazine,
      reserve: 12,
    });
    expect(() => reserving(-1)).toThrow(/reserve/);
    expect(() => reserving(2.5)).toThrow(/reserve/);
    expect(heating(laser.heat).weapons.find(({ id }) => id === laser.id)!.heat).toEqual(laser.heat);
    expect(() => heating({ ...laser.heat, beam: beam.max * 2 })).toThrow(/beam/);
    expect(() => heating({ ...laser.heat, vent: 1 })).toThrow(/vent/);
  });

  /**
   * Fixture weapons as files of their own, beside the shipped ones: a launcher, a rifle with
   * every part of a gun (its hitscan, handling, aim and switch), and a laser with a heat.
   */
  const EXTRA: Record<string, WeaponDefinition> = {
    launcher: { ...TEST_LAUNCHER, id: 'test-launcher' },
    rifle: { ...TEST_ASSAULT_RIFLE, id: 'test-rifle', aim: { speed: 0.8 }, switch: TEST_SWITCH },
    laser: { ...TEST_HOT_LASER, id: 'test-laser' },
  };
  type ExtraPart = 'launcher' | 'hitscan' | 'heat' | 'handling' | 'aim' | 'switch' | 'fire';

  /** The shipped files and the extra weapons, `extra`'s `part` changed by `changes`. */
  const extraWith = (extra: string, part: ExtraPart, changes: Record<string, unknown>) => {
    const weapons = Object.values(EXTRA).map((weapon) =>
      weapon === EXTRA[extra] ? { ...weapon, [part]: { ...weapon[part], ...changes } } : weapon,
    );

    return files({ weapons: { ...files().weapons, ...byId('weapons', weapons) } });
  };

  it('takes the extra weapons as they are', () => {
    const read = readContent(extraWith('rifle', 'aim', {}));

    for (const weapon of Object.values(EXTRA)) {
      expect(read.weapons.find(({ id }) => id === weapon.id)).toEqual(weapon);
    }
  });

  it.each([
    ...TUNING_FIELDS.launchers.map((row) => ['launcher', 'launcher', row] as const),
    ...TUNING_FIELDS.hitscans.map((row) => ['rifle', 'hitscan', row] as const),
    ...TUNING_FIELDS.handlings.map((row) => ['rifle', 'handling', row] as const),
    ...TUNING_FIELDS.aims.map((row) => ['rifle', 'aim', row] as const),
    ...TUNING_FIELDS.switches.map((row) => ['rifle', 'switch', row] as const),
    ...TUNING_FIELDS.heats.map((row) => ['laser', 'heat', row] as const),
  ])('hold a %s’s %s, its %o, to its row', (extra, part, { key, min, max, step }) => {
    expect(() => readContent(extraWith(extra, part, { [key]: min }))).not.toThrow();
    expect(() => readContent(extraWith(extra, part, { [key]: max }))).not.toThrow();
    expect(() => readContent(extraWith(extra, part, { [key]: max + step }))).toThrow(
      new RegExp(`weapons/test-${extra}\\.json[\\s\\S]*${key}`),
    );
    expect(() => readContent(extraWith(extra, part, { [key]: min - step }))).toThrow(
      new RegExp(key),
    );
  });

  it('refuses a fire rate under its row, as over it', () => {
    const [row] = TUNING_FIELDS.fires;

    expect(row.key).toBe('rate');
    expect(() => readContent(extraWith('rifle', 'fire', { rate: row.min }))).not.toThrow();
    expect(() => readContent(extraWith('rifle', 'fire', { rate: row.min - row.step }))).toThrow(
      /rate/,
    );
  });

  it('takes a weapon from a file named for its id, and refuses one named otherwise', () => {
    const [weapon] = CONTENT.weapons;
    const other = { ...weapon, id: 'other-gun' };

    expect(
      readContent(
        files({ weapons: { ...files().weapons, 'weapons/other-gun.json': other } }),
      ).weapons.map(({ id }) => id),
    ).toContain('other-gun');
    expect(() =>
      readContent(files({ weapons: { ...files().weapons, 'weapons/misnamed.json': other } })),
    ).toThrow(/misnamed/);
  });
});
