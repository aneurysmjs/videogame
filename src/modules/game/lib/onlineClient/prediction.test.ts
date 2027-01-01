import { beforeAll, describe, expect, it } from 'vitest';
import { loadPhysics, type RapierModule } from '@/modules/game/engine/physicsWorld';
import { CONTENT, GAME_LEVEL } from '@/modules/game/infra/content';
import type { Loadout } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_INPUT,
  TEST_LEVEL,
  TEST_LEVEL_DEFINITION,
} from '@/modules/game/lib/fixtures';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import {
  encodeMessage,
  type PlayerInput,
  readClientMessage,
  type SentSeat,
} from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  matchSetupOf,
  queueSeatInput,
  type Room,
  type RoomSetup,
  roomSetupOf,
  stepRoom,
  takeSeat,
} from '@/modules/game/lib/online/room';
import { type Random, seededRandom } from '@/modules/game/lib/onlineClient/lag';
import {
  drawnPlayer,
  fadeGap,
  PREDICTION,
  type Prediction,
  predictInput,
  type PredictionSetup,
  predictionSetupOf,
  predictStep,
  restartPrediction,
  START_PREDICTION,
  type StateTaken,
  takeState,
} from '@/modules/game/lib/onlineClient/prediction';
import { TEST_LOADOUT, testSeat } from '@/modules/game/lib/onlineClient/testStates';
import { createPlayerState, type PlayerState } from '@/modules/game/lib/physics';
import { isAlive } from '@/modules/game/lib/vitals';
import { createRoomWorlds } from '../../../../../server/worlds';

/** A room's setup on `level`, with the tests' content. */
function roomOn(level: Level): RoomSetup {
  const { id } = TEST_LEVEL_DEFINITION;

  return roomSetupOf({ ...TEST_CONTENT, levels: [{ ...TEST_LEVEL_DEFINITION, ...level }] }, id);
}

/** What the player in seat 0 of a room on `setup` is predicted on, playing `loadout`. */
function predictedOn(setup: RoomSetup, loadout: Loadout = TEST_LOADOUT): PredictionSetup {
  return predictionSetupOf(matchSetupOf(roomWithAna(setup, loadout), setup), 0);
}

const ROOM = roomOn(TEST_LEVEL);
const SETUP = predictedOn(ROOM);

/** Input `seq`, standing still unless `change` says otherwise. */
function input(seq: number, change: Partial<PlayerInput> = {}): PlayerInput {
  return { ...TEST_INPUT, seq, ...change };
}

/** `input` as the server reads it: sent as text, and read back with the server's reader. */
function asRead(sent: PlayerInput): PlayerInput {
  const read = readClientMessage(encodeMessage({ t: 'input', ...sent, at: 0 }));
  if (!read.ok || read.message.t !== 'input') {
    throw new Error('The server would refuse this input.');
  }
  const { t: _input, at: _at, ...input } = read.message;
  return input;
}

const AXES = [-1, 0, 1] as const;

/** Inputs a player at random sends: keys held for a while, the camera turning, jumps, shots. */
function randomInputs(random: Random, count: number): PlayerInput[] {
  const inputs: PlayerInput[] = [];
  let keys = input(0);
  let yaw = 0;
  for (let seq = 1; seq <= count; seq++) {
    if (random() < 0.05) {
      keys = input(0, {
        forward: AXES[Math.floor(random() * 3)],
        strafe: AXES[Math.floor(random() * 3)],
        turn: AXES[Math.floor(random() * 3)],
        run: random() < 0.6,
      });
    }
    yaw += (random() - 0.5) * 0.2;
    const pitch = -random() * 0.5;
    const held = seq % 90 < 50;
    inputs.push(
      asRead({
        ...keys,
        seq,
        jump: random() < 0.03,
        yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
        aim: {
          origin: { x: 0, y: 2, z: 0 },
          direction: {
            x: Math.sin(yaw) * Math.cos(pitch),
            y: Math.sin(pitch),
            z: Math.cos(yaw) * Math.cos(pitch),
          },
          near: 1,
        },
        trigger: { held, pressed: seq % 90 === 0, released: seq % 90 === 50 },
        swap: seq % 200 === 0,
      }),
    );
  }

  return inputs;
}

