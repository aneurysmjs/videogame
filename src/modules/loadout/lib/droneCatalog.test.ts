import { describe, expect, it } from 'vitest';
import { getI18n } from '@/lib/i18n';
import type { Content } from '@/modules/game/lib/content';
import { droneKindsOf } from '@/modules/game/lib/droneKinds';
import { DRONE_SETTINGS_READ } from '@/modules/game/lib/drones';
import {
  TEST_DRONE,
  TEST_MEDIC,
  TEST_MEDIC_CONTENT,
  TEST_TUNING,
} from '@/modules/game/lib/fixtures';
import type { Tuning } from '@/modules/game/lib/tuning';
import { groupsOf } from '@/modules/loadout/lib/catalog';
import {
  DRONE_CAPABILITY_KEYS,
  DRONE_PROBLEM_KEYS,
  droneCatalog,
  droneLines,
  dronePickProblems,
  dronesCounted,
} from '@/modules/loadout/lib/droneCatalog';
import { droneStats } from '@/modules/loadout/lib/droneStats';

const [player] = TEST_MEDIC_CONTENT.characters;
const catalogOf = (content: Content, tuning: Tuning = TEST_TUNING) =>
  droneCatalog({ content, tuning });

/** A third type, of fixture data: a scout (recon), between the two in order. */
const SCOUT = { ...TEST_DRONE, id: 'test-scout', label: 'Test scout', role: 'recon' as const };
const THREE_TYPES: Content = {
  ...TEST_MEDIC_CONTENT,
  drones: [TEST_DRONE, SCOUT, TEST_MEDIC],
};

describe('her drones as a catalog', () => {
  it('are every type of drone, in its order, each by its id and label', () => {
    const { items } = catalogOf(THREE_TYPES);

    expect(items.map(({ id }) => id)).toEqual([TEST_DRONE.id, SCOUT.id, TEST_MEDIC.id]);
    expect(items.map(({ label }) => label)).toEqual([
      TEST_DRONE.label,
      SCOUT.label,
      TEST_MEDIC.label,
    ]);
  });

  it('are shown in the groups of their roles, in the roles’ order, an empty one left out', () => {
    const groups = groupsOf(catalogOf(THREE_TYPES));

    expect(groups.map(({ category, items }) => [category, items.map(({ id }) => id)])).toEqual([
      ['assault', [TEST_DRONE.id]],
      ['support', [TEST_MEDIC.id]],
      ['recon', [SCOUT.id]],
    ]);
  });

  it('carry each type’s numbers as the tuning has them', () => {
    const tuning: Tuning = {
      ...TEST_TUNING,
      drones: { [TEST_DRONE.id]: { ...TEST_TUNING.drones[TEST_DRONE.id], range: 18 } },
    };
    const [sentinel, medic] = catalogOf(TEST_MEDIC_CONTENT).items;
    const [retuned] = catalogOf(TEST_MEDIC_CONTENT, tuning).items;
    const kinds = droneKindsOf({ content: TEST_MEDIC_CONTENT, tuning: TEST_TUNING });

    expect(sentinel.stats).toEqual(droneStats(kinds[TEST_DRONE.id]));
    expect(Object.keys(sentinel.stats)).toEqual(['damage', 'fireRate', 'shotSpeed', 'range']);
    const { repairRate, repairRange } = TEST_MEDIC.tuning;
    expect(medic.stats).toEqual({ repairRate, repairRange });
    expect(retuned.stats).toMatchObject({ range: 18 });
  });

  it('say what each type does, a line for each of its capabilities', () => {
    const [sentinel, medic] = catalogOf(TEST_MEDIC_CONTENT).items;

    expect(sentinel.lines).toEqual([
      'loadout.capability.orbit',
      'loadout.capability.nearest',
      'loadout.capability.lift',
    ]);
    expect(medic.lines).toEqual([
      'loadout.capability.follow',
      'loadout.capability.none',
      'loadout.capability.repair',
    ]);
  });
});

