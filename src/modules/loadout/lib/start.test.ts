import { describe, expect, it } from 'vitest';
import type { Loadout } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_GUN,
  TEST_HER_FOUR,
  TEST_LASER,
  TEST_RIFLE,
} from '@/modules/game/lib/fixtures';
import { startable } from '@/modules/loadout/lib/start';
import { startingLoadout } from '@/modules/loadout/lib/startingLoadout';

const content = TEST_CONTENT;
const [player] = content.characters;

/** A pick of hers carrying `weapons`, in key order, and flying her own drones. */
function hers(...weapons: string[]): Loadout {
  return { character: player.id, weapons, drones: player.loadout.drones };
}

describe('what Start does', () => {
  it('starts a game with a pick that keeps to her rules: the very pick', () => {
    const pick = hers(TEST_LASER.id, TEST_GUN.id);

    expect(startable(pick, { content })).toBe(pick);
    expect(startable(hers(TEST_GUN.id), { content })).toEqual(hers(TEST_GUN.id));
  });

  it('starts nothing with a pick of none: she needs a weapon in her hand', () => {
    expect(startable(hers(), { content })).toBeNull();
  });

  it('starts nothing with a pick her rules refuse, whatever made it', () => {
    expect(startable(TEST_HER_FOUR, { content })).toBeNull();
    expect(startable(hers(TEST_RIFLE.id), { content })).toBeNull();
    expect(startable(hers(TEST_GUN.id, TEST_GUN.id), { content })).toBeNull();
    expect(
      startable({ character: 'someone', weapons: [TEST_GUN.id], drones: [] }, { content }),
    ).toBeNull();
  });

  it('starts nothing with drones that do not fill her slots, or a type there is not', () => {
    const [one] = player.loadout.drones;

    expect(startable({ ...hers(TEST_GUN.id), drones: [one] }, { content })).toBeNull();
    expect(startable({ ...hers(TEST_GUN.id), drones: [] }, { content })).toBeNull();
    expect(
      startable({ ...hers(TEST_GUN.id), drones: ['medic', one, one, one] }, { content }),
    ).toBeNull();
  });

  it('starts a game with a kept pick whose drones went bad: it opens on her own', () => {
    for (const drones of [['medic'], [], ['medic', 'medic', 'medic', 'medic']]) {
      const opened = startingLoadout({
        content,
        character: player,
        saved: { weapons: [TEST_LASER.id], drones },
      });

      expect(startable(opened, { content })).toEqual(hers(TEST_LASER.id));
    }
  });
});