/** A room on `setup` with `ana` in seat 0, playing `loadout`. */
function roomWithAna(setup: RoomSetup, loadout: Loadout = TEST_LOADOUT): Room {
  const taken = takeSeat(createRoom({ code: 'K7QF3M', setup, seats: 2 }), {
    account: 'ana',
    name: 'ana',
    loadout,
    setup,
  });
  if (!taken) {
    throw new Error('No seat.');
  }
  return taken.room;
}

/** Her seat as a state carries it, at `player`, the server having used inputs up to `ack`. */
function seatAt(player: PlayerState, ack: number | null): SentSeat {
  return testSeat(player, { ack });
}

/** A prediction that has taken one state (tick 1, no input used) at `player`. */
function startedAt(player: PlayerState): Prediction {
  return takeState(START_PREDICTION, {
    seat: seatAt(player, null),
    tick: 1,
    setup: SETUP,
  }).prediction;
}

const SPAWN = createPlayerState(TEST_LEVEL.spawn);

describe("her step, as the server's", () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  const [first] = CONTENT.characters;
  const on = (weapons: readonly string[]): Loadout => ({
    character: first.id,
    weapons,
    drones: ['sentinel', 'medic'],
  });
  const YARD = roomSetupOf(CONTENT, GAME_LEVEL);

  it.each([
    ['the tests’ level, with the tests’ weapons', ROOM, TEST_LOADOUT],
    ['yard, with her guns', YARD, on(['compact-gun', 'laser'])],
    ['yard, with a launcher that throws her about', YARD, on(['rocket-launcher', 'frag-grenade'])],
  ])('is the match’s step to the last digit, on %s', (_, setup, loadout) => {
    const predictedBy = predictedOn(setup, loadout);
    const worlds = createRoomWorlds(rapier, { setup, seats: 2 });
    let room = roomWithAna(setup, loadout);
    const expected: PlayerState[] = [];
    const actual: PlayerState[] = [];
    let moved = 0;
    for (const each of randomInputs(seededRandom(7), 3_600)) {
      const { player, vitals, salvo } = room.match.seats[0];
      const footing = {
        alive: isAlive(vitals),
        salvoAt: salvo.phase === 'idle' ? null : salvo.center,
      };
      const predicted = predictStep(player, { input: each, setup: predictedBy, footing });
      room = stepRoom(queueSeatInput(room, { seat: 0, input: each }), {
        setup,
        bodies: worlds.bodies,
      }).room;
      const now = room.match.seats[0];
      const thrown = room.match.shared.explosions.going.some(({ age }) => age < 1 / 60);
      // A blast throws her and a respawn moves her: neither is her step's.
      if (!thrown && isAlive(vitals) === isAlive(now.vitals)) {
        expected.push(now.player);
        actual.push(predicted);
      }
      moved += Math.hypot(now.player.velocity.x, now.player.velocity.z) > 0.1 ? 1 : 0;
    }
    worlds.free();

    expect(actual).toStrictEqual(expected);
    expect(actual.length).toBeGreaterThan(3_000);
    expect(moved).toBeGreaterThan(1_000);
  });

  it('walks slower than it runs', () => {
    const start = createPlayerState(SETUP.spawn);
    const along = (run: boolean) => {
      let player = start;
      for (let seq = 1; seq <= 30; seq++) {
        player = predictStep(player, { input: input(seq, { forward: 1, run }), setup: SETUP });
      }
      return Math.hypot(player.position.x - start.position.x, player.position.z - start.position.z);
    };

    expect(along(false)).toBeGreaterThan(0);
    expect(along(false) / along(true)).toBeCloseTo(SETUP.walkSpeed / SETUP.speed, 1);
  });
});

