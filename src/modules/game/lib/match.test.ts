import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { defaultTuning, type LevelDefinition } from '@/modules/game/lib/content';
import { TEST_CONTENT, TEST_LEVEL_DEFINITION } from '@/modules/game/lib/fixtures';
import { stepGame } from '@/modules/game/lib/game';
import { defaultLoadout } from '@/modules/game/lib/loadout';
import { stepMatch } from '@/modules/game/lib/match';
import { spawnsOf } from '@/modules/game/lib/online/spawns';
import type { GameInput } from '@/modules/game/lib/step/input';
import { createMatchSetup, matchSetupOf, seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import { createMatchState, gameOfMatch, matchOfGame } from '@/modules/game/lib/step/matchState';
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
  const step = { dt: STEP, ports: { laser: createBoxLaserPort() } };
  const one = matchOfGame(createGameState(SETUP));
  const ofOne = matchSetupOf(SETUP);
  const [loadout] = TEST_CONTENT.characters.map(defaultLoadout);
  const ofTwo = createMatchSetup({
    content: TEST_CONTENT,
    level: TEST_LEVEL_DEFINITION.id,
    tuning: defaultTuning(TEST_CONTENT),
    seed: 2,
    loadouts: [loadout, loadout],
  });
  const two = createMatchState(ofTwo);

  it('steps a match of several, and refuses one whose seats, setup, inputs or worlds differ', () => {
    const inputs = [[IDLE], [IDLE]];
    const noWorld = { laser: createBoxLaserPort(), bodies: [] };
    const none = { ...two, seats: [] };

    expect(stepMatch(two, { ...step, inputs, setup: ofTwo }).match.seats).toHaveLength(2);
    expect(() => stepMatch(two, { ...step, inputs: [[IDLE]], setup: ofTwo })).toThrow(
      /this one has 2, its setup 2, and it was given inputs for 1 and no physics worlds/,
    );
    expect(() => stepMatch(one, { ...step, inputs: [[IDLE]], setup: ofTwo })).toThrow(/setup 2/);
    expect(() => stepMatch(two, { ...step, inputs, setup: ofTwo, ports: noWorld })).toThrow(
      /0 physics worlds/,
    );
    expect(() => stepMatch(none, { ...step, inputs: [], setup: { ...ofTwo, seats: [] } })).toThrow(
      /has 0/,
    );
  });

  it('refuses enemies with several players, or with any count of inputs but one', () => {
    const { enemies } = one.shared;
    const met = { ...two, shared: { ...two.shared, enemies } };

    expect(enemies.length).toBeGreaterThan(0);
    expect(() => stepMatch(met, { ...step, inputs: [[IDLE], [IDLE]], setup: ofTwo })).toThrow(
      /match of 2 has no enemies/,
    );
    expect(() => stepMatch(one, { ...step, inputs: [[IDLE, IDLE]], setup: ofOne })).toThrow(
      /one input a step, not 2/,
    );
    expect(() => stepMatch(one, { ...step, inputs: [[]], setup: ofOne })).toThrow(
      /one input a step, not 0/,
    );
  });
});

describe('a match of several, as it starts', () => {
  const make = (seats: number, level: Partial<LevelDefinition> = {}) => {
    const content = { ...TEST_CONTENT, levels: [{ ...TEST_LEVEL_DEFINITION, ...level }] };

    return createMatchSetup({
      content,
      level: TEST_LEVEL_DEFINITION.id,
      tuning: defaultTuning(content),
      seed: 2,
      loadouts: Array.from({ length: seats }, () => defaultLoadout(content.characters[0])),
    });
  };

  it('has a spawn for each seat, the level’s own first, and no enemies', () => {
    const setup = make(4);
    const { seats, shared } = createMatchState(setup);
    const spawns = spawnsOf(TEST_LEVEL_DEFINITION, 4);

    expect(setup.seats.map(({ spawn }) => spawn)).toEqual(spawns);
    expect(seats.map(({ player }) => player.position)).toEqual(spawns);
    expect(seats.every(({ drones }) => drones.length === 4)).toBe(true);
    expect(shared.enemies).toEqual([]);
    expect(TEST_LEVEL_DEFINITION.enemies.length).toBeGreaterThan(0);
  });

  it('is refused on a level with no room for everyone, and with no one', () => {
    expect(() => make(2, { halfExtent: 1, spawn: { x: 0, y: 0, z: 0 }, blocks: [] })).toThrow(
      /has room for 1, not 2/,
    );
    expect(() => make(0)).toThrow(/not 0/);
  });
});
