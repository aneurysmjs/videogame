import { describe, expect, it } from 'vitest';
import type { Content, Loadout } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_DRONE,
  TEST_GRENADE_LAUNCHER,
  TEST_GUN,
  TEST_LASER,
  TEST_LAUNCHER,
} from '@/modules/game/lib/fixtures';
import { loadoutProblems } from '@/modules/game/lib/loadout';
import {
  keptLoadout,
  startingCharacter,
  startingLoadout,
} from '@/modules/loadout/lib/startingLoadout';
import { TEST_HIM, TEST_TWO_CHARACTERS } from '@/modules/loadout/lib/testCharacters';

const [player] = TEST_CONTENT.characters;
const content = TEST_CONTENT;
/** Her own drones: four of the test drone, as many as her slots. */
const OWN_DRONES = player.loadout.drones;
/** A loadout of hers carrying `weapons`, and flying her own drones. */
const hers = (...weapons: string[]): Loadout => ({
  character: player.id,
  weapons,
  drones: OWN_DRONES,
});
/** `n` of the test drone. */
const drones = (n: number) => Array.from({ length: n }, () => TEST_DRONE.id);

/** A second beam, made of fixture data, in her arsenal beside her laser. */
const CUTTER = { ...TEST_LASER, id: 'cutter', label: 'Cutter' };
const TWO_BEAMS: Content = {
  ...TEST_CONTENT,
  weapons: [...TEST_CONTENT.weapons, CUTTER],
  characters: [{ ...player, arsenal: [...player.arsenal, CUTTER.id] }],
};

describe('what of a pick still passes', () => {
  it('is all of a pick that passes', () => {
    expect(keptLoadout(hers(TEST_LASER.id, TEST_GUN.id), { content })).toEqual(
      hers(TEST_LASER.id, TEST_GUN.id),
    );
  });

  it('drops a weapon gone from her arsenal, keeping the rest in order', () => {
    expect(keptLoadout(hers('old-gun', TEST_LASER.id), { content })).toEqual(hers(TEST_LASER.id));
  });

  it('keeps her first weapons up to her cap, once it is lower', () => {
    const three = hers(TEST_LASER.id, TEST_GUN.id, TEST_LAUNCHER.id);

    expect(keptLoadout(three, { content })).toEqual(hers(TEST_LASER.id, TEST_GUN.id));
  });

  it('drops a weapon on a second key, and a second beam', () => {
    expect(keptLoadout(hers(TEST_LASER.id, TEST_LASER.id, TEST_GUN.id), { content })).toEqual(
      hers(TEST_LASER.id, TEST_GUN.id),
    );
    expect(keptLoadout(hers(TEST_LASER.id, CUTTER.id), { content: TWO_BEAMS })).toEqual(
      hers(TEST_LASER.id),
    );
  });

  it('is none when nothing is left, or the character is none of the content’s', () => {
    expect(keptLoadout(hers('old-gun'), { content })).toBeNull();
    expect(keptLoadout(hers(), { content })).toBeNull();
    expect(
      keptLoadout({ character: 'nobody', weapons: [TEST_GUN.id], drones: [] }, { content }),
    ).toBeNull();
  });

  it('drops a type of drone gone, and trims her drones to her slots', () => {
    const six = { ...hers(TEST_GUN.id), drones: ['gone', ...drones(5)] };

    expect(keptLoadout(six, { content })).toEqual(hers(TEST_GUN.id));
  });

  it('is none when her drones are too few, whatever her weapons', () => {
    expect(keptLoadout({ ...hers(TEST_GUN.id), drones: drones(3) }, { content })).toBeNull();
    expect(keptLoadout({ ...hers(TEST_GUN.id), drones: ['gone'] }, { content })).toBeNull();
  });

  it('always passes the rules, whatever it was kept from', () => {
    const picks = [
      hers(TEST_GUN.id, 'x', TEST_GUN.id, TEST_LAUNCHER.id, TEST_LASER.id),
      hers(TEST_GRENADE_LAUNCHER.id, TEST_GRENADE_LAUNCHER.id),
      hers('x', 'y', TEST_LASER.id),
    ];
    for (const pick of picks) {
      const kept = keptLoadout(pick, { content });
      expect(kept && loadoutProblems(kept, { content })).toEqual([]);
    }
  });
});

