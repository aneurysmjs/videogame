import { describe, expect, it } from 'vitest';
import type { Loadout } from '@/modules/game/lib/content';
import {
  TEST_CONTENT,
  TEST_INPUT,
  TEST_LEVEL,
  TEST_LEVEL_DEFINITION,
} from '@/modules/game/lib/fixtures';
import type { Level, Vec3 } from '@/modules/game/lib/level';
import type { PlayerInput, SentSeat, StateMessage } from '@/modules/game/lib/online/protocol';
import { createRoom, type Room, takeSeat } from '@/modules/game/lib/online/room';
import { matchSetupOf, type RoomSetup, roomSetupOf } from '@/modules/game/lib/online/roomSetup';
import {
  type PredictionSetup,
  predictionSetupOf,
  sentHers,
  stepHers,
} from '@/modules/game/lib/onlineClient/herPart';
import {
  drawnPlayer,
  fadeGap,
  PREDICTION,
  type Prediction,
  predictInput,
  restartPrediction,
  START_PREDICTION,
  type StateTaken,
  takeState,
} from '@/modules/game/lib/onlineClient/prediction';
import { TEST_LOADOUT, testSeat, testState } from '@/modules/game/lib/onlineClient/testStates';
import { createPlayerState, type PlayerState } from '@/modules/game/lib/physics';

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

interface Answer {
  seat: SentSeat;
  tick: number;
  blasts?: StateMessage['explosions']['going'];
  setup?: PredictionSetup;
}

/** `prediction` with the state of `tick` taken, `seat` hers in it. */
function answer(prediction: Prediction, { seat, tick, blasts = [], setup = SETUP }: Answer) {
  const explosions = { going: blasts, nextId: blasts.length + 1 };

  return takeState(prediction, { state: testState(tick, [seat], { explosions }), setup });
}

/** `prediction` with `each` sent. */
function send(prediction: Prediction, each: PlayerInput, setup = SETUP): Prediction {
  return predictInput(prediction, { input: each, setup }).prediction;
}

/** Her movement after `each`, from `player`, as the server steps it. */
function step(player: PlayerState, each: PlayerInput, setup = SETUP): PlayerState {
  const seat = testSeat(player);

  return stepHers(sentHers(seat, testState(1, [seat]), setup), each, setup).hers.her.player;
}

/** A prediction that has taken one state (tick 1, no input used) at `player`. */
function startedAt(player: PlayerState): Prediction {
  return answer(START_PREDICTION, { seat: seatAt(player, null), tick: 1 }).prediction;
}

const SPAWN = createPlayerState(TEST_LEVEL.spawn);

