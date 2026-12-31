import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { CONTENT, DEFAULT_TUNING } from '@/modules/game/infra/content';
import {
  parseSavedTuning,
  readSavedTuning,
  tuningSchema,
  tuningSchemaFor,
} from '@/modules/game/infra/tuning.schema';
import { type Content, defaultTuning } from '@/modules/game/lib/content';
import { TEST_TUNING } from '@/modules/game/lib/fixtures';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import {
  formatSetting,
  TUNING_FIELDS,
  type TuningField,
  type TuningGroup,
  type Unit,
} from '@/modules/game/lib/tuning';
import { readsShots } from '@/modules/game/lib/weaponRegistry';

/** The shipped types of enemy: the tests read their ids rather than repeat them. */
const [FIRST, SECOND] = CONTENT.enemies;

/** The first character (Alice): an old draft's one `character` group is hers. */
const HER = defaultCharacter(CONTENT).id;

/** The first type of drone (the Sentinel): an old draft's one `drones` group is its, and the squad's. */
const DRONE = CONTENT.drones[0].id;

/** The drones' settings as a draft saved them before there were types of drone: one flat group. */
const FLAT_DRONES = { ...DEFAULT_TUNING.drones[DRONE], ...DEFAULT_TUNING.squad };

/** Every character the content has, in order. */
const CHARACTERS = CONTENT.characters.map(({ id }) => id);

/** Every type of drone the content has, in order. */
const DRONES = CONTENT.drones.map(({ id }) => id);

/** Every type of enemy the content has, in order. */
const TYPES = CONTENT.enemies.map(({ id }) => id);

/** Every weapon the content has. */
const WEAPONS = CONTENT.weapons.map(({ id }) => id);

/** The weapons that fire shots: not those firing a beam, whose damage is the cut, nor planted. */
const SHOOTING = CONTENT.weapons.filter(readsShots).map(({ id }) => id);

describe('tuningSchema', () => {
  it('accepts the defaults', () => {
    expect(tuningSchema.parse(DEFAULT_TUNING)).toEqual(DEFAULT_TUNING);
  });

  it("accepts the tests' frozen tuning: rule tests play with settings the game could have", () => {
    const schema = tuningSchemaFor({
      characters: Object.keys(TEST_TUNING.characters),
      drones: Object.keys(TEST_TUNING.drones),
      types: Object.keys(TEST_TUNING.enemies),
      weapons: Object.keys(TEST_TUNING.weapons),
      fires: Object.keys(TEST_TUNING.fires),
      launchers: Object.keys(TEST_TUNING.launchers),
      magazines: Object.keys(TEST_TUNING.magazines),
      recoils: Object.keys(TEST_TUNING.recoils),
      grenades: Object.keys(TEST_TUNING.grenades),
      salvos: Object.keys(TEST_TUNING.salvos),
    });

    expect(schema.parse(TEST_TUNING)).toEqual(TEST_TUNING);
  });

  it('has a slider for every setting, each default inside its range and on its step', () => {
    // The enemies' sounds are no sliders: the Sounds panel edits them (lib/enemySounds.ts).
    const { enemySounds: _sounds, ...sliders } = DEFAULT_TUNING;
    expect(Object.keys(sliders).sort()).toEqual(Object.keys(TUNING_FIELDS).sort());
    // Every type of enemy has every enemy setting.
    // Every character has every character setting.
    const tables: [TuningGroup, string, unknown][] = [
      ...CHARACTERS.map((id): [TuningGroup, string, unknown] => [
        'characters',
        `characters.${id}`,
        DEFAULT_TUNING.characters[id],
      ]),
      // Every type of drone has every drone setting, and the squad every squad setting.
      ...DRONES.map((id): [TuningGroup, string, unknown] => [
        'drones',
        `drones.${id}`,
        DEFAULT_TUNING.drones[id],
      ]),
      ['squad', 'squad', DEFAULT_TUNING.squad],
      ...TYPES.map((type): [TuningGroup, string, unknown] => [
        'enemies',
        `enemies.${type}`,
        DEFAULT_TUNING.enemies[type],
      ]),
      // Every weapon that fires shots has every weapon setting.
      ...SHOOTING.map((weapon): [TuningGroup, string, unknown] => [
        'weapons',
        `weapons.${weapon}`,
        DEFAULT_TUNING.weapons[weapon],
      ]),
      // Every weapon, its beam too, has every firing setting.
      ...WEAPONS.map((weapon): [TuningGroup, string, unknown] => [
        'fires',
        `fires.${weapon}`,
        DEFAULT_TUNING.fires[weapon],
      ]),
      // And every weapon with a part (rockets, a magazine, a recoil, a handling, an aim, a switch,
      // grenades, a salvo, a scope, a plant) has all of it.
      ...(
        [
          'launchers',
          'magazines',
          'recoils',
          'handlings',
          'aims',
          'switches',
          'grenades',
          'salvos',
          'scopes',
          'plants',
        ] as const
      ).flatMap((group) =>
        Object.entries(DEFAULT_TUNING[group]).map(
          ([weapon, values]): [TuningGroup, string, unknown] => [
            group,
            `${group}.${weapon}`,
            values,
          ],
        ),
      ),
    ];
    expect(Object.keys(DEFAULT_TUNING.characters)).toEqual(CHARACTERS);
    expect(Object.keys(DEFAULT_TUNING.drones)).toEqual(DRONES);
    expect(Object.keys(DEFAULT_TUNING.enemies)).toEqual(TYPES);
    expect(Object.keys(DEFAULT_TUNING.weapons).sort()).toEqual([...SHOOTING].sort());
    expect(Object.keys(DEFAULT_TUNING.fires).sort()).toEqual([...WEAPONS].sort());
    expect(Object.keys(DEFAULT_TUNING.enemySounds)).toEqual(TYPES);

    for (const [group, path, values] of tables) {
      const defaults = values as Record<string, number>;
      const keys = TUNING_FIELDS[group].map((field) => field.key);
      const offRange = TUNING_FIELDS[group]
        .filter((field) => {
          const value = defaults[field.key];
          const steps = (value - field.min) / field.step;
          return (
            value < field.min || value > field.max || Math.abs(steps - Math.round(steps)) > 1e-9
          );
        })
        .map((field) => `${path}.${field.key}`);

      expect([...keys].sort()).toEqual(Object.keys(defaults).sort());
      expect(offRange).toEqual([]);
    }
  });

  it('rejects a value outside its range', () => {
    const tooMany = { ...DEFAULT_TUNING, squad: { ...DEFAULT_TUNING.squad, volleyGap: 3 } };
    const tooSmall = {
      ...DEFAULT_TUNING,
      drones: { [DRONE]: { ...DEFAULT_TUNING.drones[DRONE], orbitSize: 0.5 } },
    };

    expect(tuningSchema.safeParse(tooMany).success).toBe(false);
    expect(tuningSchema.safeParse(tooSmall).success).toBe(false);
  });

  it('wants whole numbers where only whole numbers make sense', () => {
    const half = {
      ...DEFAULT_TUNING,
      enemies: {
        ...DEFAULT_TUNING.enemies,
        [SECOND.id]: { ...DEFAULT_TUNING.enemies[SECOND.id], health: 62.5 },
      },
    };

    expect(tuningSchema.safeParse(half).success).toBe(false);
  });

  it('rejects a tuning with a setting missing', () => {
    const { range: _range, ...drone } = DEFAULT_TUNING.drones[DRONE];

    expect(tuningSchema.safeParse({ ...DEFAULT_TUNING, drones: { [DRONE]: drone } }).success).toBe(
      false,
    );
    // Nor one with a type of drone missing.
    expect(tuningSchema.safeParse({ ...DEFAULT_TUNING, drones: {} }).success).toBe(false);
  });
});