describe('what a type does', () => {
  it('is its movement, its targeting, what it stops, then each ability, a line each', () => {
    expect(
      droneLines({
        movement: { kind: 'follow' },
        targeting: { kind: 'nearest' },
        interceptors: [{ kind: 'bullets' }, { kind: 'projectiles' }],
        abilities: [{ kind: 'repair' }, { kind: 'lift' }],
      }),
    ).toEqual([
      'loadout.capability.follow',
      'loadout.capability.nearest',
      'loadout.capability.bullets',
      'loadout.capability.projectiles',
      'loadout.capability.repair',
      'loadout.capability.lift',
    ]);
    expect(droneLines({ ...TEST_DRONE, abilities: [] })).toHaveLength(2);
  });

  it('has words for every kind of capability, in every language a player reads', () => {
    expect(Object.keys(DRONE_CAPABILITY_KEYS).sort()).toEqual(
      Object.keys(DRONE_SETTINGS_READ).sort(),
    );
    for (const key of Object.values(DRONE_CAPABILITY_KEYS)) {
      for (const locale of ['en', 'es', 'ru'] as const) {
        expect(getI18n(locale).exists(key)).toBe(true);
      }
    }
    expect(getI18n('en').t(DRONE_CAPABILITY_KEYS.repair)).toBe('Repairs you while you are hurt');
  });
});

describe('the types of a pick, counted', () => {
  const content = TEST_MEDIC_CONTENT;

  it('are each type once, in the content’s order, with the slots it fills', () => {
    expect(dronesCounted([TEST_MEDIC.id, TEST_DRONE.id, TEST_MEDIC.id], { content })).toEqual([
      { label: TEST_DRONE.label, count: 1 },
      { label: TEST_MEDIC.label, count: 2 },
    ]);
    expect(dronesCounted([TEST_DRONE.id, TEST_DRONE.id], { content })).toEqual([
      { label: TEST_DRONE.label, count: 2 },
    ]);
  });

  it('are none for none, and leave out a type there is not', () => {
    expect(dronesCounted([], { content })).toEqual([]);
    expect(dronesCounted(['gone', TEST_MEDIC.id], { content })).toEqual([
      { label: TEST_MEDIC.label, count: 1 },
    ]);
  });
});

describe('a pick’s problems with her drones, worded for a player', () => {
  /** Him: two slots. */
  const him = { ...player, id: 'test-him', carries: { ...player.carries, drones: 2 } };
  const content: Content = { ...TEST_MEDIC_CONTENT, characters: [player, him] };
  const params = { content, character: him.id };

  it('are none for a pick she may play: every slot filled, a type in any of them', () => {
    expect(dronePickProblems([TEST_DRONE.id, TEST_MEDIC.id], params)).toEqual([]);
    expect(dronePickProblems([TEST_MEDIC.id, TEST_MEDIC.id], params)).toEqual([]);
  });

  it('say a slot is empty, counting her slots', () => {
    expect(dronePickProblems([TEST_MEDIC.id], params)).toEqual([
      { message: 'loadout.drones.problem.unfilled', count: 2, items: [] },
    ]);
    expect(dronePickProblems([], { content, character: player.id })).toEqual([
      { message: 'loadout.drones.problem.unfilled', count: player.carries.drones, items: [] },
    ]);
  });

  it('say she flies more than her slots, counting them', () => {
    const three = [TEST_DRONE.id, TEST_DRONE.id, TEST_MEDIC.id];

    expect(dronePickProblems(three, params)).toEqual([
      { message: 'loadout.drones.problem.over_slots', count: 2, items: [] },
    ]);
  });

  it('name a type there is not by its id', () => {
    expect(dronePickProblems(['gone', TEST_MEDIC.id], params)).toEqual([
      { message: 'loadout.drones.problem.not_offered', items: ['gone'] },
    ]);
  });

  it('leave her weapons out, and a character there is not to her weapons’ sentence', () => {
    expect(dronePickProblems([TEST_DRONE.id, TEST_DRONE.id], params)).toEqual([]);
    expect(dronePickProblems([TEST_DRONE.id], { content, character: 'nobody' })).toEqual([]);
  });

  it('have words for every check a slot makes, in every language a player reads', () => {
    expect(Object.keys(DRONE_PROBLEM_KEYS).sort()).toEqual([
      'notOffered',
      'repeated',
      'tooFew',
      'tooMany',
    ]);
    for (const key of Object.values(DRONE_PROBLEM_KEYS)) {
      for (const locale of ['en', 'es', 'ru'] as const) {
        expect(getI18n(locale).exists(key)).toBe(true);
      }
    }
  });
});
