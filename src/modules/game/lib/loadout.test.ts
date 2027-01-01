import { describe, expect, it } from 'vitest';
import { CONTENT } from '@/modules/game/infra/content';
import type { CharacterDefinition, Content, Loadout } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_DRONE,
  TEST_GRENADE_LAUNCHER,
  TEST_GUN,
  TEST_LASER,
  TEST_LAUNCHER,
  TEST_RIFLE,
} from '@/modules/game/lib/fixtures';
import {
  characterOf,
  defaultCharacter,
  defaultLoadout,
  findCharacter,
  loadoutProblems,
  loadoutRulesOf,
  playedLoadout,
} from '@/modules/game/lib/loadout';
import { putInSlot, removeFromSlot, swapSlots } from '@/modules/game/lib/slots';

const [player] = TEST_CONTENT.characters;

/** A loadout of hers carrying `weapons`, in key order, and flying her own drones. */
function picking(weapons: readonly string[]): Loadout {
  return { character: player.id, weapons, drones: player.loadout.drones };
}

/** `TEST_CONTENT` with her definition changed. */
function withHer(changes: Partial<CharacterDefinition>): Content {
  return { ...TEST_CONTENT, characters: [{ ...player, ...changes }] };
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

  it('find each of several characters, and name them all when the one asked for is none', () => {
    const second = { ...player, id: 'second', label: 'Second', order: player.order + 1 };
    const two = { characters: [player, second] };

    expect(findCharacter(two, second.id)).toBe(second);
    expect(characterOf(two, player.id)).toBe(player);
    expect(() => characterOf(two, 'someone')).toThrow(
      `No character "someone" (there are "${player.id}", "second").`,
    );
  });
});

describe('defaultCharacter', () => {
  it('is the first by order, whatever the order of the list', () => {
    const before = { ...player, id: 'before', order: player.order - 1 };

    expect(defaultCharacter(TEST_CONTENT)).toBe(player);
    expect(defaultCharacter({ characters: [player, before] })).toBe(before);
  });

  it('is a mistake with no character at all, and says so', () => {
    expect(() => defaultCharacter({ characters: [] })).toThrow('There is no character');
  });
});

describe('defaultLoadout', () => {
  it('is her file’s own loadout, as hers', () => {
    expect(defaultLoadout(player)).toEqual({
      character: player.id,
      weapons: player.loadout.weapons,
      drones: player.loadout.drones,
    });
  });
});

