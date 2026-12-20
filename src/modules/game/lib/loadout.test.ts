import { describe, expect, it } from 'vitest';
import type { Content, Loadout } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_GRENADE_LAUNCHER,
  TEST_GUN,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_RIFLE,
} from '@/modules/game/lib/fixtures';
import {
  characterOf,
  defaultLoadout,
  defaultLoadoutProblems,
  findCharacter,
  loadoutProblems,
  loadoutRulesOf,
} from '@/modules/game/lib/loadout';
import { putInSlot, removeFromSlot, swapSlots } from '@/modules/game/lib/slots';

const { player } = TEST_CONTENT;

/** A loadout of hers carrying `weapons`, in key order. */
function picking(weapons: string[]): Loadout {
  return { character: player.id, weapons };
}

/** `TEST_CONTENT` with her definition changed. */
function withHer(changes: Partial<Content['player']>): Content {
  return { ...TEST_CONTENT, player: { ...player, ...changes } };
}

describe('findCharacter and characterOf', () => {
  it('find the character by her id, the very definition', () => {
    expect(findCharacter(TEST_CONTENT, player.id)).toBe(player);
    expect(characterOf(TEST_CONTENT, player.id)).toBe(player);
  });

  it('find none of another id: findCharacter says null, characterOf throws naming who there is', () => {
    expect(findCharacter(TEST_CONTENT, 'someone')).toBeNull();
    expect(() => characterOf(TEST_CONTENT, 'someone')).toThrow(
      `No character "someone" (there is "${player.id}").`,
    );
  });
});

describe('defaultLoadout', () => {
  it('is her file’s own loadout, as hers', () => {
    expect(defaultLoadout(player)).toEqual({
      character: player.id,
      weapons: player.loadout.weapons,
    });
  });
});

describe('loadoutRulesOf', () => {
  it('lets her pick one weapon to as many as she carries, each on one key, on her keys in order', () => {
    expect(loadoutRulesOf(player)).toEqual({
      weapons: { min: 1, max: player.carries.weapons, distinct: true, ordered: true },
    });
    expect(loadoutRulesOf({ carries: { weapons: 3 } }).weapons.max).toBe(3);
  });
});

describe('loadoutProblems', () => {
  const check = (loadout: Loadout, content: Content = TEST_CONTENT) =>
    loadoutProblems(loadout, { content });

  it('finds nothing wrong with one or two of her weapons, any of them on any key', () => {
    expect(player.carries.weapons).toBe(2);
    expect(check(picking([TEST_GUN.id]))).toEqual([]);
    expect(check(picking([TEST_LASER.id]))).toEqual([]);
    expect(check(picking([TEST_GUN.id, TEST_LAUNCHER.id]))).toEqual([]);
    expect(check(picking([TEST_LASER.id, TEST_GRENADE_LAUNCHER.id]))).toEqual([]);
  });

  it('holds a pick to her cap, from her file: her own loadout of four is over it', () => {
    expect(check(defaultLoadout(player))).toEqual([
      {
        part: 'weapons',
        check: 'tooMany',
        items: [],
        message: `The loadout carries 4 weapons: "${player.id}" carries 1 to 2, one a key.`,
      },
    ]);
    // A cap of four is her keys: her own loadout keeps to it.
    expect(check(defaultLoadout(player), withHer({ carries: { weapons: 4 } }))).toEqual([]);
  });

  it('wants one weapon at least: she always has one in her hand', () => {
    expect(check(picking([]))).toEqual([
      {
        part: 'weapons',
        check: 'tooFew',
        items: [],
        message: `The loadout carries 0 weapons: "${player.id}" carries 1 to 2, one a key.`,
      },
    ]);
  });

  it('wants her weapons from her arsenal, each on one key', () => {
    expect(check(picking([TEST_GUN.id, TEST_RIFLE.id]))).toEqual([
      {
        part: 'weapons',
        check: 'notOffered',
        items: [TEST_RIFLE.id],
        message: `The loadout carries "${TEST_RIFLE.id}", which is not in the arsenal of "${player.id}".`,
      },
    ]);
    expect(check(picking([TEST_GUN.id, TEST_GUN.id]))).toEqual([
      {
        part: 'weapons',
        check: 'repeated',
        items: [TEST_GUN.id],
        message: `The loadout carries "${TEST_GUN.id}" on more than one key: a weapon is on one key only (what it has been through is kept by its id, so the keys would share one cooldown and one magazine).`,
      },
    ]);
  });

  it('wants one beam at most: her beam is one', () => {
    const second = { ...TEST_LASER, id: 'second-laser' };
    const content = {
      ...withHer({ arsenal: [...player.arsenal, second.id] }),
      weapons: [...TEST_CONTENT.weapons, second],
    };

    expect(check(picking([TEST_LASER.id, second.id]), content)).toEqual([
      {
        part: 'weapons',
        check: 'beams',
        items: [TEST_LASER.id, second.id],
        message: `The loadout carries 2 weapons that fire a beam (${TEST_LASER.id}, ${second.id}): she has one beam, so one of them at most.`,
      },
    ]);
    expect(check(picking([TEST_GUN.id, second.id]), content)).toEqual([]);
  });

  it('says only who is not there for a character the content does not have', () => {
    expect(check({ character: 'someone', weapons: [TEST_RIFLE.id, TEST_RIFLE.id] })).toEqual([
      {
        part: 'character',
        check: 'unknown',
        items: ['someone'],
        message: `The loadout is for "someone", who is no character (there is "${player.id}").`,
      },
    ]);
  });

  it('gives every problem, worded as asked, and holds to the rules it is given', () => {
    const problems = loadoutProblems(picking([TEST_RIFLE.id, TEST_RIFLE.id, TEST_GUN.id]), {
      content: TEST_CONTENT,
      named: 'Her pick',
    });

    expect(problems.map(({ check: each }) => each)).toEqual(['tooMany', 'notOffered', 'repeated']);
    expect(problems.every(({ message }) => message.startsWith('Her pick carries'))).toBe(true);
    expect(
      loadoutProblems(picking([TEST_GUN.id, TEST_LAUNCHER.id, TEST_LASER.id]), {
        content: TEST_CONTENT,
        rules: loadoutRulesOf({ carries: { weapons: 3 } }),
      }),
    ).toEqual([]);
  });

  it('takes a loadout whole: a field it does not read yet (her drones) changes nothing', () => {
    const pick = picking([TEST_GUN.id, TEST_LASER.id]);
    const withDrones = { ...pick, drones: ['scout', 'scout'] };

    expect(check(withDrones)).toEqual(check(pick));
  });
});