describe('formatSetting', () => {
  const field = (step: number, unit: Unit): TuningField => ({
    key: 'x',
    label: 'X',
    hint: '',
    min: 0,
    max: 10,
    step,
    unit,
  });

  it('shows as many decimals as the step has, then the unit', () => {
    expect(formatSetting(field(0.1, 's'), 2.4)).toBe('2.4 s');
    expect(formatSetting(field(0.05, 's'), 0.6)).toBe('0.60 s');
    expect(formatSetting(field(1, ''), 4)).toBe('4');
  });

  it('shows the unit it is given, in another language', () => {
    expect(formatSetting(field(0.5, 'm/s'), 2, 'м/с')).toBe('2.0 м/с');
  });
});

describe('parseSavedTuning', () => {
  const saved = (value: unknown) => JSON.stringify(value);

  it('gives back a saved tuning as it was', () => {
    const tuning = {
      enemySounds: {
        ...DEFAULT_TUNING.enemySounds,
        [FIRST.id]: {
          animations: {
            ...DEFAULT_TUNING.enemySounds[FIRST.id].animations,
            walk: { file: 'step.wav', volume: 0.4 },
          },
          behaviours: [{ file: 'growl.mp3', when: 'chase' as const, min: 5, max: 9, volume: 1 }],
        },
      },
      characters: {
        ...DEFAULT_TUNING.characters,
        [HER]: { ...DEFAULT_TUNING.characters[HER], speed: 3.5, turn: 180 },
      },
      drones: {
        ...DEFAULT_TUNING.drones,
        [DRONE]: { ...DEFAULT_TUNING.drones[DRONE], orbitSpeed: 2.5 },
      },
      squad: { ...DEFAULT_TUNING.squad, volleyGap: 1.5 },
      enemies: {
        ...DEFAULT_TUNING.enemies,
        [SECOND.id]: { ...DEFAULT_TUNING.enemies[SECOND.id], share: 3, health: 200 },
      },
      weapons: {
        ...DEFAULT_TUNING.weapons,
        [FIRST.weapon]: { ...DEFAULT_TUNING.weapons[FIRST.weapon], damage: 25 },
      },
      fires: Object.fromEntries(Object.keys(DEFAULT_TUNING.fires).map((id) => [id, { rate: 40 }])),
      hitscans: Object.fromEntries(
        Object.keys(DEFAULT_TUNING.hitscans).map((id) => [id, { range: 45 }]),
      ),
      launchers: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.launchers).map(([id, launcher]) => [
          id,
          { ...launcher, blastRadius: 6 },
        ]),
      ),
      magazines: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.magazines).map(([id, magazine]) => [
          id,
          { ...magazine, rounds: 4, reload: 1.2 },
        ]),
      ),
      heats: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.heats).map(([id, heat]) => [id, { ...heat, beam: 6 }]),
      ),
      recoils: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.recoils).map(([id, recoil]) => [id, { ...recoil, view: 3 }]),
      ),
      handlings: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.handlings).map(([id, handling]) => [
          id,
          { ...handling, spread: 1.5, recovery: 12 },
        ]),
      ),
      aims: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.aims).map(([id, aim]) => [id, { ...aim, speed: 0.5 }]),
      ),
      switches: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.switches).map(([id, each]) => [id, { ...each, equip: 8 }]),
      ),
      grenades: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.grenades).map(([id, grenade]) => [
          id,
          { ...grenade, fuse: 2, restitution: 0.5 },
        ]),
      ),
      blasts: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.blasts).map(([id, blast]) => [
          id,
          { ...blast, innerRadius: 2, falloff: 'linear' },
        ]),
      ),
      shrapnels: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.shrapnels).map(([id, each]) => [id, { ...each, count: 30 }]),
      ),
      throws: Object.fromEntries(
        Object.keys(DEFAULT_TUNING.throws).map((id) => [id, { loft: 25 }]),
      ),
      plants: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.plants).map(([id, plant]) => [
          id,
          { ...plant, reach: 4, arm: 2 },
        ]),
      ),
      salvos: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.salvos).map(([id, salvo]) => [
          id,
          { ...salvo, count: 4, maxRange: 15 },
        ]),
      ),
      charges: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.charges).map(([id, charge]) => [
          id,
          { ...charge, duration: 2 },
        ]),
      ),
      scopes: Object.fromEntries(
        Object.entries(DEFAULT_TUNING.scopes).map(([id, scope]) => [id, { ...scope, zoom: 5 }]),
      ),
    };

    expect(parseSavedTuning(saved(tuning))).toEqual(tuning);
  });

  it('reads a draft saved before weapons had magazines, recoils, grenade rows, salvos, charges and scopes: theirs are the defaults', () => {
    const {
      magazines: _m,
      recoils: _r,
      grenades: _g,
      salvos: _s,
      charges: _c,
      scopes: _o,
      ...before
    } = DEFAULT_TUNING;
    const read = parseSavedTuning(
      saved({ ...before, weapons: { ...before.weapons }, characters: { [HER]: { speed: 4 } } }),
    );

    expect(read.magazines).toEqual(DEFAULT_TUNING.magazines);
    expect(read.recoils).toEqual(DEFAULT_TUNING.recoils);
    expect(read.salvos).toEqual(DEFAULT_TUNING.salvos);
    expect(read.charges).toEqual(DEFAULT_TUNING.charges);
    expect(Object.keys(DEFAULT_TUNING.scopes)).not.toEqual([]);
    expect(read.scopes).toEqual(DEFAULT_TUNING.scopes);
    expect(read.grenades).toEqual(DEFAULT_TUNING.grenades);
    expect(read.characters[HER].speed).toBe(4);
  });

  it('reads a draft saved before her laser had a heat: its heat is its default, the rest as saved', () => {
    const { heats: _h, ...before } = DEFAULT_TUNING;
    const read = parseSavedTuning(
      saved({ ...before, magazines: { ...before.magazines }, characters: { [HER]: { speed: 4 } } }),
    );

    expect(Object.keys(DEFAULT_TUNING.heats).length).toBeGreaterThan(0);
    expect(read.heats).toEqual(DEFAULT_TUNING.heats);
    expect(read.magazines).toEqual(DEFAULT_TUNING.magazines);
    expect(read.characters[HER].speed).toBe(4);
  });

  it('reads a draft saved before her gun hit at once: its range is its default, its speed as saved', () => {
    const { hitscans: _h, ...before } = DEFAULT_TUNING;
    const [id] = Object.keys(DEFAULT_TUNING.hitscans);
    const read = parseSavedTuning(
      saved({
        ...before,
        weapons: { ...before.weapons, [id]: { ...before.weapons[id], speed: 30 } },
      }),
    );

    expect(id).toBeDefined();
    expect(read.hitscans).toEqual(DEFAULT_TUNING.hitscans);
    // What its shots' speed was tuned to is kept, though nothing reads it: Export writes it back.
    expect(read.weapons[id].speed).toBe(30);
  });

  it('reads a draft saved before weapons handled: their handling and aim are the defaults', () => {
    const { handlings: _h, aims: _a, ...before } = DEFAULT_TUNING;
    const read = parseSavedTuning(saved(before));

    expect(Object.keys(DEFAULT_TUNING.handlings)).not.toEqual([]);
    expect(Object.keys(DEFAULT_TUNING.aims)).not.toEqual([]);
    expect(read.handlings).toEqual(DEFAULT_TUNING.handlings);
    expect(read.aims).toEqual(DEFAULT_TUNING.aims);
  });

  it('reads a draft saved before switching took time: every switch is its file’s', () => {
    const { switches: _s, ...before } = DEFAULT_TUNING;
    const read = parseSavedTuning(saved(before));

    expect(Object.keys(DEFAULT_TUNING.switches)).not.toEqual([]);
    expect(read.switches).toEqual(DEFAULT_TUNING.switches);
  });

  it('reads a draft saved before there were throws, shrapnel and shaped blasts: theirs are the defaults', () => {
    const { throws: _t, shrapnels: _s, blasts: _b, ...before } = DEFAULT_TUNING;
    const read = parseSavedTuning(saved(before));

    for (const group of ['throws', 'shrapnels', 'blasts'] as const) {
      expect(Object.keys(DEFAULT_TUNING[group])).not.toEqual([]);
      expect(read[group]).toEqual(DEFAULT_TUNING[group]);
    }
  });

  it("reads a blast's shape one by one: a bad curve, or a bad radius, is its default alone", () => {
    const [id, shape] = Object.entries(DEFAULT_TUNING.blasts)[0];
    const reading = (blast: unknown) => parseSavedTuning(saved({ blasts: { [id]: blast } }));

    expect(reading({ innerRadius: 2, falloff: 'cubic' }).blasts[id]).toEqual({
      ...shape,
      innerRadius: 2,
    });
    expect(reading({ innerRadius: -1, falloff: 'linear' }).blasts[id]).toEqual({
      ...shape,
      falloff: 'linear',
    });
  });

  it("reads a weapon's switch one by one: a bad one is its default alone", () => {
    const [id, each] = Object.entries(DEFAULT_TUNING.switches)[0];
    const read = parseSavedTuning(
      saved({ switches: { [id]: { ...each, equip: 0, unequip: 12 } } }),
    );

    expect(read.switches[id]).toEqual({ ...each, unequip: 12 });
  });

  it("reads a weapon's handling and aim one by one: a bad one is its default alone", () => {
    const [id, handling] = Object.entries(DEFAULT_TUNING.handlings)[0];
    const [aimed, aim] = Object.entries(DEFAULT_TUNING.aims)[0];
    const read = parseSavedTuning(
      saved({
        handlings: { [id]: { ...handling, spread: 99, recovery: 12 } },
        aims: { [aimed]: { ...aim, speed: 'fast' } },
      }),
    );

    expect(read.handlings[id]).toEqual({ ...handling, recovery: 12 });
    expect(read.aims[aimed]).toEqual(aim);
  });

  it("reads a draft saved while enemies' health was in hits: in points, her weapons' damage as their defaults", () => {
    const inHits = Object.fromEntries(
      TYPES.map((id) => {
        const { health: _health, ...rest } = DEFAULT_TUNING.enemies[id];
        return [id, { ...rest, maxHealth: 4 }];
      }),
    );
    const weapons = Object.fromEntries(
      SHOOTING.map((id) => [id, { ...DEFAULT_TUNING.weapons[id], damage: 15 }]),
    );
    // The one weapon there still is that an enemy carried then: the rocketeer's launcher.
    const theirs = CONTENT.weapons.filter(({ launcher }) => launcher).map(({ id }) => id);
    const hers = SHOOTING.filter((id) => !theirs.includes(id));
    const read = parseSavedTuning(saved({ ...DEFAULT_TUNING, enemies: inHits, weapons }));

    // Four hits, at 25 a hit.
    for (const id of TYPES) {
      expect(read.enemies[id]).toEqual({ ...DEFAULT_TUNING.enemies[id], health: 100 });
    }
    // Her shots took a hit off an enemy then, whatever their damage: it did nothing, and is not kept.
    expect(hers.length).toBeGreaterThan(0);
    for (const id of hers) {
      expect(read.weapons[id].damage).toBe(DEFAULT_TUNING.weapons[id].damage);
    }
    // The assault rifle the soldiers carry now was hers alone then.
    expect(hers).toContain(FIRST.weapon);
    // A weapon an enemy carried then hurt her then as now: its damage is kept.
    expect(theirs).toHaveLength(1);
    expect(read.weapons[theirs[0]].damage).toBe(15);
    expect(tuningSchema.safeParse(read).success).toBe(true);

    // Saved since, in points: a health saved wins over one left in hits, and every damage is kept.
    const since = parseSavedTuning(
      saved({
        ...DEFAULT_TUNING,
        enemies: { [FIRST.id]: { ...DEFAULT_TUNING.enemies[FIRST.id], health: 120, maxHealth: 4 } },
        weapons,
      }),
    );
    expect(since.enemies[FIRST.id].health).toBe(120);
    for (const id of hers) {
      expect(since.weapons[id].damage).toBe(15);
    }
  });

  it("reads a launcher's or a grenade launcher's cooldown saved before every weapon had a fire as its rate", () => {
    const [rocketId, launcher] = Object.entries(DEFAULT_TUNING.launchers)[0];
    const [grenadeId, grenade] = Object.entries(DEFAULT_TUNING.grenades)[0];
    const { fires: _f, ...before } = DEFAULT_TUNING;
    const read = parseSavedTuning(
      saved({
        ...before,
        launchers: { [rocketId]: { ...launcher, cooldown: 1.5 } },
        grenades: { [grenadeId]: { ...grenade, cooldown: 0.4 } },
      }),
    );

    // 60 over the seconds between two, to the nearest shot a minute.
    expect(read.fires[rocketId]).toEqual({ rate: 40 });
    expect(read.fires[grenadeId]).toEqual({ rate: 150 });
    // Every other weapon had none: its default.
    expect(
      Object.fromEntries(
        Object.entries(read.fires).filter(([id]) => id !== rocketId && id !== grenadeId),
      ),
    ).toEqual(
      Object.fromEntries(
        Object.entries(DEFAULT_TUNING.fires).filter(([id]) => id !== rocketId && id !== grenadeId),
      ),
    );
    // Saved since, the rate wins over a cooldown left in an old group.
    expect(
      parseSavedTuning(
        saved({
          launchers: { [rocketId]: { ...launcher, cooldown: 1.5 } },
          fires: { [rocketId]: { rate: 30 } },
        }),
      ).fires[rocketId],
    ).toEqual({ rate: 30 });
  });

  it("reads a magazine's and a grenade launcher's settings one by one: a bad one is its default alone", () => {
    const [magazineId, magazine] = Object.entries(DEFAULT_TUNING.magazines)[0];
    const [grenadeId, grenade] = Object.entries(DEFAULT_TUNING.grenades)[0];
    const read = parseSavedTuning(
      saved({
        magazines: { [magazineId]: { ...magazine, rounds: 2.5, reload: 1 } },
        grenades: { [grenadeId]: { ...grenade, fuse: 'soon', blastRadius: 4 } },
      }),
    );

    expect(read.magazines[magazineId]).toEqual({ ...magazine, reload: 1 });
    expect(read.grenades[grenadeId]).toEqual({ ...grenade, blastRadius: 4 });
  });

  it("reads a launcher's settings one by one: one out of range is its default alone", () => {
    const [id, launcher] = Object.entries(DEFAULT_TUNING.launchers)[0];
    const read = parseSavedTuning(
      saved({ launchers: { [id]: { ...launcher, blastRadius: 99, range: 40 } } }),
    );

    expect(read.launchers[id]).toEqual({ ...launcher, range: 40 });
  });

  it('reads a launcher saved before its rockets had a motor and a fuze: those its file’s, the rest as saved', () => {
    const [id, launcher] = Object.entries(DEFAULT_TUNING.launchers)[0];
    const { thrust: _thrust, motorBurn: _burn, armDistance: _arming, ...older } = launcher;
    const read = parseSavedTuning(saved({ launchers: { [id]: { ...older, range: 40 } } }));

    expect(read.launchers[id]).toEqual({ ...launcher, range: 40 });
  });

  it("reads a weapon's fire rate, heat, range, recoil and salvo one by one: a bad one is its default alone", () => {
    /** A value a draft may change `key` of `group` to: its row's least. */
    const least = (group: TuningGroup, key: string) =>
      (TUNING_FIELDS[group] as readonly TuningField[]).find((row) => row.key === key)!.min;
    const [[badFire, fire], [goodFire, other]] = Object.entries(DEFAULT_TUNING.fires);
    const [heatId, heat] = Object.entries(DEFAULT_TUNING.heats)[0];
    const [rangeId] = Object.keys(DEFAULT_TUNING.hitscans);
    const [recoilId, recoil] = Object.entries(DEFAULT_TUNING.recoils)[0];
    const [salvoId, salvo] = Object.entries(DEFAULT_TUNING.salvos)[0];
    const read = parseSavedTuning(
      saved({
        fires: { [badFire]: { rate: 'fast' }, [goodFire]: { rate: least('fires', 'rate') } },
        heats: { [heatId]: { beam: -1, cool: least('heats', 'cool') } },
        hitscans: { [rangeId]: { range: 1e6 } },
        recoils: { [recoilId]: { ...recoil, climb: 999, settle: least('recoils', 'settle') } },
        salvos: { [salvoId]: { ...salvo, count: -3, radius: least('salvos', 'radius') } },
      }),
    );

    // Each value kept is one its default is not.
    expect(least('fires', 'rate')).not.toBe(other.rate);
    expect(least('heats', 'cool')).not.toBe(heat.cool);
    expect(least('recoils', 'settle')).not.toBe(recoil.settle);
    expect(least('salvos', 'radius')).not.toBe(salvo.radius);
    expect(read.fires[badFire]).toEqual(fire);
    expect(read.fires[goodFire]).toEqual({ rate: least('fires', 'rate') });
    expect(read.heats[heatId]).toEqual({ ...heat, cool: least('heats', 'cool') });
    expect(read.hitscans[rangeId]).toEqual(DEFAULT_TUNING.hitscans[rangeId]);
    expect(read.recoils[recoilId]).toEqual({ ...recoil, settle: least('recoils', 'settle') });
    expect(read.salvos[salvoId]).toEqual({ ...salvo, radius: least('salvos', 'radius') });
  });

  it('reads a cooldown of 0 saved before every weapon had a fire as no rate: the default', () => {
    const [rocketId, launcher] = Object.entries(DEFAULT_TUNING.launchers)[0];
    const [grenadeId, grenade] = Object.entries(DEFAULT_TUNING.grenades)[0];
    const { fires: _f, ...before } = DEFAULT_TUNING;
    const read = parseSavedTuning(
      saved({
        ...before,
        launchers: { [rocketId]: { ...launcher, cooldown: 0 } },
        grenades: { [grenadeId]: { ...grenade, cooldown: 0 } },
      }),
    );

    expect(read.fires[rocketId]).toEqual(DEFAULT_TUNING.fires[rocketId]);
    expect(read.fires[grenadeId]).toEqual(DEFAULT_TUNING.fires[grenadeId]);
  });

  it('gives the defaults with nothing saved, or something that is not a tuning', () => {
    for (const raw of [
      undefined,
      '',
      'not json',
      'null',
      '42',
      saved(['a']),
      saved({ drones: 1 }),
    ]) {
      expect(parseSavedTuning(raw)).toEqual(DEFAULT_TUNING);
    }
  });

  it('reads a draft saved before drones repaired: each type’s rate and range its file’s, the rest as saved', () => {
    const { repairRate: _rate, repairRange: _range, ...before } = DEFAULT_TUNING.drones[DRONE];
    // Saved when the Sentinel was the one type of drone, and repaired nothing.
    const read = parseSavedTuning(saved({ drones: { [DRONE]: { ...before, range: 20 } } }));

    expect(DRONES.length).toBeGreaterThan(1);
    expect(read.drones[DRONE]).toEqual({ ...DEFAULT_TUNING.drones[DRONE], range: 20 });
    for (const id of DRONES.slice(1)) {
      expect(read.drones[id]).toEqual(DEFAULT_TUNING.drones[id]);
    }
  });

  it('keeps every valid setting and puts only a bad one back to its default', () => {
    const raw = saved({
      drones: { [DRONE]: { ...DEFAULT_TUNING.drones[DRONE], range: 20, orbitSize: 'big' } },
      squad: { ...DEFAULT_TUNING.squad, volleyGap: 99 },
      enemies: {
        [SECOND.id]: { ...DEFAULT_TUNING.enemies[SECOND.id], health: 62.5, chaseSpeed: 5 },
      },
    });
    const tuning = parseSavedTuning(raw);

    expect(tuning.drones).toEqual({
      ...DEFAULT_TUNING.drones,
      [DRONE]: { ...DEFAULT_TUNING.drones[DRONE], range: 20 },
    });
    expect(tuning.squad).toEqual(DEFAULT_TUNING.squad);
    expect(tuning.enemies[SECOND.id]).toEqual({
      ...DEFAULT_TUNING.enemies[SECOND.id],
      chaseSpeed: 5,
    });
    // A type saved before it existed: its defaults.
    expect(tuning.enemies[FIRST.id]).toEqual(DEFAULT_TUNING.enemies[FIRST.id]);
  });

  it('fills in a setting saved before it existed, and drops one that no longer does', () => {
    const { volleyGap: _gap, ...older } = DEFAULT_TUNING.squad;
    const tuning = parseSavedTuning(
      saved({ squad: { ...older, retired: 3 }, enemies: DEFAULT_TUNING.enemies }),
    );

    expect(tuning.squad).toEqual(DEFAULT_TUNING.squad);
    // Saved before the character had settings at all.
    expect(tuning.characters).toEqual(DEFAULT_TUNING.characters);
    expect(tuningSchema.safeParse(tuning).success).toBe(true);
  });

  it('reads a draft saved before there were types of drone: the first type’s, and the squad’s', () => {
    const tuning = parseSavedTuning(
      saved({ drones: { ...FLAT_DRONES, count: 6, volleyGap: 1.2, range: 15 } }),
    );

    expect(tuning.drones).toEqual({
      ...DEFAULT_TUNING.drones,
      [DRONE]: { ...DEFAULT_TUNING.drones[DRONE], range: 15 },
    });
    expect(tuning.squad).toEqual({ volleyGap: 1.2 });
    expect(tuningSchema.safeParse(tuning).success).toBe(true);
  });

  it('reads how many drones flew, saved before her loadout said it, as nothing', () => {
    // The squad's count, a flat draft's from before types, and one with nothing else.
    const drafts = [
      { squad: { ...DEFAULT_TUNING.squad, count: 7 } },
      { drones: { ...FLAT_DRONES, count: 7 } },
      { drones: { count: 7 } },
    ];

    for (const draft of drafts) {
      const tuning = parseSavedTuning(saved(draft));

      expect(tuning).toEqual(DEFAULT_TUNING);
      expect(tuning.squad).not.toHaveProperty('count');
      expect(tuningSchema.safeParse(tuning).success).toBe(true);
    }
  });

  it('reads a draft saved before she walked: her walk speed is its default, her run speed as saved', () => {
    const { walkSpeed: _walk, ...older } = DEFAULT_TUNING.characters[HER];
    const tuning = parseSavedTuning(saved({ character: { ...older, speed: 7 } }));

    expect(tuning.characters[HER]).toEqual({ ...DEFAULT_TUNING.characters[HER], speed: 7 });
  });

  it('reads a draft saved before characters were a folder: its one `character` group is Alice’s', () => {
    const { characters: _characters, ...rest } = DEFAULT_TUNING;
    const theirs = { ...DEFAULT_TUNING.characters[HER], speed: 7, turn: 200 };
    const tuning = parseSavedTuning(saved({ ...rest, character: theirs }));

    expect(CONTENT.characters.find(({ id }) => id === HER)?.label).toBe('Alice');
    expect(tuning.characters[HER]).toEqual(theirs);
    expect(tuning).toEqual({
      ...DEFAULT_TUNING,
      characters: { ...DEFAULT_TUNING.characters, [HER]: theirs },
    });
    // What it reads is a tuning of now: no `character` group left over.
    expect(tuning).not.toHaveProperty('character');
    expect(tuningSchema.parse(tuning)).toEqual(tuning);
  });

  it('reads a draft saved before she had a health: hers is her file’s, the rest as saved', () => {
    const file = defaultCharacter(CONTENT).tuning;
    const { health: _health, ...older } = { ...DEFAULT_TUNING.characters[HER], speed: 7 };

    for (const draft of [{ characters: { [HER]: older } }, { character: older }]) {
      const tuning = parseSavedTuning(saved(draft));

      expect(tuning.characters[HER]).toEqual({ ...older, health: file.health });
      expect(tuningSchema.parse(tuning)).toEqual(tuning);
    }
  });

  it('reads a draft saved since by each character’s id, over an old `character` group', () => {
    const theirs = { ...DEFAULT_TUNING.characters[HER], speed: 7 };
    const tuning = parseSavedTuning(
      saved({ characters: { [HER]: theirs }, character: { speed: 4 } }),
    );

    expect(tuning.characters[HER]).toEqual(theirs);
  });

  it('reads enemies saved before there were types as the first type, the others as defaults', () => {
    const { share: _share, health: _health, ...older } = DEFAULT_TUNING.enemies[FIRST.id];
    const tuning = parseSavedTuning(saved({ enemies: { ...older, maxHealth: 6, sightRange: 30 } }));

    // Its health was in hits then: six hits' worth.
    expect(tuning.enemies[FIRST.id]).toEqual({
      ...DEFAULT_TUNING.enemies[FIRST.id],
      health: 150,
      sightRange: 30,
    });
    expect(tuning.enemies[SECOND.id]).toEqual(DEFAULT_TUNING.enemies[SECOND.id]);
  });

  it("reads no enemy's bolt saved before weapons were content: the rifle it tuned is gone", () => {
    // Saved as they were: what a bolt does was a setting of the type that fired it.
    const tuning = parseSavedTuning(
      saved({
        enemies: {
          [FIRST.id]: { ...DEFAULT_TUNING.enemies[FIRST.id], boltSpeed: 30, boltDamage: 35 },
          [SECOND.id]: { ...DEFAULT_TUNING.enemies[SECOND.id], boltSpeed: 'quick', boltDamage: 15 },
        },
      }),
    );

    // Not the weapon the type carries now, which is hers too: every weapon is its default.
    expect(tuning.weapons).toEqual(DEFAULT_TUNING.weapons);
    // The enemies keep only what is still theirs.
    expect(tuning.enemies[FIRST.id]).toEqual(DEFAULT_TUNING.enemies[FIRST.id]);
    expect(tuning.enemies[SECOND.id]).toEqual(DEFAULT_TUNING.enemies[SECOND.id]);
    expect(tuningSchema.safeParse(tuning).success).toBe(true);
  });

  it('reads the settings of a weapon there is no more as nothing, and a type’s new ones as their defaults', () => {
    // A draft saved while the soldiers carried a rifle of their own, before they fired bursts.
    const {
      burst: _burst,
      spread: _spread,
      damageShare: _share,
      ...before
    } = DEFAULT_TUNING.enemies[FIRST.id];
    const tuning = parseSavedTuning(
      saved({
        ...DEFAULT_TUNING,
        enemies: { ...DEFAULT_TUNING.enemies, [FIRST.id]: { ...before, health: 90 } },
        weapons: { ...DEFAULT_TUNING.weapons, rifle: { speed: 18, damage: 10 } },
        fires: { ...DEFAULT_TUNING.fires, rifle: { rate: 600 } },
      }),
    );

    expect(tuning.weapons).toEqual(DEFAULT_TUNING.weapons);
    expect(tuning.fires).toEqual(DEFAULT_TUNING.fires);
    expect(tuning.enemies[FIRST.id]).toEqual({ ...DEFAULT_TUNING.enemies[FIRST.id], health: 90 });
    expect(tuningSchema.safeParse(tuning).success).toBe(true);
  });

  it('keeps every valid sound, and only a bad one goes', () => {
    const good = { file: 'growl.mp3', when: 'patrol', min: 10, max: 30, volume: 0.5 };
    const tuning = parseSavedTuning(
      saved({
        enemySounds: {
          [FIRST.id]: {
            animations: { run: { file: 'run.wav', volume: 0.7 }, walk: { file: 3, volume: 2 } },
            behaviours: [
              good,
              { ...good, when: 'dancing' },
              { ...good, min: 40, max: 10 },
              'growl.mp3',
            ],
          },
        },
      }),
    );

    expect(tuning.enemySounds[FIRST.id].animations).toEqual({
      ...DEFAULT_TUNING.enemySounds[FIRST.id].animations,
      run: { file: 'run.wav', volume: 0.7 },
    });
    expect(tuning.enemySounds[FIRST.id].behaviours).toEqual([good]);
    // Saved before it had sounds: the type's defaults.
    expect(tuning.enemySounds[SECOND.id]).toEqual(DEFAULT_TUNING.enemySounds[SECOND.id]);
    expect(tuningSchema.safeParse(tuning).success).toBe(true);
  });

  it('keeps an emptied list of behaviour sounds empty', () => {
    const tuning = parseSavedTuning(
      saved({
        enemySounds: {
          [SECOND.id]: { ...DEFAULT_TUNING.enemySounds[SECOND.id], behaviours: [] },
        },
      }),
    );

    expect(tuning.enemySounds[SECOND.id].behaviours).toEqual([]);
  });
});

