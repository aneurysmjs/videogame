import { describe, expect, it } from 'vitest';
import { CONTENT } from '@/modules/game/infra/content';
import { TEST_LEVEL, TEST_TUNING } from '@/modules/game/lib/fixtures';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import {
  encodeMessage,
  type PlayerInput,
  readClientMessage,
  type SeatState,
} from '@/modules/game/lib/online/protocol';
import {
  createRoom,
  queueSeatInput,
  type Room,
  type RoomSetup,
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
  predictionSetup,
  predictStep,
  restartPrediction,
  START_PREDICTION,
  type StateTaken,
  takeState,
} from '@/modules/game/lib/onlineClient/prediction';
import { createPlayerState, type PlayerState } from '@/modules/game/lib/physics';
import { roomSetups } from '../../../../../server/setups';

const SETUP = predictionSetup({
  level: TEST_LEVEL,
  seats: 2,
  speed: TEST_TUNING.characters['test-player'].speed,
});

/** Input `seq`, standing still unless `change` says otherwise. */
function input(seq: number, change: Partial<PlayerInput> = {}): PlayerInput {
  return { seq, forward: 0, strafe: 0, turn: 0, jump: false, yaw: 0, pointing: null, ...change };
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

/** Inputs a player at random sends: keys held for a while, the camera turning, jumps, aim. */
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
      });
    }
    yaw += (random() - 0.5) * 0.2;
    const pointing = random() < 0.5 ? null : (random() - 0.5) * 2 * Math.PI;
    inputs.push(
      asRead({
        ...keys,
        seq,
        jump: random() < 0.03,
        yaw: Math.atan2(Math.sin(yaw), Math.cos(yaw)),
        pointing,
      }),
    );
  }

  return inputs;
}

/** A room on `setup` with `ana` in seat 0. */
function roomWithAna(setup: RoomSetup): Room {
  const taken = takeSeat(createRoom({ code: 'K7QF3M', level: 'test-level', seats: 2 }), {
    account: 'ana',
    name: 'ana',
    setup,
  });
  if (!taken) {
    throw new Error('No seat.');
  }
  return taken.room;
}

function anaOf(room: Room): PlayerState {
  const seat = room.seats[0];
  if (!seat) {
    throw new Error('Ana left.');
  }
  return seat.player;
}

/** Her seat as a state carries it, at `player`, the server having used inputs up to `ack`. */
function seatAt(player: PlayerState, ack: number | null): SeatState {
  return { connected: true, ack, player };
}

/** A prediction that has taken one state (tick 1, no input used) at `player`. */
function startedAt(player: PlayerState): Prediction {
  return takeState(START_PREDICTION, {
    seat: seatAt(player, null),
    tick: 1,
    setup: SETUP,
    index: 0,
  }).prediction;
}

const SPAWN = createPlayerState(TEST_LEVEL.spawn);

describe("her step, as the server's", () => {
  it.each([
    ['the tests’ level, at the tests’ speed', SETUP],
    [
      'yard, at the shipped speed',
      predictionSetup({
        level: CONTENT.levels.find((level) => level.id === 'yard') as Level,
        seats: 2,
        speed: defaultCharacter(CONTENT).tuning.speed,
      }),
    ],
  ])('is the room’s step to the last digit, on %s', (_, setup) => {
    let room = roomWithAna(setup);
    let predicted = anaOf(room);
    for (const each of randomInputs(seededRandom(7), 3_600)) {
      room = stepRoom(queueSeatInput(room, { seat: 0, input: each }), setup).room;
      predicted = predictStep(predicted, { input: each, setup, seat: 0 });
      expect(predicted).toStrictEqual(anaOf(room));
    }
    // She went somewhere: the walk is no standing still.
    expect(predicted.position).not.toEqual(createPlayerState(setup.spawns[0]).position);
  });

  it('works out each level as the game server does', () => {
    for (const [id, setup] of roomSetups(CONTENT)) {
      const level = CONTENT.levels.find((each) => each.id === id) as Level;
      expect(
        predictionSetup({
          level,
          seats: setup.spawns.length,
          speed: defaultCharacter(CONTENT).tuning.speed,
        }),
      ).toStrictEqual(setup);
    }
  });
});