describe('loadoutRulesOf', () => {
  it('lets her pick one weapon to as many as she carries, each on one key, on her keys in order', () => {
    expect(loadoutRulesOf(player).weapons).toEqual({
      min: 1,
      max: player.carries.weapons,
      distinct: true,
      ordered: true,
    });
    expect(loadoutRulesOf({ carries: { weapons: 3, drones: 2, charges: 0 } }).weapons.max).toBe(3);
  });

  it('lets her fly as many drones as her slots, no fewer, a type in any of them, in no order', () => {
    expect(player.carries.drones).toBe(4);
    expect(loadoutRulesOf(player).drones).toEqual({
      min: 4,
      max: 4,
      distinct: false,
      ordered: false,
    });
    expect(loadoutRulesOf({ carries: { weapons: 2, drones: 2, charges: 0 } }).drones).toEqual({
      min: 2,
      max: 2,
      distinct: false,
      ordered: false,
    });
    expect(loadoutRulesOf({ carries: { weapons: 2, drones: 0, charges: 0 } }).drones).toMatchObject(
      {
        min: 0,
        max: 0,
      },
    );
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

  it('holds a pick to her cap, from her file: four of hers are over it, and her own keeps to it', () => {
    const four = picking([TEST_GUN.id, TEST_LAUNCHER.id, TEST_GRENADE_LAUNCHER.id, TEST_LASER.id]);

    expect(check(four)).toEqual([
      {
        part: 'weapons',
        check: 'tooMany',
        items: [],
        message: `The loadout carries 4 weapons: "${player.id}" carries 1 to 2, one a key.`,
      },
    ]);
    // A cap of four is her keys: the four keep to it.
    expect(check(four, withHer({ carries: { ...player.carries, weapons: 4 } }))).toEqual([]);
    expect(check(defaultLoadout(player))).toEqual([]);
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
    expect(
      check({ character: 'someone', weapons: [TEST_RIFLE.id, TEST_RIFLE.id], drones: ['medic'] }),
    ).toEqual([
      {
        part: 'character',
        check: 'unknown',
        items: ['someone'],
        message: `The loadout is for "someone", who is no character (there is "${player.id}").`,
      },
    ]);
  });

  it('gives every problem, worded as asked', () => {
    const problems = loadoutProblems(picking([TEST_RIFLE.id, TEST_RIFLE.id, TEST_GUN.id]), {
      content: TEST_CONTENT,
      named: 'Her pick',
    });

    expect(problems.map(({ check: each }) => each)).toEqual(['tooMany', 'notOffered', 'repeated']);
    expect(problems.every(({ message }) => message.startsWith('Her pick carries'))).toBe(true);
  });

  describe('her drones', () => {
    const one = TEST_DRONE.id;
    const flying = (drones: string[]): Loadout => ({ ...picking([TEST_GUN.id]), drones });
    const howMany = (count: number, check: 'tooFew' | 'tooMany', slots: number | 'none' = 4) => ({
      part: 'drones',
      check,
      items: [],
      message: `The loadout flies ${count} ${count === 1 ? 'drone' : 'drones'}: "${player.id}" flies ${slots}.`,
    });

    it('finds nothing wrong with as many as her slots, one type in all of them', () => {
      expect(player.carries.drones).toBe(4);
      expect(check(flying([one, one, one, one]))).toEqual([]);
    });

    it('wants as many as her slots, no fewer: she always flies a full squad', () => {
      expect(check(flying([one, one, one]))).toEqual([howMany(3, 'tooFew')]);
      expect(check(flying([]))).toEqual([howMany(0, 'tooFew')]);
    });

    it('and no more', () => {
      expect(check(flying([one, one, one, one, one]))).toEqual([howMany(5, 'tooMany')]);
    });

    it('wants each a type of drone there is', () => {
      expect(check(flying([one, one, one, 'medic']))).toEqual([
        {
          part: 'drones',
          check: 'notOffered',
          items: ['medic'],
          message: 'The loadout flies "medic", which is no type of drone in content/drones/.',
        },
      ]);
    });

    it('lets a type come again, in any order: a bag', () => {
      const other = { ...TEST_DRONE, id: 'other', label: 'Other', order: 2 };
      const content = { ...TEST_CONTENT, drones: [TEST_DRONE, other] };

      expect(check(flying([other.id, one, other.id, other.id]), content)).toEqual([]);
      expect(check(flying([one, other.id, one, one]), content)).toEqual([]);
    });

    it('wants none of a character with no slots, and finds one too many', () => {
      const none = withHer({ carries: { ...player.carries, drones: 0 } });

      expect(check(flying([]), none)).toEqual([]);
      expect(check(flying([one]), none)).toEqual([howMany(1, 'tooMany', 'none')]);
    });

    it('checks each part on its own, each problem naming its part', () => {
      const problems = loadoutProblems(
        { character: player.id, weapons: [TEST_GUN.id, TEST_GUN.id], drones: [one, 'medic'] },
        { content: TEST_CONTENT, named: 'Her pick' },
      );

      expect(problems.map(({ part, check: each }) => [part, each])).toEqual([
        ['weapons', 'repeated'],
        ['drones', 'tooFew'],
        ['drones', 'notOffered'],
      ]);
      expect(problems[1].message).toBe(`Her pick flies 2 drones: "${player.id}" flies 4.`);
    });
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

      expect(check(picking(weapons))).toEqual([]);
    }
    expect(weapons).toEqual([TEST_GUN.id]);
  });

  function check(loadout: Loadout) {
    return loadoutProblems(loadout, { content: TEST_CONTENT });
  }
});

describe('playedLoadout', () => {
  it('is the pick, if she may play it', () => {
    const pick = picking([TEST_LASER.id]);

    expect(playedLoadout(pick, TEST_CONTENT)).toEqual({ loadout: pick, problems: [] });
  });

  it('is her character’s own for a pick she may not play, with what was wrong', () => {
    const { loadout, problems } = playedLoadout(picking([TEST_RIFLE.id]), TEST_CONTENT);

    expect(loadout).toEqual(defaultLoadout(player));
    expect(problems).toEqual(loadoutProblems(picking([TEST_RIFLE.id]), { content: TEST_CONTENT }));
    expect(problems).not.toEqual([]);
  });

  it('is the first character’s own for a character there is not', () => {
    const pick = { ...picking([TEST_LASER.id]), character: 'nobody' };

    expect(playedLoadout(pick, TEST_CONTENT).loadout).toEqual(defaultLoadout(player));
  });

  it('is one she may play for every character there is', () => {
    for (const character of CONTENT.characters) {
      const broken = { character: character.id, weapons: [], drones: [] };
      const { loadout } = playedLoadout(broken, CONTENT);

      expect(loadout.character).toBe(character.id);
      expect(loadoutProblems(loadout, { content: CONTENT }), character.id).toEqual([]);
    }
  });
});