describe('a drone’s time between shots, saved before drones carried weapons', () => {
  /** The weapon the first type of drone carries (the Sentinel's gun). */
  const [GUN] = CONTENT.drones[0].weapons;
  const { fires: _fires, ...before } = DEFAULT_TUNING;
  /** A draft as it is stored: its text. */
  const saved = (value: unknown) => JSON.stringify(value);

  /** The rate a draft saved with the first type's `fireInterval` reads for its gun. */
  function rateFor(fireInterval: unknown) {
    return parseSavedTuning(
      saved({ ...before, drones: { [DRONE]: { ...DEFAULT_TUNING.drones[DRONE], fireInterval } } }),
    ).fires[GUN];
  }

  it('is its weapon’s rate: 60 over it, to the nearest shot a minute', () => {
    expect(rateFor(2.4)).toEqual({ rate: 25 });
    expect(rateFor(2.7)).toEqual({ rate: 22 });
  });

  it('is the first type’s in a draft from before there were types, as its other settings are', () => {
    expect(
      parseSavedTuning(saved({ drones: { ...FLAT_DRONES, fireInterval: 2.7 } })).fires[GUN],
    ).toEqual({ rate: 22 });
    // Even with nothing else of the drones' saved.
    expect(parseSavedTuning(saved({ drones: { fireInterval: 2.7 } })).fires[GUN]).toEqual({
      rate: 22,
    });
  });

  it('gives way to the weapon’s own rate, saved since', () => {
    const draft = { drones: { [DRONE]: { fireInterval: 2.7 } }, fires: { [GUN]: { rate: 40 } } };

    expect(parseSavedTuning(saved(draft)).fires[GUN]).toEqual({ rate: 40 });
  });

  it('is the default rate when it is no time between shots', () => {
    for (const fireInterval of [0, -1, 'fast', null]) {
      expect(rateFor(fireInterval), String(fireInterval)).toEqual(DEFAULT_TUNING.fires[GUN]);
    }
  });

  it('leaves the type’s other settings as saved, and no setting of its own behind', () => {
    const tuning = parseSavedTuning(
      saved({
        drones: { [DRONE]: { ...DEFAULT_TUNING.drones[DRONE], range: 15, fireInterval: 2.7 } },
      }),
    );

    expect(tuning.drones[DRONE]).toEqual({ ...DEFAULT_TUNING.drones[DRONE], range: 15 });
    expect(tuningSchema.parse(tuning)).toEqual(tuning);
  });

  it('is the first type’s in order when two types carry the gun, else the next one’s', async () => {
    // The shipped content has one type: this test reads drafts as if it had a second, carrying the
    // same gun, after the first.
    const first = CONTENT.drones[0];
    const second = { ...first, id: 'second', label: 'Second', order: first.order + 1 };
    const two: Content = { ...CONTENT, drones: [first, second] };
    vi.resetModules();
    vi.doMock('@/modules/game/infra/content', async (original) => ({
      ...(await original<object>()),
      CONTENT: two,
      DEFAULT_TUNING: defaultTuning(two),
    }));
    onTestFinished(() => {
      vi.doUnmock('@/modules/game/infra/content');
      vi.resetModules();
    });
    const { parseSavedTuning: parse } = await import('@/modules/game/infra/tuning.schema');
    const rateOf = (drones: object) => parse(saved({ drones })).fires[GUN];

    expect(rateOf({ [first.id]: { fireInterval: 3 }, [second.id]: { fireInterval: 1.2 } })).toEqual(
      {
        rate: 20,
      },
    );
    expect(rateOf({ [second.id]: { fireInterval: 1.2 } })).toEqual({ rate: 50 });
  });
});

