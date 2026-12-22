import { describe, expect, it } from 'vitest';
import { TEST_CONTENT, TEST_GUN, TEST_LASER } from '@/modules/game/lib/fixtures';
import {
  changeWeapons,
  NEW_VISIT,
  playedLoadout,
  startGame,
  type Visit,
} from '@/modules/home/lib/visit';

const picked = { character: TEST_CONTENT.characters[0].id, weapons: [TEST_LASER.id, TEST_GUN.id] };

describe('a visit to /', () => {
  it('opens on the setup screen, with no game', () => {
    expect(NEW_VISIT).toEqual({ screen: 'setup' });
    expect(playedLoadout(NEW_VISIT)).toBeUndefined();
  });

  it('plays the loadout Start was pressed with, until the weapons are changed', () => {
    const playing = startGame(NEW_VISIT, picked);

    expect(playing).toEqual({ screen: 'game', loadout: picked });
    expect(playedLoadout(playing)).toBe(picked);
    expect(changeWeapons(playing)).toEqual(NEW_VISIT);
  });

  it('goes back to the screen from wherever it is, and starts any game from there', () => {
    const visits: Visit[] = [NEW_VISIT, startGame(NEW_VISIT, picked)];
    const other = { ...picked, weapons: [TEST_GUN.id] };

    for (const visit of visits) {
      expect(changeWeapons(visit).screen).toBe('setup');
      expect(playedLoadout(startGame(changeWeapons(visit), other))).toBe(other);
    }
  });
});
