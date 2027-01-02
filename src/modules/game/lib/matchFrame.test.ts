import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import { STEP } from '@/modules/game/lib/clock';
import { TEST_CONTENT, TEST_HER_FOUR, TEST_TUNING } from '@/modules/game/lib/fixtures';
import { stepGame } from '@/modules/game/lib/game';
import { stepMatch } from '@/modules/game/lib/match';
import { type FrameTimes, frameOfGame, matchFrameOf } from '@/modules/game/lib/matchFrame';
import type { GameInput } from '@/modules/game/lib/step/input';
import { createMatchSetup, matchSetupOf, seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import { createMatchState, matchOfGame } from '@/modules/game/lib/step/matchState';
import { type GameSetup, gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState } from '@/modules/game/lib/step/state';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';

const LEVEL = { content: TEST_CONTENT, level: 'test-level', tuning: TEST_TUNING, seed: 3 };
const TIMES: FrameTimes = { alpha: 0.25, elapsed: 0.01, real: 0.02, owed: 0.004, step: 7 };

/** A step in which the second weapon, the launcher, is taken up and fired into the air. */
const ROCKET: GameInput = {
  intent: { forward: 0, strafe: 0, turn: 0, jump: false },
  cameraYaw: Math.PI,
  trigger: { held: true, pressed: true },
  aim: { origin: { x: 0, y: 1.5, z: 3 }, direction: { x: 0, y: 0.8, z: -0.6 }, near: 3 },
  pick: 2,
};

let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

/** A world for one who plays on `setup`: her rockets fly in it. */
function worldOf({ level }: Pick<GameSetup, 'level'>): PhysicsWorld {
  const world = createPhysicsWorld(rapier, { level });
  onTestFinished(() => world.dispose());

  return world;
}

/** A match of two, both firing their launcher since it began. */
function twoFiring(steps: number) {
  const setup = createMatchSetup({ ...LEVEL, loadouts: [TEST_HER_FOUR, TEST_HER_FOUR] });
  let match = createMatchState(setup, [null, { x: 2, y: 0, z: 6 }]);
  const ports = {
    laser: createBoxLaserPort(),
    bodies: [worldOf(setup.shared), worldOf(setup.shared)],
  };
  for (let n = 0; n < steps; n++) {
    ({ match } = stepMatch(match, {
      inputs: [[ROCKET], [ROCKET]],
      dt: STEP,
      setup,
      ports,
    }));
  }

  return { setup, match };
}

describe('matchFrameOf', () => {
  it('gives each seat her own rocket where both have the same id, and the match both', () => {
    const { setup, match } = twoFiring(40);
    const frame = matchFrameOf({ ...TIMES, match, setup, you: 1, respawned: false });
    const [first, second] = frame.seats.map(({ state }) => state.rockets.flying);

    expect(first.map(({ id }) => id)).toEqual([1]);
    expect(second.map(({ id }) => id)).toEqual([1]);
    expect(first[0].by).not.toEqual(second[0].by);
    expect(first[0].position).not.toEqual(second[0].position);
    expect(frame.shared.rockets.map(({ flying }) => flying)).toEqual([first, second]);
    // As the step began too: a seat is never drawn from the other's.
    expect(frame.seats.map(({ state }) => state.before.rockets)).toEqual(
      match.shared.before.rockets,
    );
    expect(frame.seats.map(({ state }) => state.grenades)).toEqual(match.shared.grenades);
    expect(frame.seats.map(({ state }) => state.planted)).toEqual(match.shared.planted);
  });

  it('gives each seat what is hers, what she plays with, and what the seats share', () => {
    const { setup, match } = twoFiring(3);
    const { seats, you } = matchFrameOf({ ...TIMES, match, setup, you: 1, respawned: false });

    expect(you).toBe(1);
    seats.forEach((seat, index) => {
      expect(seat).toMatchObject(TIMES);
      expect(seat.state.player).toBe(match.seats[index].player);
      expect(seat.state.before.player).toBe(match.seats[index].before.player);
      expect(seat.state.drones).toBe(match.seats[index].drones);
      expect(seat.state.explosions).toBe(match.shared.explosions);
      // The very setup each time, so what a view keeps for it is not made again every frame.
      expect(seat.setup).toBe(seatSetupOf(setup, index));
      expect(seat.tuning).toBe(TEST_TUNING);
    });
  });

  it('says whose page it is, and that she came back, and nobody else', () => {
    const { setup, match } = twoFiring(1);
    const cut = (respawned: boolean) =>
      matchFrameOf({ ...TIMES, match, setup, you: 1, respawned }).seats.map((seat) => [
        seat.yours,
        seat.respawned,
      ]);

    expect(cut(true)).toEqual([
      [false, false],
      [true, true],
    ]);
    expect(cut(false)).toEqual([
      [false, false],
      [true, false],
    ]);
  });
});

describe('frameOfGame', () => {
  it('is the frame of the match of one the game is, her game the very one given', () => {
    const setup = gameSetup({ ...LEVEL, loadout: TEST_HER_FOUR });
    let state = createGameState(setup);
    const ports = { laser: createBoxLaserPort(), bodies: worldOf(setup) };
    for (let n = 0; n < 40; n++) {
      ({ state } = stepGame(state, {
        input: ROCKET,
        dt: STEP,
        setup,
        ports,
      }));
    }
    const frame = frameOfGame({ ...TIMES, state, setup, respawned: true });

    expect(state.rockets.flying).toHaveLength(1);
    expect(frame.seats[0].state).toBe(state);
    expect(frame.seats[0].setup).toBe(setup);
    expect(frame).toEqual(
      matchFrameOf({
        ...TIMES,
        match: matchOfGame(state),
        setup: matchSetupOf(setup),
        you: 0,
        respawned: true,
      }),
    );
  });
});
