import { describe, expect, it } from 'vitest';
import { rosterNews, seatLabels } from '@/modules/game/lib/onlineClient/roster';
import { TEST_LOADOUT } from '@/modules/game/lib/onlineClient/testStates';

const ANA = { name: 'ana', connected: true, loadout: TEST_LOADOUT };
const BEN = { name: 'ben', connected: true, loadout: TEST_LOADOUT };

describe('what changed among the seats', () => {
  it('is nothing when nothing changed', () => {
    expect(rosterNews([ANA, BEN], [ANA, BEN])).toEqual([]);
  });

  it('says who joined, dropped, came back and left', () => {
    expect(rosterNews([ANA, null], [ANA, BEN])).toEqual([
      { seat: 1, name: 'ben', change: 'joined' },
    ]);
    expect(rosterNews([ANA, BEN], [ANA, { ...BEN, connected: false }])).toEqual([
      { seat: 1, name: 'ben', change: 'dropped' },
    ]);
    expect(rosterNews([ANA, { ...BEN, connected: false }], [ANA, BEN])).toEqual([
      { seat: 1, name: 'ben', change: 'returned' },
    ]);
  });

  it('keeps the name of whoever left, whose seat now has none', () => {
    expect(rosterNews([ANA, BEN], [ANA, null])).toEqual([{ seat: 1, name: 'ben', change: 'left' }]);
  });

  it('reads a player without a handle, and a room that grew', () => {
    expect(rosterNews([ANA], [ANA, { ...ANA, name: null }])).toEqual([
      { seat: 1, name: null, change: 'joined' },
    ]);
  });
});

describe('the name tags', () => {
  it('name every other player, by handle or by seat, and not her', () => {
    expect(
      seatLabels([ANA, { ...ANA, name: null, connected: false }, null, BEN], {
        you: 0,
        unnamed: (seat) => `Player ${seat + 1}`,
      }),
    ).toEqual([null, 'Player 2', null, 'ben']);
  });
});
