import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { defaultTuning } from '@/modules/game/lib/content';
import { TEST_CONTENT } from '@/modules/game/lib/fixtures';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import type { FrameTimes } from '@/modules/game/lib/matchFrame';
import { remoteFrameOf, startRemoteMatch } from '@/modules/game/lib/onlineClient/remoteFrame';
import { createPlayerState } from '@/modules/game/lib/physics';

const TIMES: FrameTimes = { alpha: 0.25, elapsed: STEP, real: STEP, owed: 0, step: 7 };
const match = startRemoteMatch({ content: TEST_CONTENT, level: 'test-level', seats: 2 });
const at = (x: number) => ({
  player: { ...createPlayerState({ x, y: 0, z: 1 }), facing: x },
  arrived: false,
});

describe('startRemoteMatch', () => {
  it('has the first character in every seat, with her first weapon, all her health, no drones', () => {
    const hero = defaultCharacter(TEST_CONTENT);

    expect(match.seats).toHaveLength(2);
    for (const { state, setup } of match.seats) {
      expect(setup.character).toBe(hero);
      expect(setup.carried.map(({ weapon }) => weapon.id)).toEqual(
        hero.loadout.weapons.slice(0, 1),
      );
      expect(state.armed).toBe(1);
      expect(state.drones).toEqual([]);
      expect(state.vitals.health).toBe(defaultTuning(TEST_CONTENT).characters[hero.id].health);
    }
    expect(match.shared.enemies).toEqual([]);
  });
});

describe('remoteFrameOf', () => {
  it('draws each player exactly where she is given, wherever the frame is between two steps', () => {
    const players = [at(2), at(-3)];
    const frame = remoteFrameOf(match, { ...TIMES, players, you: 1, cut: false });

    frame.seats.forEach((seat, index) => {
      const { player } = players[index];
      expect(seat?.state.player).toBe(player);
      expect(seat?.state.before.player).toEqual(player.position);
      expect(seat?.state.heading).toBe(player.facing);
      expect(seat).toMatchObject(TIMES);
    });
    expect(frame).toMatchObject({ ...TIMES, you: 1 });
  });

  it('has no game for a seat nobody is in', () => {
    const { seats } = remoteFrameOf(match, {
      ...TIMES,
      players: [null, at(1)],
      you: 1,
      cut: false,
    });
    expect(seats.map((seat) => seat === null)).toEqual([true, false]);

    const none = remoteFrameOf(match, { ...TIMES, players: [], you: 0, cut: false });
    expect(none.seats).toEqual([null, null]);
  });

  it('cuts the camera for the player whose page it is alone, and says who arrived', () => {
    const players = [{ ...at(1), arrived: true }, at(2)];
    const { seats } = remoteFrameOf(match, { ...TIMES, players, you: 1, cut: true });

    expect(seats.map((seat) => seat?.yours)).toEqual([false, true]);
    expect(seats.map((seat) => seat?.respawned)).toEqual([false, true]);
    expect(seats.map((seat) => seat?.arrived)).toEqual([true, false]);
  });
});