describe('the loadout the screen opens with', () => {
  it('is her saved pick when it passes', () => {
    const saved = { weapons: [TEST_LASER.id, TEST_LAUNCHER.id] };

    expect(startingLoadout({ content, character: player, saved })).toEqual(
      hers(TEST_LASER.id, TEST_LAUNCHER.id),
    );
  });

  it('is what of her saved pick still passes', () => {
    const saved = { weapons: ['old-gun', TEST_LAUNCHER.id, TEST_LAUNCHER.id] };

    expect(startingLoadout({ content, character: player, saved })).toEqual(hers(TEST_LAUNCHER.id));
  });

  it('is her own, whole, with no pick or none of it left', () => {
    const own = hers(...player.loadout.weapons);

    expect(startingLoadout({ content, character: player, saved: null })).toEqual(own);
    expect(
      startingLoadout({ content, character: player, saved: { weapons: ['old-gun'] } }),
    ).toEqual(own);
    expect(startingLoadout({ content, character: player, saved: { weapons: [] } })).toEqual(own);
  });

  it('is her own held to her cap when it is over it: her first two of four', () => {
    const four = [TEST_GUN.id, TEST_LAUNCHER.id, TEST_GRENADE_LAUNCHER.id, TEST_LASER.id];
    const over = { ...player, loadout: { ...player.loadout, weapons: four } };

    expect(
      startingLoadout({
        content: { ...content, characters: [over] },
        character: over,
        saved: null,
      }),
    ).toEqual(hers(TEST_GUN.id, TEST_LAUNCHER.id));
  });

  it('is none at all when nothing of hers passes either: the screen says it is too few', () => {
    const lost = { ...player, loadout: { ...player.loadout, weapons: ['gone'] } };

    expect(
      startingLoadout({
        content: { ...content, characters: [lost] },
        character: lost,
        saved: null,
      }),
    ).toEqual(hers());
  });
});

describe('the drones the screen opens with', () => {
  /** Her, with `slots` drones' slots and her own drones as many. */
  const withSlots = (slots: number) => {
    const her = {
      ...player,
      carries: { ...player.carries, drones: slots },
      loadout: { ...player.loadout, drones: drones(slots) },
    };

    return { her, content: { ...content, characters: [her] } };
  };
  const ownWeapons = player.loadout.weapons;

  it('are her own for a pick kept before drones were picked, with its weapons kept', () => {
    const saved = { weapons: [TEST_LASER.id] };

    expect(startingLoadout({ content, character: player, saved })).toEqual(hers(TEST_LASER.id));
  });

  it('are her saved ones when they pass', () => {
    const other = { ...TEST_DRONE, id: 'other', label: 'Other', order: 2 };
    const two: Content = { ...content, drones: [TEST_DRONE, other] };
    const picked = [other.id, TEST_DRONE.id, other.id, other.id];
    const saved = { weapons: [TEST_GUN.id], drones: picked };

    expect(startingLoadout({ content: two, character: player, saved }).drones).toEqual(picked);
  });

  it('are her saved ones trimmed to her slots, when she has fewer now', () => {
    const { her, content: fewer } = withSlots(2);
    const other = { ...TEST_DRONE, id: 'other', label: 'Other', order: 2 };
    const two: Content = { ...fewer, drones: [TEST_DRONE, other] };
    const saved = { weapons: [TEST_GUN.id], drones: [other.id, other.id, TEST_DRONE.id] };

    expect(startingLoadout({ content: two, character: her, saved }).drones).toEqual([
      other.id,
      other.id,
    ]);
  });

  it('are her own, her weapons kept, when the saved ones are too few or a type is gone', () => {
    const { her, content: more } = withSlots(6);
    const saved = { weapons: [TEST_LASER.id], drones: drones(4) };

    // More slots now than she had: four are too few for six.
    expect(startingLoadout({ content: more, character: her, saved })).toEqual({
      character: her.id,
      weapons: [TEST_LASER.id],
      drones: her.loadout.drones,
    });
    // A type gone leaves three of four.
    expect(
      startingLoadout({
        content,
        character: player,
        saved: { weapons: [TEST_LASER.id], drones: ['gone', ...drones(3)] },
      }),
    ).toEqual(hers(TEST_LASER.id));
    expect(
      startingLoadout({
        content,
        character: player,
        saved: { weapons: [TEST_LASER.id], drones: [] },
      }),
    ).toEqual(hers(TEST_LASER.id));
  });

  it('are her saved ones, with her own weapons, when none of the saved weapons is left', () => {
    const { her, content: fewer } = withSlots(2);
    const saved = { weapons: ['old-gun'], drones: drones(2) };

    expect(startingLoadout({ content: fewer, character: her, saved })).toEqual({
      character: her.id,
      weapons: ownWeapons,
      drones: drones(2),
    });
  });

  it('always pass, whatever was kept: the screen picks none yet, so it could say nothing of them', () => {
    const kept = [undefined, [], ['gone'], drones(3), drones(9), ['gone', ...drones(4)]];

    for (const saved of kept) {
      const loadout = startingLoadout({
        content,
        character: player,
        saved: { weapons: [TEST_GUN.id], drones: saved },
      });

      expect(loadoutProblems(loadout, { content })).toEqual([]);
    }
  });
});

describe('the character the screen opens on', () => {
  const content = TEST_TWO_CHARACTERS;

  it('is the one picked last, kept', () => {
    expect(startingCharacter({ content, saved: TEST_HIM.id })).toBe(TEST_HIM);
  });

  it('is the first when the one picked last is gone from the content', () => {
    expect(startingCharacter({ content, saved: 'gone' })).toBe(player);
    expect(startingCharacter({ content: TEST_CONTENT, saved: TEST_HIM.id })).toBe(player);
  });

  it('is the first with none picked', () => {
    expect(startingCharacter({ content, saved: null })).toBe(player);
  });
});
