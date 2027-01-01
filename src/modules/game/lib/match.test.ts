import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { defaultTuning } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_LEVEL_DEFINITION } from '@/modules/game/lib/fixtures';
import { stepGame } from '@/modules/game/lib/game';
import { stepMatch } from '@/modules/game/lib/match';
import type { GameInput } from '@/modules/game/lib/step/input';
import { matchSetupOf, seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import { gameOfMatch, matchOfGame } from '@/modules/game/lib/step/matchState';
import { gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState } from '@/modules/game/lib/step/state';
import { weaponTablesOf } from '@/modules/game/lib/step/tables';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';

const SETUP = gameSetup({
  content: TEST_CONTENT,
  level: TEST_LEVEL_DEFINITION.id,
  tuning: defaultTuning(TEST_CONTENT),
  seed: 2,
});

/** Nothing asked: she stands, looking the way she faces at the spawn. */
const IDLE: GameInput = {
  intent: { forward: 0, strafe: 0, turn: 0, jump: false },
  cameraYaw: Math.PI,
  trigger: { held: false, pressed: false },
  aim: { origin: { x: 0, y: 1.5, z: 3 }, direction: { x: 0, y: 0, z: -1 }, near: 3 },
};

describe('a game as a match of one', () => {
  it('is the same game after going there and back, its fields in the same order', () => {
    const state = createGameState(SETUP);
    const back = gameOfMatch(matchOfGame(state));

    expect(back).toEqual(state);
    expect(Object.keys(back)).toEqual(Object.keys(state));
    expect(Object.keys(back.before)).toEqual(Object.keys(state.before));
  });

  it('plays its setup itself in its seat, so what is kept for the setup is kept for her', () => {
    const match = matchSetupOf(SETUP);

    expect(matchSetupOf(SETUP)).toBe(match);
    expect(seatSetupOf(match, 0)).toBe(SETUP);
    expect(weaponTablesOf(seatSetupOf(match, 0))).toBe(weaponTablesOf(SETUP));
  });

  it("steps as the game's step does", () => {
    const state = createGameState(SETUP);
    const ports = { laser: createBoxLaserPort() };
    const game = stepGame(state, { input: IDLE, dt: STEP, setup: SETUP, ports });
    const match = stepMatch(matchOfGame(state), {
      inputs: [[IDLE]],
      dt: STEP,
      setup: matchSetupOf(SETUP),
      ports: { laser: createBoxLaserPort() },
    });

    expect(gameOfMatch(match.match)).toEqual(game.state);
    expect(match.cameraYaws).toEqual([game.cameraYaw]);
  });
});

describe('stepMatch', () => {
  it('refuses a match of any other number of seats, and inputs for any other', () => {
    const one = matchOfGame(createGameState(SETUP));
    const two = { ...one, seats: [...one.seats, ...one.seats] };
    const twoSetup = { ...matchSetupOf(SETUP), seats: [...matchSetupOf(SETUP).seats, SETUP] };
    const step = { dt: STEP, ports: { laser: createBoxLaserPort() } };

    expect(() => stepMatch(two, { ...step, inputs: [[IDLE], [IDLE]], setup: twoSetup })).toThrow(
      /Phase 2/,
    );
    expect(() =>
      stepMatch(one, { ...step, inputs: [[IDLE], [IDLE]], setup: matchSetupOf(SETUP) }),
    ).toThrow(/2 inputs/);
    expect(() => stepMatch(one, { ...step, inputs: [[IDLE]], setup: twoSetup })).toThrow(
      /its setup 2/,
    );
  });
});