describe('predicting her', () => {
  it('has no place for her before the first state, and keeps what she sent', () => {
    const sent = send(START_PREDICTION, input(1, { forward: 1 }));
    expect(sent.hers).toBeNull();
    expect(sent.pending).toEqual([input(1, { forward: 1 })]);
    expect(drawnPlayer(sent, 0.5)).toBeNull();
  });

  it('moves her at once, with the step the server will take', () => {
    const started = startedAt(SPAWN);
    const moved = send(started, input(1, { forward: 1 }));
    expect(moved.hers?.her.player).toStrictEqual(step(SPAWN, input(1, { forward: 1 })));
    expect(moved.hers?.her.player.position).not.toEqual(SPAWN.position);
    expect(moved.before).toBe(started.hers);
  });

  it('drops what the server used and steps the rest again on top of its answer', () => {
    let prediction = startedAt(SPAWN);
    const sent = [1, 2, 3, 4].map((seq) => input(seq, { forward: 1 }));
    for (const each of sent) {
      prediction = send(prediction, each);
    }
    // The server used 1 and 2: its answer is her after them.
    const used = sent.slice(0, 2).reduce((player, each) => step(player, each), SPAWN);
    const taken = answer(prediction, { seat: seatAt(used, 2), tick: 3 });
    expect(taken.prediction.pending).toEqual(sent.slice(2));
    expect(taken.prediction.hers?.her.player).toStrictEqual(prediction.hers?.her.player);
    expect(taken.correction).toBeNull();
  });

  it('takes no state older than the last one', () => {
    const { prediction } = answer(startedAt(SPAWN), { seat: seatAt(SPAWN, null), tick: 5 });
    const moved = createPlayerState({ x: 3, y: 0, z: 3 });
    expect(answer(prediction, { seat: seatAt(moved, null), tick: 5 }).prediction).toBe(prediction);
    expect(answer(prediction, { seat: seatAt(moved, null), tick: 4 }).prediction).toBe(prediction);
  });

  it('follows the server without counting anything while no input waits for an answer', () => {
    const elsewhere = createPlayerState({ x: 2, y: 0, z: 6 });
    const taken = answer(startedAt(SPAWN), { seat: seatAt(elsewhere, null), tick: 2 });
    expect(taken.prediction.hers?.her.player).toStrictEqual(elsewhere);
    expect(taken.correction).toBeNull();
    expect(taken.prediction.corrections).toEqual(START_PREDICTION.corrections);
  });

  it(`stands still past ${PREDICTION.ahead} inputs with no answer, and keeps them`, () => {
    let prediction = startedAt(SPAWN);
    for (let seq = 1; seq <= PREDICTION.ahead + 5; seq++) {
      prediction = send(prediction, input(seq, { forward: 1 }));
    }
    expect(prediction.pending).toHaveLength(PREDICTION.ahead + 5);
    expect(prediction.before).toBe(prediction.hers);
    const more = send(prediction, input(99, { forward: 1 }));
    expect(more.hers).toBe(prediction.hers);
  });

  it('starts again on a welcome, keeping the corrections counted', () => {
    const counted: Prediction = {
      ...startedAt(SPAWN),
      corrections: {
        rules: { count: 1, largest: 0.2 },
        network: { count: 2, largest: 0.1 },
        match: { count: 3, largest: 2 },
      },
      weapon: { rules: 4, network: 5, match: 6 },
    };
    const again = restartPrediction(counted);
    expect(again).toEqual({
      ...START_PREDICTION,
      corrections: counted.corrections,
      weapon: counted.weapon,
    });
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
    sent = send(sent, input(seq));
  }
  const first = step(SPAWN, input(1));
  const waiting = answer(sent, { seat: seatAt(first, 1), tick: 2 });
  expect(waiting.correction).toBeNull();
  const was = step(first, input(2));
  const off = { ...was, position: { ...was.position, x: was.position.x + by } };

  const before = { ...waiting.prediction, smallGap };

  return {
    waiting: before,
    taken: answer(before, { seat: seatAt(off, 2), tick }),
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
      position: waiting.hers?.her.player.position,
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
      prediction = send(prediction, each);
    }
    const afterOne = step(SPAWN, sent[0]);
    const one = answer(prediction, { seat: seatAt(afterOne, 1), tick: 2 }).prediction;
    // Tick 3: no input came, and the server stood her still (as it does after waiting two
    // seconds), so `ack` stayed at 1.
    const stood = answer(one, {
      seat: seatAt(step(afterOne, { ...sent[0], forward: 0, jump: false }), 1),
      tick: 3,
    });
    expect(stood.correction?.kind).toBe('network');
    // Tick 4 used 3: 2 was dropped, so `ack` went on by two in one tick.
    const dropped = answer(one, { seat: seatAt(step(afterOne, sent[2]), 3), tick: 3 });
    expect(dropped.correction?.kind).toBe('network');
    expect(dropped.prediction.corrections.network).toEqual({
      count: 1,
      largest: dropped.correction?.size,
    });
  });

  it(`is the network’s past ${PREDICTION.ahead} inputs ahead, though the server uses each on time`, () => {
    // Room to run for longer than she is predicted ahead.
    const open = predictedOn(roomOn({ ...TEST_LEVEL, halfExtent: 50, blocks: [] }));
    const start = open.fresh.her.player;
    const sent = Array.from({ length: PREDICTION.ahead + 10 }, (_, index) =>
      input(index + 1, { forward: 1 }),
    );
    let { prediction } = answer(START_PREDICTION, {
      seat: seatAt(start, null),
      tick: 1,
      setup: open,
    });
    for (const each of sent) {
      prediction = send(prediction, each, open);
    }
    // The server uses input n at tick n + 1, on time: each state lets one more input in.
    let server = start;
    const taken: StateTaken[] = [];
    for (const [index, each] of sent.slice(0, 5).entries()) {
      server = step(server, each, open);
      const next = answer(prediction, {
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
    function answered(change: Partial<SentSeat>, blasts: Answer['blasts']) {
      const sent = send(startedAt(SPAWN), input(1));
      const stepped = step(SPAWN, input(1));
      const off = { ...stepped, position: { ...stepped.position, x: stepped.position.x + 0.5 } };

      return answer(sent, { seat: { ...seatAt(off, 1), ...change }, tick: 2, blasts }).correction
        ?.kind;
    }
    const blast = { id: 1, at: SPAWN.position, radius: 3, weapon: 'rocket-launcher', age: 0 };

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

describe('a shot of hers', () => {
  const TRIGGER = { held: true, pressed: true, released: false };

  /** The server has used an input of hers already (0): the next is in step with its tick. */
  const going = () => answer(START_PREDICTION, { seat: seatAt(SPAWN, 0), tick: 1 }).prediction;

  /** She fires once with the first of two inputs, and the server answers it, at `tick`, as `seat`. */
  function shot(seat: (fired: SentSeat) => SentSeat, tick = 2) {
    const fired = send(going(), input(1, { trigger: TRIGGER }));
    const {
      interceptions: _stopped,
      before: _before,
      ...hers
    } = fired.hers?.her ?? SETUP.fresh.her;
    const sent = send(fired, input(2));
    const truly = seat({ ...hers, connected: true, ack: 1 });

    return { sent, taken: answer(sent, { seat: truly, tick }).prediction };
  }
  /** As the server has her when it did not fire it. */
  const notFired = ({ player }: SentSeat) => seatAt(player, 1);

  it('leaves at once, its round spent and its sound made, before the server has heard of it', () => {
    const { prediction, events } = predictInput(startedAt(SPAWN), {
      input: input(1, { trigger: TRIGGER }),
      setup: SETUP,
    });
    const [id] = TEST_LOADOUT.weapons;
    const rounds = (of: Prediction) => of.hers?.her.weapons[id]?.magazine?.rounds ?? Number.NaN;

    expect(rounds(prediction)).toBe(rounds(startedAt(SPAWN)) - 1);
    expect(prediction.shots.flatMap(({ shots }) => shots)).toHaveLength(1);
    expect(events).toContainEqual(expect.objectContaining({ kind: 'playerFired', seat: 0 }));
  });

  it('the server fired too is not counted, nor fired again', () => {
    const { sent, taken } = shot((fired) => fired);

    expect(taken.weapon).toEqual(START_PREDICTION.weapon);
    expect(taken.hers?.her.weapons).toStrictEqual(sent.hers?.her.weapons);
  });

  it('the server never fired is counted once, by why, and its round is back', () => {
    const { taken } = shot(notFired);

    expect(taken.weapon).toEqual({ rules: 1, network: 0, match: 0 });
    expect(taken.hers?.her.weapons).toStrictEqual(startedAt(SPAWN).hers?.her.weapons);
    expect(shot(notFired, 3).taken.weapon).toEqual({ rules: 0, network: 1, match: 0 });
    const again = answer(taken, { seat: seatAt(step(SPAWN, input(1)), 2), tick: 3 }).prediction;
    expect(again.weapon).toEqual(taken.weapon);
  });

  it('is the match’s when she went down instead of firing it', () => {
    const down = shot((fired) => ({
      ...notFired(fired),
      vitals: { ...fired.vitals, health: 0, downFor: 0 },
    }));

    expect(down.taken.weapon).toEqual({ rules: 0, network: 0, match: 1 });
  });
});