describe('predicting her', () => {
  it('has no place for her before the first state, and keeps what she sent', () => {
    const sent = predictInput(START_PREDICTION, {
      input: input(1, { forward: 1 }),
      setup: SETUP,
    });
    expect(sent.player).toBeNull();
    expect(sent.pending).toEqual([input(1, { forward: 1 })]);
    expect(drawnPlayer(sent, 0.5)).toBeNull();
  });

  it('moves her at once, with the step the server will take', () => {
    const started = startedAt(SPAWN);
    const moved = predictInput(started, { input: input(1, { forward: 1 }), setup: SETUP });
    expect(moved.player).toStrictEqual(
      predictStep(SPAWN, { input: input(1, { forward: 1 }), setup: SETUP }),
    );
    expect(moved.player?.position).not.toEqual(SPAWN.position);
    expect(moved.before).toBe(started.player);
  });

  it('drops what the server used and steps the rest again on top of its answer', () => {
    let prediction = startedAt(SPAWN);
    const sent = [1, 2, 3, 4].map((seq) => input(seq, { forward: 1 }));
    for (const each of sent) {
      prediction = predictInput(prediction, { input: each, setup: SETUP });
    }
    // The server used 1 and 2: its answer is her after them.
    const answer = sent
      .slice(0, 2)
      .reduce((player, each) => predictStep(player, { input: each, setup: SETUP }), SPAWN);
    const taken = takeState(prediction, {
      seat: seatAt(answer, 2),
      tick: 3,
      setup: SETUP,
    });
    expect(taken.prediction.pending).toEqual(sent.slice(2));
    expect(taken.prediction.player).toStrictEqual(prediction.player);
    expect(taken.correction).toBeNull();
  });

  it('takes no state older than the last one', () => {
    const prediction = takeState(startedAt(SPAWN), {
      seat: seatAt(SPAWN, null),
      tick: 5,
      setup: SETUP,
    }).prediction;
    const moved = createPlayerState({ x: 3, y: 0, z: 3 });
    expect(
      takeState(prediction, { seat: seatAt(moved, null), tick: 5, setup: SETUP }).prediction,
    ).toBe(prediction);
    expect(
      takeState(prediction, { seat: seatAt(moved, null), tick: 4, setup: SETUP }).prediction,
    ).toBe(prediction);
  });

  it('follows the server without counting anything while no input waits for an answer', () => {
    const elsewhere = createPlayerState({ x: 2, y: 0, z: 6 });
    const taken = takeState(startedAt(SPAWN), {
      seat: seatAt(elsewhere, null),
      tick: 2,
      setup: SETUP,
    });
    expect(taken.prediction.player).toStrictEqual(elsewhere);
    expect(taken.correction).toBeNull();
    expect(taken.prediction.corrections).toEqual(START_PREDICTION.corrections);
  });

  it(`stands still past ${PREDICTION.ahead} inputs with no answer, and keeps them`, () => {
    let prediction = startedAt(SPAWN);
    for (let seq = 1; seq <= PREDICTION.ahead + 5; seq++) {
      prediction = predictInput(prediction, {
        input: input(seq, { forward: 1 }),
        setup: SETUP,
      });
    }
    expect(prediction.pending).toHaveLength(PREDICTION.ahead + 5);
    expect(prediction.before).toBe(prediction.player);
    const more = predictInput(prediction, {
      input: input(99, { forward: 1 }),
      setup: SETUP,
    });
    expect(more.player).toBe(prediction.player);
  });

  it('starts again on a welcome, keeping the corrections counted', () => {
    const counted: Prediction = {
      ...startedAt(SPAWN),
      corrections: {
        rules: { count: 1, largest: 0.2 },
        network: { count: 2, largest: 0.1 },
        match: { count: 3, largest: 2 },
      },
    };
    const again = restartPrediction(counted);
    expect(again).toEqual({ ...START_PREDICTION, corrections: counted.corrections });
  });
});

interface Disagreement {
  /** How far the server's answer is from where she was predicted, along x. */
  by: number;
  /** The answer's tick. Its `ack` is 2, one on from the answer before (tick 2, `ack` 1). */
  tick: number;
  /** What a small correction before it left, still fading: none unless given. */
  smallGap?: Vec3;
}

/**
 * She sent three still inputs. The server answered the first where she was predicted (tick 2),
 * then the second `by` metres along x from it, at `tick`: 3 is in step, a later one is not.
 */
function disagree({ by, tick, smallGap = { x: 0, y: 0, z: 0 } }: Disagreement) {
  let sent = startedAt(SPAWN);
  for (const seq of [1, 2, 3]) {
    sent = predictInput(sent, { input: input(seq), setup: SETUP });
  }
  const step = (player: PlayerState, seq: number) =>
    predictStep(player, { input: input(seq), setup: SETUP });
  const first = step(SPAWN, 1);
  const waiting = takeState(sent, { seat: seatAt(first, 1), tick: 2, setup: SETUP });
  expect(waiting.correction).toBeNull();
  const was = step(first, 2);
  const answer = { ...was, position: { ...was.position, x: was.position.x + by } };

  const before = { ...waiting.prediction, smallGap };

  return {
    waiting: before,
    taken: takeState(before, { seat: seatAt(answer, 2), tick, setup: SETUP }),
  };
}