describe('readSavedTuning', () => {
  it('reads a draft already parsed, as the API answers it, as the text of it is read', () => {
    const draft = {
      drones: { ...FLAT_DRONES, volleyGap: 1.5, range: 99 },
      unknown: { setting: 1 },
    };

    expect(readSavedTuning(draft)).toEqual(parseSavedTuning(JSON.stringify(draft)));
    expect(readSavedTuning(draft).squad.volleyGap).toBe(1.5);
  });

  it('gives the defaults for what is not a tuning', () => {
    for (const saved of [undefined, null, 42, 'text', ['a'], { drones: 1 }]) {
      expect(readSavedTuning(saved)).toEqual(DEFAULT_TUNING);
    }
  });
});

describe('the sounds in tuningSchema', () => {
  const withBehaviour = (behaviour: object) => ({
    ...DEFAULT_TUNING,
    enemySounds: {
      ...DEFAULT_TUNING.enemySounds,
      [FIRST.id]: { ...DEFAULT_TUNING.enemySounds[FIRST.id], behaviours: [behaviour] },
    },
  });
  const sound = { file: 'a.mp3', when: 'always', min: 20, max: 45, volume: 0.6 };

  it('wants the shortest wait no longer than the longest', () => {
    expect(tuningSchema.safeParse(withBehaviour(sound)).success).toBe(true);
    expect(tuningSchema.safeParse(withBehaviour({ ...sound, min: 30, max: 30 })).success).toBe(
      true,
    );
    expect(tuningSchema.safeParse(withBehaviour({ ...sound, min: 46 })).success).toBe(false);
  });

  it('rejects a volume past full, or a wait outside its range', () => {
    expect(tuningSchema.safeParse(withBehaviour({ ...sound, volume: 1.5 })).success).toBe(false);
    expect(tuningSchema.safeParse(withBehaviour({ ...sound, min: 0 })).success).toBe(false);
    expect(tuningSchema.safeParse(withBehaviour({ ...sound, max: 500 })).success).toBe(false);
  });
});