describe('predicting her', () => {
  it('has no place for her before the first state, and keeps what she sent', () => {
    const sent = predictInput(START_PREDICTION, {
      input: input(1, { forward: 1 }),
      setup: SETUP,
      seat: 0,
    });
    expect(sent.player).toBeNull();
    expect(sent.pending).toEqual([input(1, { forward: 1 })]);
    expect(drawnPlayer(sent, 0.5)).toBeNull();
  });

  it('moves her at once, with the step the server will take', () => {
    const started = startedAt(SPAWN);
    const moved = predictInput(started, { input: input(1, { forward: 1 }), setup: SETUP, seat: 0 });
    expect(moved.player).toStrictEqual(
      predictStep(SPAWN, { input: input(1, { forward: 1 }), setup: SETUP, seat: 0 }),
    );
    expect(moved.player?.position).not.toEqual(SPAWN.position);
    expect(moved.before).toBe(started.player);
  });

  it('drops what the server used and steps the rest again on top of its answer', () => {
    let prediction = startedAt(SPAWN);
    const sent = [1, 2, 3, 4].map((seq) => input(seq, { forward: 1 }));
    for (const each of sent) {
      prediction = predictInput(prediction, { input: each, setup: SETUP, seat: 0 });
    }
    // The server used 1 and 2: its answer is her after them.
    const answer = sent
      .slice(0, 2)
      .reduce((player, each) => predictStep(player, { input: each, setup: SETUP, seat: 0 }), SPAWN);
    const taken = takeState(prediction, {
      seat: seatAt(answer, 2),
      tick: 3,
      setup: SETUP,
      index: 0,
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
      index: 0,
    }).prediction;
    const moved = createPlayerState({ x: 3, y: 0, z: 3 });
    expect(
      takeState(prediction, { seat: seatAt(moved, null), tick: 5, setup: SETUP, index: 0 })
        .prediction,
    ).toBe(prediction);
    expect(
      takeState(prediction, { seat: seatAt(moved, null), tick: 4, setup: SETUP, index: 0 })
        .prediction,
    ).toBe(prediction);
  });

  it('follows the server without counting anything while no input waits for an answer', () => {
    const elsewhere = createPlayerState({ x: 2, y: 0, z: 6 });
    const taken = takeState(startedAt(SPAWN), {
      seat: seatAt(elsewhere, null),
      tick: 2,
      setup: SETUP,
      index: 0,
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
        seat: 0,
      });
    }
    expect(prediction.pending).toHaveLength(PREDICTION.ahead + 5);
    expect(prediction.before).toBe(prediction.player);
    const more = predictInput(prediction, {
      input: input(99, { forward: 1 }),
      setup: SETUP,
      seat: 0,
    });
    expect(more.player).toBe(prediction.player);
  });

  it('starts again on a welcome, keeping the corrections counted', () => {
    const counted: Prediction = {
      ...startedAt(SPAWN),
      corrections: { rules: { count: 1, largest: 0.2 }, network: { count: 2, largest: 0.1 } },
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
    sent = predictInput(sent, { input: input(seq), setup: SETUP, seat: 0 });
  }
  const step = (player: PlayerState, seq: number) =>
    predictStep(player, { input: input(seq), setup: SETUP, seat: 0 });
  const first = step(SPAWN, 1);
  const waiting = takeState(sent, { seat: seatAt(first, 1), tick: 2, setup: SETUP, index: 0 });
  expect(waiting.correction).toBeNull();
  const was = step(first, 2);
  const answer = { ...was, position: { ...was.position, x: was.position.x + by } };

  const before = { ...waiting.prediction, smallGap };

  return {
    waiting: before,
    taken: takeState(before, { seat: seatAt(answer, 2), tick, setup: SETUP, index: 0 }),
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
      prediction = predictInput(prediction, { input: each, setup: SETUP, seat: 0 });
    }
    const step = (player: PlayerState, each: PlayerInput) =>
      predictStep(player, { input: each, setup: SETUP, seat: 0 });
    const afterOne = step(SPAWN, sent[0]);
    const one = takeState(prediction, {
      seat: seatAt(afterOne, 1),
      tick: 2,
      setup: SETUP,
      index: 0,
    }).prediction;
    // Tick 3: no input came, and the server stood her still (as it does after waiting two
    // seconds), so `ack` stayed at 1.
    const stood = takeState(one, {
      seat: seatAt(step(afterOne, { ...sent[0], forward: 0, jump: false }), 1),
      tick: 3,
      setup: SETUP,
      index: 0,
    });
    expect(stood.correction?.kind).toBe('network');
    // Tick 4 used 3: 2 was dropped, so `ack` went on by two in one tick.
    const dropped = takeState(one, {
      seat: seatAt(step(afterOne, sent[2]), 3),
      tick: 3,
      setup: SETUP,
      index: 0,
    });
    expect(dropped.correction?.kind).toBe('network');
    expect(dropped.prediction.corrections.network).toEqual({
      count: 1,
      largest: dropped.correction?.size,
    });
  });

  it(`is the network’s past ${PREDICTION.ahead} inputs ahead, though the server uses each on time`, () => {
    // Room to run for longer than she is predicted ahead.
    const open = predictionSetup({
      level: { ...TEST_LEVEL, halfExtent: 50, blocks: [] },
      seats: 2,
      speed: TEST_TUNING.characters['test-player'].speed,
    });
    const start = createPlayerState(open.spawns[0]);
    const sent = Array.from({ length: PREDICTION.ahead + 10 }, (_, index) =>
      input(index + 1, { forward: 1 }),
    );
    let prediction = takeState(START_PREDICTION, {
      seat: seatAt(start, null),
      tick: 1,
      setup: open,
      index: 0,
    }).prediction;
    for (const each of sent) {
      prediction = predictInput(prediction, { input: each, setup: open, seat: 0 });
    }
    // The server uses input n at tick n + 1, on time: each state lets one more input in.
    let server = start;
    const taken: StateTaken[] = [];
    for (const [index, each] of sent.slice(0, 5).entries()) {
      server = predictStep(server, { input: each, setup: open, seat: 0 });
      const next = takeState(prediction, {
        seat: seatAt(server, each.seq),
        tick: index + 2,
        setup: open,
        index: 0,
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
});
