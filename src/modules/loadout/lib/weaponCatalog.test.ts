import { describe, expect, it } from 'vitest';
import type { Content } from '@/modules/game/lib/content';
import {
  TEST_C4,
  TEST_CANNON,
  TEST_CONTENT,
  TEST_GRENADE_LAUNCHER,
  TEST_GUN,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_SAPPER,
  TEST_SAPPER_CONTENT,
  TEST_TUNING,
  TEST_FRAG_GRENADE,
} from '@/modules/game/lib/fixtures';
import { tunedWeapon } from '@/modules/game/lib/weaponRegistry';
import { groupsOf } from '@/modules/loadout/lib/catalog';
import {
  GROUP_OF,
  WEAPON_PROBLEM_KEYS,
  weaponCatalog,
  weaponPickProblems,
} from '@/modules/loadout/lib/weaponCatalog';
import { weaponStats } from '@/modules/loadout/lib/weaponStats';

const [player] = TEST_CONTENT.characters;
const catalogOf = (content: Content) =>
  weaponCatalog({ content, character: content.characters[0], tuning: TEST_TUNING });

/** A second beam, made of fixture data, in her arsenal beside her laser. */
const CUTTER = { ...TEST_LASER, id: 'cutter', label: 'Cutter' };
const TWO_BEAMS: Content = {
  ...TEST_CONTENT,
  weapons: [...TEST_CONTENT.weapons, CUTTER],
  characters: [{ ...player, arsenal: [...player.arsenal, CUTTER.id] }],
};

describe('her weapons as a catalog', () => {
  it('are her arsenal, in its order, each by its id and label', () => {
    const { items } = catalogOf(TEST_CONTENT);

    expect(items.map(({ id }) => id)).toEqual(player.arsenal);
    expect(items.map(({ label }) => label)).toEqual([
      TEST_GUN.label,
      TEST_LAUNCHER.label,
      TEST_GRENADE_LAUNCHER.label,
      TEST_LASER.label,
    ]);
  });

  it('are shown in the groups of what they fire: rifles, launchers, energy', () => {
    const groups = groupsOf(catalogOf(TEST_CONTENT));

    expect(groups.map(({ category, items }) => [category, items.map(({ id }) => id)])).toEqual([
      ['rifles', [TEST_GUN.id]],
      ['launchers', [TEST_LAUNCHER.id, TEST_GRENADE_LAUNCHER.id]],
      ['energy', [TEST_LASER.id]],
    ]);
    expect(GROUP_OF).toEqual({
      hitscan: 'rifles',
      shots: 'rifles',
      rockets: 'launchers',
      grenades: 'launchers',
      planted: 'explosives',
      beam: 'energy',
    });
  });

  it('show what she plants among the explosives', () => {
    const groups = groupsOf(
      weaponCatalog({
        content: TEST_SAPPER_CONTENT,
        character: TEST_SAPPER,
        tuning: TEST_TUNING,
      }),
    );

    expect(groups.map(({ category, items }) => [category, items.map(({ id }) => id)])).toEqual([
      ['rifles', [TEST_GUN.id]],
      ['explosives', [TEST_C4.id]],
    ]);
  });

  it('show what she throws by hand among the explosives, not the launchers', () => {
    const [her] = TEST_CONTENT.characters;
    const content = {
      ...TEST_CONTENT,
      weapons: [...TEST_CONTENT.weapons, TEST_FRAG_GRENADE],
      characters: [{ ...her, arsenal: [...her.arsenal, TEST_FRAG_GRENADE.id] }],
    };
    const groups = groupsOf(catalogOf(content));

    expect(groups.map(({ category }) => category)).toEqual([
      'rifles',
      'launchers',
      'explosives',
      'energy',
    ]);
    expect(groups[2].items.map(({ id }) => id)).toEqual([TEST_FRAG_GRENADE.id]);
  });

  it('carry each weapon’s numbers as the tuning has it', () => {
    const [gun] = catalogOf(TEST_CONTENT).items;
    const tuning = {
      ...TEST_TUNING,
      weapons: { ...TEST_TUNING.weapons, [TEST_GUN.id]: { speed: 90, damage: 7 } },
    };
    const [retuned] = weaponCatalog({ content: TEST_CONTENT, character: player, tuning }).items;

    expect(gun.stats).toEqual(weaponStats(tunedWeapon(TEST_GUN, TEST_TUNING)));
    expect(retuned.stats).toMatchObject({ damage: 7, shotSpeed: 90 });
  });

  it('leave out a weapon of her arsenal with no file', () => {
    const content = {
      ...TEST_CONTENT,
      characters: [{ ...player, arsenal: ['gone', TEST_LASER.id] }],
    };

    expect(catalogOf(content).items.map(({ id }) => id)).toEqual([TEST_LASER.id]);
  });
});

describe('a pick’s problems, worded for a player', () => {
  const params = { content: TEST_CONTENT, character: player.id };

  it('are none for a pick she may play', () => {
    expect(weaponPickProblems([TEST_LASER.id, TEST_GUN.id], params)).toEqual([]);
    expect(weaponPickProblems([TEST_LAUNCHER.id], params)).toEqual([]);
  });

  it('say none is picked', () => {
    expect(weaponPickProblems([], params)).toEqual([
      { message: 'loadout.problem.none_picked', count: 1, items: [] },
    ]);
  });

  it('say she carries more than her cap, counting it', () => {
    const three = [TEST_GUN.id, TEST_LAUNCHER.id, TEST_LASER.id];

    expect(weaponPickProblems(three, params)).toEqual([
      { message: 'loadout.problem.over_cap', count: player.carries.weapons, items: [] },
    ]);
  });

  it('name a weapon not hers by its label, or by its id with no file', () => {
    expect(weaponPickProblems([TEST_CANNON.id, 'gone'], params)).toEqual([
      { message: 'loadout.problem.not_offered', items: [TEST_CANNON.label] },
      { message: 'loadout.problem.not_offered', items: ['gone'] },
    ]);
  });

  it('name a weapon on two keys', () => {
    expect(weaponPickProblems([TEST_LASER.id, TEST_LASER.id], params)).toEqual([
      { message: 'loadout.problem.repeated', items: [TEST_LASER.label] },
    ]);
  });

  it('name the weapons that fire a beam, two of them carried', () => {
    expect(
      weaponPickProblems([TEST_LASER.id, CUTTER.id], {
        content: TWO_BEAMS,
        character: player.id,
      }),
    ).toEqual([{ message: 'loadout.problem.beams', items: [TEST_LASER.label, CUTTER.label] }]);
  });

  it('say a character there is not cannot be played, and nothing else', () => {
    expect(
      weaponPickProblems([TEST_CANNON.id], { content: TEST_CONTENT, character: 'nobody' }),
    ).toEqual([{ message: 'loadout.problem.unknown', items: ['nobody'] }]);
  });

  it('have words for every check the rules make', () => {
    expect(Object.keys(WEAPON_PROBLEM_KEYS).sort()).toEqual([
      'beams',
      'notOffered',
      'repeated',
      'tooFew',
      'tooMany',
      'unknown',
    ]);
  });
});
