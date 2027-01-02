import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import { TEST_CONTENT, TEST_INPUT, TEST_LEVEL } from '@/modules/game/lib/fixtures';
import { stepMatch } from '@/modules/game/lib/match';
import { NO_LASER_PORT } from '@/modules/game/lib/noLaserPort';
import {
  AIM_REACH,
  asksAnything,
  gameInputOf,
  pressesOf,
  stillAs,
  withPresses,
} from '@/modules/game/lib/online/playerInput';
import type { PlayerInput } from '@/modules/game/lib/online/protocol';
import { createRoom, takeSeat } from '@/modules/game/lib/online/room';
import { matchSetupOf, roomSetupOf } from '@/modules/game/lib/online/roomSetup';
import { TEST_LOADOUT } from '@/modules/game/lib/onlineClient/testStates';
import { EYES } from '@/modules/game/lib/physics';
import { aimWithin, type GameInput } from '@/modules/game/lib/step/input';
import { createMatchState } from '@/modules/game/lib/step/matchState';

/** An input that asks for nothing, unless `change` says otherwise. */
const input = (change: Partial<PlayerInput> = {}): PlayerInput => ({
  ...stillAs({ ...TEST_INPUT, seq: 1 }),
  ...change,
});

const aimed = (x: number, y: number, z: number): PlayerInput =>
  input({ aim: { origin: { x: 1, y: 2, z: 3 }, direction: { x, y, z }, near: 1 } });

describe('an input as the step reads it', () => {
  it('has an aim one metre long, whatever length was sent', () => {
    for (const sent of [aimed(0, 3, 4), aimed(0, 0.003, 0.004), aimed(0, 0.6, 0.8)]) {
      const { direction } = gameInputOf(sent).aim;
      expect(direction.x).toBe(0);
      expect(direction.y).toBeCloseTo(0.6, 12);
      expect(direction.z).toBeCloseTo(0.8, 12);
    }
  });

  it('aims ahead when the direction sent is none', () => {
    expect(gameInputOf(aimed(0, 0, 0)).aim).toEqual({
      origin: { x: 1, y: 2, z: 3 },
      direction: { x: 0, y: 0, z: -1 },
      near: 1,
    });
  });
});

describe('where an aim starts', () => {
  const setup = roomSetupOf(TEST_CONTENT, 'test-level');
  const empty = createRoom({ code: 'K7QF3M', setup, seats: 1 });
  const seat = takeSeat(empty, { account: 'ana', name: 'Ana', loadout: TEST_LOADOUT, setup });
  const match = matchSetupOf(seat?.room ?? empty, setup);
  const eyes = { ...TEST_LEVEL.spawn, y: TEST_LEVEL.spawn.y + EYES };
  /** The shot fired on `input`, from the level's spawn. */
  const shotOf = (input: GameInput) =>
    stepMatch(createMatchState(match), {
      inputs: [[input]],
      dt: STEP,
      setup: match,
      ports: { laser: NO_LASER_PORT },
    }).match.seats[0].shots;
  const fired = (away: number) =>
    input({
      aim: {
        // Level with her eyes, to her side; it points at the floor ahead of her.
        origin: { x: eyes.x + away, y: eyes.y, z: eyes.z },
        direction: { x: 0, y: -0.6, z: -0.8 },
        near: 0,
      },
      trigger: { held: true, pressed: true, released: false },
    });

  it('is where the page says, up to the reach, and pulled in to it from further', () => {
    const from = { from: eyes, reach: AIM_REACH };
    const { aim } = gameInputOf(fired(AIM_REACH - 0.01));

    expect(aimWithin(aim, from)).toBe(aim);
    expect(aimWithin(gameInputOf(fired(20)).aim, from).origin.x).toBeCloseTo(eyes.x + AIM_REACH);
  });

  it('makes one from across the level the shot of one from the reach', () => {
    expect(shotOf(gameInputOf(fired(200)))).toEqual(shotOf(gameInputOf(fired(AIM_REACH))));
    expect(shotOf(gameInputOf(fired(4)))).not.toEqual(shotOf(gameInputOf(fired(AIM_REACH))));
  });

  it('is left as it is in single-player, whose step is not asked to hold it', () => {
    const { aimReach: _reach, ...free } = gameInputOf(fired(20));

    expect(shotOf(free)).not.toEqual(shotOf(gameInputOf(fired(20))));
  });
});

describe('what was pressed on an input', () => {
  it('is nothing on one that only holds keys', () => {
    const holding = input({ forward: 1, trigger: { held: true, pressed: false, released: false } });

    expect(pressesOf(holding)).toBeNull();
    expect(withPresses(holding, null)).toBe(holding);
  });

  it('is added to the next: every key, and the button down and up', () => {
    const dropped = input({
      jump: true,
      reload: true,
      detonate: true,
      trigger: { held: true, pressed: true, released: false },
    });
    const next = input({ trigger: { held: false, pressed: false, released: true } });

    expect(withPresses(next, pressesOf(dropped))).toMatchObject({
      jump: true,
      reload: true,
      detonate: true,
      trigger: { held: false, pressed: true, released: true },
    });
  });

  it('keeps the later of two weapon keys, or of a key and Q', () => {
    const key = (pick: PlayerInput['pick']) => input({ pick });
    const q = input({ swap: true });

    expect(withPresses(key(2), pressesOf(key(1)))).toMatchObject({ pick: 2, swap: false });
    expect(withPresses(q, pressesOf(key(1)))).toMatchObject({ pick: null, swap: true });
    expect(withPresses(key(2), pressesOf(q))).toMatchObject({ pick: 2, swap: false });
    expect(withPresses(input(), pressesOf(key(1)))).toMatchObject({ pick: 1, swap: false });
  });
});

describe('an input that asks for anything', () => {
  it('is a move, a turn, the trigger or a key, and not where she looks', () => {
    expect(asksAnything(input({ yaw: 2, run: true }))).toBe(false);
    for (const change of [
      { forward: 1 },
      { strafe: -1 },
      { turn: 1 },
      { jump: true },
      { pick: 1 },
      { swap: true },
      { reload: true },
      { detonate: true },
      { trigger: { held: true, pressed: false, released: false } },
    ] satisfies Partial<PlayerInput>[]) {
      expect(asksAnything(input(change)), JSON.stringify(change)).toBe(true);
    }
  });
});