describe('a pick made with the slots’ edits, under her rules', () => {
  const rules = loadoutRulesOf(player).weapons;

  it('stays one she may play with, whatever is put, swapped or taken out', () => {
    let weapons: readonly string[] = [TEST_GUN.id];
    const edits = [
      (from: readonly string[]) => putInSlot(from, { item: TEST_LASER.id, slot: 1, rules }),
      (from: readonly string[]) => putInSlot(from, { item: TEST_LASER.id, slot: 0, rules }),
      (from: readonly string[]) => swapSlots(from, { rules }),
      (from: readonly string[]) => putInSlot(from, { item: TEST_LAUNCHER.id, slot: 1, rules }),
      (from: readonly string[]) =>
        putInSlot(from, { item: TEST_GRENADE_LAUNCHER.id, slot: 3, rules }),
      (from: readonly string[]) => removeFromSlot(from, 0),
      (from: readonly string[]) => putInSlot(from, { item: TEST_GUN.id, slot: 0, rules }),
    ];

    for (const edit of edits) {
      weapons = edit(weapons);

      expect(check({ character: player.id, weapons })).toEqual([]);
    }
    expect(weapons).toEqual([TEST_GUN.id]);
  });

  function check(loadout: Loadout) {
    return loadoutProblems(loadout, { content: TEST_CONTENT });
  }
});

describe('defaultLoadoutProblems', () => {
  it('finds nothing wrong with the fixtures: her own four keep to her keys, though over her cap', () => {
    expect(player.loadout.weapons.length).toBeGreaterThan(player.carries.weapons);
    expect(defaultLoadoutProblems(TEST_CONTENT)).toEqual([]);
  });

  it('holds her own loadout to her keys and her arsenal, naming it as hers', () => {
    const five = withHer({
      arsenal: [...player.arsenal, TEST_RIFLE.id],
      loadout: { weapons: [...player.arsenal, TEST_RIFLE.id] },
    });

    expect(defaultLoadoutProblems(five)).toEqual([
      `The player's loadout carries 5 weapons: "${player.id}" carries 1 to 4, one a key.`,
    ]);
    expect(defaultLoadoutProblems(withHer({ loadout: { weapons: [TEST_RIFLE.id] } }))).toEqual([
      `The player's loadout carries "${TEST_RIFLE.id}", which is not in the arsenal of "${player.id}".`,
    ]);
  });
});
