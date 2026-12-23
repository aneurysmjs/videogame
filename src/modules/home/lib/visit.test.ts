import { describe, expect, it } from 'vitest';
import type { Loadout } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_GUN, TEST_LASER } from '@/modules/game/lib/fixtures';
import {
  changeLoadout,
  NEW_VISIT,
  playedLoadout,
  startGame,
  type Visit,
} from '@/modules/home/lib/visit';

const [HER] = TEST_CONTENT.characters;
const picked: Loadout = {
  character: HER.id,
  weapons: [TEST_LASER.id, TEST_GUN.id],
  drones: HER.loadout.drones,
};

describe('a visit to /', () => {
  it('opens on the setup screen, with no game', () => {
    expect(NEW_VISIT).toEqual({ screen: 'setup' });
    expect(playedLoadout(NEW_VISIT)).toBeUndefined();
  });

  it('plays the loadout Start was pressed with, until the loadout is changed', () => {
    const playing = startGame(NEW_VISIT, picked);

    expect(playing).toEqual({ screen: 'game', loadout: picked });
    expect(playedLoadout(playing)).toBe(picked);
    expect(changeLoadout(playing)).toEqual(NEW_VISIT);
  });

  it('goes back to the screen from wherever it is, and starts any game from there', () => {
    const visits: Visit[] = [NEW_VISIT, startGame(NEW_VISIT, picked)];
    const other = { ...picked, weapons: [TEST_GUN.id] };

    for (const visit of visits) {
      expect(changeLoadout(visit).screen).toBe('setup');
      expect(playedLoadout(startGame(changeLoadout(visit), other))).toBe(other);
    }
  });
});