describe('a correction', () => {
  it('under the tolerance is the last digits: taken silently', () => {
    const { taken } = disagree({ by: PREDICTION.tolerance / 10, tick: 3 });
    expect(taken.correction).toBeNull();
    expect(taken.prediction.gap).toEqual({ x: 0, y: 0, z: 0 });
    expect(taken.prediction.corrections).toEqual(START_PREDICTION.corrections);
  });

  it('is drawn away: the drawn position does not jump, and the gap fades 95% in 0.1 s', () => {
    const { waiting, taken } = disagree({ by: 0.5, tick: 3 });
    // Where she was predicted, and the one input the answer had not used yet: for the report.
    expect(taken.correction).toEqual({
      kind: 'rules',
      size: expect.closeTo(0.5, 9),
      snapped: false,
      position: waiting.player?.position,
      pending: 1,
    });
    const before = drawnPlayer(waiting, 1)?.position;
    const after = drawnPlayer(taken.prediction, 1)?.position;
    expect(after?.x).toBeCloseTo(before?.x ?? Number.NaN, 9);
    expect(taken.prediction.smallGap).toEqual({ x: 0, y: 0, z: 0 });
    const faded = fadeGap(taken.prediction, 0.1);
    expect(Math.abs(faded.gap.x)).toBeCloseTo(0.5 * Math.exp(-3), 9);
    expect(Math.abs(faded.gap.x) / 0.5).toBeLessThan(0.05);
    // Faded under the tolerance, the gap is gone.
    expect(fadeGap(taken.prediction, 1).gap).toEqual({ x: 0, y: 0, z: 0 });
  });

  it(`up to ${PREDICTION.small} m is drawn away more slowly: 95% in 0.3 s`, () => {
    const { waiting, taken } = disagree({ by: 0.1, tick: 4 });
    expect(taken.correction).toMatchObject({ kind: 'network', size: expect.closeTo(0.1, 9) });
    const before = drawnPlayer(waiting, 1)?.position;
    const after = drawnPlayer(taken.prediction, 1)?.position;
    expect(after?.x).toBeCloseTo(before?.x ?? Number.NaN, 9);
    expect(taken.prediction.gap).toEqual({ x: 0, y: 0, z: 0 });
    expect(Math.abs(taken.prediction.smallGap.x)).toBeCloseTo(0.1, 9);
    // A tenth of a second takes a third of what decision 38's fade takes off the first frame.
    const frame = fadeGap(taken.prediction, 1 / 60);
    expect(0.1 - Math.abs(frame.smallGap.x)).toBeCloseTo(0.1 * (1 - Math.exp(-1 / 6)), 9);
    const faded = fadeGap(taken.prediction, 0.3);
    expect(Math.abs(faded.smallGap.x)).toBeCloseTo(0.1 * Math.exp(-3), 9);
    // Under a second, it is gone: settled within a second of the last correction.
    expect(fadeGap(taken.prediction, 0.8).smallGap).toEqual({ x: 0, y: 0, z: 0 });
  });

  it(`holds ${PREDICTION.small} m at most slowly: the rest is drawn away at the usual pace`, () => {
    // A small gap of 0.25 m still fading the same way, and another 0.1 m on top: 0.35 m.
    const { waiting, taken } = disagree({ by: 0.1, tick: 4, smallGap: { x: -0.25, y: 0, z: 0 } });
    expect(taken.prediction.smallGap.x).toBeCloseTo(-PREDICTION.small, 9);
    expect(taken.prediction.gap.x).toBeCloseTo(-0.05, 9);
    const before = drawnPlayer(waiting, 1)?.position;
    const after = drawnPlayer(taken.prediction, 1)?.position;
    expect(after?.x).toBeCloseTo(before?.x ?? Number.NaN, 9);
  });

  it(`past ${PREDICTION.snapDistance} m is a snap: she is moved at once`, () => {
    const { taken } = disagree({ by: PREDICTION.snapDistance + 0.5, tick: 3 });
    expect(taken.correction?.snapped).toBe(true);
    expect(taken.prediction.gap).toEqual({ x: 0, y: 0, z: 0 });
    expect(taken.prediction.smallGap).toEqual({ x: 0, y: 0, z: 0 });
  });

  it('is the rules’ when the server used each input on time, and the network’s otherwise', () => {
    expect(disagree({ by: 0.3, tick: 3 }).taken.correction?.kind).toBe('rules');
    expect(disagree({ by: 0.3, tick: 4 }).taken.correction?.kind).toBe('network');
    const sent = [1, 2, 3].map((seq) => input(seq, { forward: 1 }));
    let prediction = startedAt(SPAWN);
    for (const each of sent) {
      prediction = predictInput(prediction, { input: each, setup: SETUP });
    }
    const step = (player: PlayerState, each: PlayerInput) =>
      predictStep(player, { input: each, setup: SETUP });
    const afterOne = step(SPAWN, sent[0]);
    const one = takeState(prediction, {
      seat: seatAt(afterOne, 1),
      tick: 2,
      setup: SETUP,
    }).prediction;
    // Tick 3: no input came, and the server stood her still (as it does after waiting two
    // seconds), so `ack` stayed at 1.
    const stood = takeState(one, {
      seat: seatAt(step(afterOne, { ...sent[0], forward: 0, jump: false }), 1),
      tick: 3,
      setup: SETUP,
    });
    expect(stood.correction?.kind).toBe('network');
    // Tick 4 used 3: 2 was dropped, so `ack` went on by two in one tick.
    const dropped = takeState(one, {
      seat: seatAt(step(afterOne, sent[2]), 3),
      tick: 3,
      setup: SETUP,
    });
    expect(dropped.correction?.kind).toBe('network');
    expect(dropped.prediction.corrections.network).toEqual({
      count: 1,
      largest: dropped.correction?.size,
    });
  });

  it(`is the network’s past ${PREDICTION.ahead} inputs ahead, though the server uses each on time`, () => {
    // Room to run for longer than she is predicted ahead.
    const open = predictedOn(roomOn({ ...TEST_LEVEL, halfExtent: 50, blocks: [] }));
    const start = createPlayerState(open.spawn);
    const sent = Array.from({ length: PREDICTION.ahead + 10 }, (_, index) =>
      input(index + 1, { forward: 1 }),
    );
    let prediction = takeState(START_PREDICTION, {
      seat: seatAt(start, null),
      tick: 1,
      setup: open,
    }).prediction;
    for (const each of sent) {
      prediction = predictInput(prediction, { input: each, setup: open });
    }
    // The server uses input n at tick n + 1, on time: each state lets one more input in.
    let server = start;
    const taken: StateTaken[] = [];
    for (const [index, each] of sent.slice(0, 5).entries()) {
      server = predictStep(server, { input: each, setup: open });
      const next = takeState(prediction, {
        seat: seatAt(server, each.seq),
        tick: index + 2,
        setup: open,
      });
      prediction = next.prediction;
      taken.push(next);
    }
    // Each moved her a step she could not be predicted to take...
    expect(taken.every(({ correction }) => (correction?.size ?? 0) > 0.05)).toBe(true);
    // ...and none was the rules'.
    expect(prediction.corrections.rules.count).toBe(0);
    expect(prediction.corrections.network.count).toBe(5);
  });

  describe('by what the match did to her, which her page does not predict', () => {
    /** She is predicted one still input ahead; the server has her `by` metres off at tick 2. */
    function answered(
      change: Partial<SentSeat>,
      blasts: Parameters<typeof takeState>[1]['blasts'],
    ) {
      const sent = predictInput(startedAt(SPAWN), { input: input(1), setup: SETUP });
      const stepped = predictStep(SPAWN, { input: input(1), setup: SETUP });
      const off = { ...stepped, position: { ...stepped.position, x: stepped.position.x + 0.5 } };

      return takeState(sent, {
        seat: { ...seatAt(off, 1), ...change },
        tick: 2,
        blasts,
        setup: SETUP,
      }).correction?.kind;
    }
    const blast = { at: SPAWN.position, radius: 3, age: 0 };

    it('is the match’s: a blast of hers that has just gone off beside her', () => {
      expect(answered({}, [blast])).toBe('match');
    });

    it('is not for a blast that went off before, or out of reach', () => {
      expect(answered({}, [{ ...blast, age: 0.5 }])).not.toBe('match');
      expect(answered({}, [{ ...blast, at: { x: 40, y: 0, z: 40 } }])).not.toBe('match');
    });

    it('is the match’s as she goes down', () => {
      const { vitals } = seatAt(SPAWN, 1);

      expect(answered({ vitals: { ...vitals, health: 0, downFor: 0 } }, [])).toBe('match');
    });
  });
});
