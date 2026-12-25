import { describe, expect, it } from 'vitest';
import {
  clockTime,
  LATE_START_SECONDS,
  NO_TALLY,
  runResult,
  startsTooLate,
  tallyAfter,
} from '@/modules/game/lib/run';
import type { GameEvent } from '@/modules/game/lib/step/events';

describe('tallyAfter', () => {
  const health = (value: number): GameEvent => ({ kind: 'health', health: value });

  it('takes the score from the step’s own total', () => {
    const events: GameEvent[] = [{ kind: 'enemiesDown', total: 4 }];

    expect(tallyAfter(NO_TALLY, events)).toEqual({ enemiesDown: 4, deaths: 0 });
  });

  it('counts a death as she goes down, not as she comes back', () => {
    const down = tallyAfter(NO_TALLY, [health(3), health(0)]);
    const back = tallyAfter(down, [{ kind: 'respawned' }, health(100)]);

    expect(down).toEqual({ enemiesDown: 0, deaths: 1 });
    expect(back).toBe(down);
    expect(tallyAfter(back, [health(0)])).toEqual({ enemiesDown: 0, deaths: 2 });
  });

  it('is the same tally when nothing it counts happened', () => {
    const tally = { enemiesDown: 2, deaths: 1 };

    expect(tallyAfter(tally, [{ kind: 'cutDown' }, health(50)])).toBe(tally);
    expect(tallyAfter(tally, [{ kind: 'enemiesDown', total: 2 }])).toBe(tally);
  });
});

describe('runResult', () => {
  it('sends whole counts and the game time as it was played', () => {
    expect(runResult({ enemiesDown: 12, deaths: 3, gameSeconds: 184.25 }, 'exit')).toEqual({
      enemies_down: 12,
      deaths: 3,
      game_seconds: 184.25,
      ending: 'exit',
    });
  });

  it('never sends a count or a time below 0, nor a part of one', () => {
    expect(runResult({ enemiesDown: -1, deaths: 2.6, gameSeconds: -0.5 }, 'left')).toEqual({
      enemies_down: 0,
      deaths: 3,
      game_seconds: 0,
      ending: 'left',
    });
  });
});

describe('startsTooLate', () => {
  it('lets a run start until the game has played LATE_START_SECONDS', () => {
    const played = (gameSeconds: number) => ({ enemiesDown: 0, deaths: 0, gameSeconds });

    expect(startsTooLate(played(0))).toBe(false);
    expect(startsTooLate(played(LATE_START_SECONDS))).toBe(false);
    expect(startsTooLate(played(LATE_START_SECONDS + 0.1))).toBe(true);
  });
});

describe('clockTime', () => {
  it('shows minutes and seconds under an hour, hours from one, in whole seconds', () => {
    expect(clockTime(0)).toBe('0:00');
    expect(clockTime(9.99)).toBe('0:09');
    expect(clockTime(184.25)).toBe('3:04');
    expect(clockTime(3599)).toBe('59:59');
    expect(clockTime(3600)).toBe('1:00:00');
    expect(clockTime(3725)).toBe('1:02:05');
    expect(clockTime(-3)).toBe('0:00');
  });
});
