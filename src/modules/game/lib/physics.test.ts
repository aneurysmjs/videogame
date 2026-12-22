import { describe, expect, it } from 'vitest';
import { TEST_TUNING } from '@/modules/game/lib/fixtures';
import { COVER, type Level } from '@/modules/game/lib/level';
import {
  createPlayerState,
  knock,
  MOVEMENT,
  type MoveInput,
  type PlayerState,
  PLAYER_SIZE,
  risingOnAirJump,
  stepPlayer,
  jumped,
} from '@/modules/game/lib/physics';

const DT = 1 / 60;
const SPEED = TEST_TUNING.characters['test-player'].speed;
const idle: MoveInput = { x: 0, z: 0, jump: false };

const emptyLevel: Level = {
  halfExtent: 30,
  spawn: { x: 0, y: 0, z: 0 },
  blocks: [],
  enemies: [],
};

interface RunParams {
  input: MoveInput;
  level: Level;
  steps: number;
}

function run(state: PlayerState, { input, level, steps }: RunParams): PlayerState {
  let next = state;
  for (let i = 0; i < steps; i++) {
    next = stepPlayer(next, { input, level, dt: DT, speed: SPEED });
  }
  return next;
}

describe('stepPlayer', () => {
  it('speeds up to full speed in about a tenth of a second, then holds it', () => {
    const start = createPlayerState({ x: 0, y: 0, z: 0 });
    const right = { x: 1, z: 0, jump: false };

    const early = run(start, { input: right, level: emptyLevel, steps: 3 });
    expect(early.velocity.x).toBeGreaterThan(0);
    expect(early.velocity.x).toBeLessThan(SPEED);

    const later = run(start, { input: right, level: emptyLevel, steps: 10 });
    expect(later.velocity.x).toBeCloseTo(SPEED);

    const second = run(start, { input: right, level: emptyLevel, steps: 60 });
    expect(second.position.x).toBeGreaterThan(SPEED * 0.9);
    expect(second.position.z).toBe(0);
    expect(second.grounded).toBe(true);
  });

  it('stops quickly when the keys are released', () => {
    const running = run(createPlayerState({ x: 0, y: 0, z: 0 }), {
      input: { x: 1, z: 0, jump: false },
      level: emptyLevel,
      steps: 30,
    });
    const stopped = run(running, { input: idle, level: emptyLevel, steps: 10 });

    expect(stopped.velocity.x).toBe(0);
    expect(stopped.position.x - running.position.x).toBeLessThan(0.5);
  });

  it('is not faster on a diagonal', () => {
    const start = createPlayerState({ x: 0, y: 0, z: 0 });
    const after = run(start, { input: { x: 1, z: -1, jump: false }, level: emptyLevel, steps: 60 });

    expect(Math.hypot(after.velocity.x, after.velocity.z)).toBeCloseTo(SPEED, 5);
  });

  it('keeps its momentum in the air: steering is weaker than on the ground', () => {
    const running = run(createPlayerState({ x: 0, y: 0, z: 0 }), {
      input: { x: 1, z: 0, jump: false },
      level: emptyLevel,
      steps: 30,
    });
    const jumped = stepPlayer(running, {
      input: { x: 1, z: 0, jump: true },
      level: emptyLevel,
      dt: DT,
      speed: SPEED,
    });
    const airborneStop = run(jumped, { input: idle, level: emptyLevel, steps: 6 });
    const groundStop = run(running, { input: idle, level: emptyLevel, steps: 6 });

    expect(airborneStop.grounded).toBe(false);
    expect(airborneStop.velocity.x).toBeGreaterThan(groundStop.velocity.x);
    expect(airborneStop.velocity.x).toBeGreaterThan(SPEED / 2);
  });

  it('faces the direction it moves and keeps facing it when stopped', () => {
    const start = createPlayerState({ x: 0, y: 0, z: 0 });
    const moving = stepPlayer(start, {
      input: { x: 1, z: 0, jump: false },
      level: emptyLevel,
      dt: DT,
      speed: SPEED,
    });
    const stopped = stepPlayer(moving, { input: idle, level: emptyLevel, dt: DT, speed: SPEED });

    expect(moving.facing).toBeCloseTo(Math.PI / 2);
    expect(stopped.facing).toBeCloseTo(Math.PI / 2);
  });

  it('jumps on a press, peaks near the expected height, and lands', () => {
    let state = stepPlayer(createPlayerState({ x: 0, y: 0, z: 0 }), {
      input: { ...idle, jump: true },
      level: emptyLevel,
      dt: DT,
      speed: SPEED,
    });
    expect(state.grounded).toBe(false);

    let peak = 0;
    for (let i = 0; i < 120; i++) {
      state = stepPlayer(state, { input: idle, level: emptyLevel, dt: DT, speed: SPEED });
      peak = Math.max(peak, state.position.y);
    }

    const expectedPeak = MOVEMENT.jumpSpeed ** 2 / (2 * MOVEMENT.gravity);
    expect(peak).toBeGreaterThan(expectedPeak * 0.9);
    expect(peak).toBeLessThan(expectedPeak * 1.05);
    expect(state.position.y).toBe(0);
    expect(state.grounded).toBe(true);
  });

  it('fires a jump pressed just before landing (jump buffer), with no jump left in the air', () => {
    const falling: PlayerState = {
      ...createPlayerState({ x: 0, y: 0.05, z: 0 }),
      grounded: false,
      velocity: { x: 0, y: -3, z: 0 },
      airTime: 1,
      airJumps: MOVEMENT.airJumps,
    };

    let state = stepPlayer(falling, {
      input: { ...idle, jump: true },
      level: emptyLevel,
      dt: DT,
      speed: SPEED,
    });
    expect(state.grounded).toBe(true);

    state = stepPlayer(state, { input: idle, level: emptyLevel, dt: DT, speed: SPEED });
    expect(state.velocity.y).toBeGreaterThan(0);
  });

  it('allows a jump just after walking off a ledge (coyote time)', () => {
    const ledge: Level = {
      ...emptyLevel,
      blocks: [{ min: { x: -5, y: 0, z: -5 }, max: { x: 0, y: 2, z: 5 } }].map((b) => ({
        ...b,
        kind: 'block' as const,
        color: '#000',
      })),
    };
    // Standing at the edge, walking off it.
    let state = createPlayerState({ x: PLAYER_SIZE.width / 2 - 0.05, y: 2, z: 0 });
    state = run(state, { input: { x: 1, z: 0, jump: false }, level: ledge, steps: 4 });
    expect(state.grounded).toBe(false);

    state = stepPlayer(state, {
      input: { x: 1, z: 0, jump: true },
      level: ledge,
      dt: DT,
      speed: SPEED,
    });
    expect(state.velocity.y).toBeGreaterThan(0);
  });

  it('is stopped by the side of a block', () => {
    const wall: Level = {
      ...emptyLevel,
      blocks: [
        { min: { x: 2, y: 0, z: -5 }, max: { x: 3, y: 3, z: 5 }, kind: 'block', color: '#000' },
      ],
    };
    const after = run(createPlayerState({ x: 0, y: 0, z: 0 }), {
      input: { x: 1, z: 0, jump: false },
      level: wall,
      steps: 60,
    });

    expect(after.position.x).toBeCloseTo(2 - PLAYER_SIZE.width / 2);
    // Stopped, not still pushing into the wall at full speed.
    expect(after.velocity.x).toBe(0);
  });

  it('stays at a face where pushing her out lands a hair inside the block', () => {
    // A pillar of the yard's. Out of its x = 16 face, 16 + 0.4 − 0.4 is 15.999999999999998: the
    // next pass found her inside it, and pushed her out of another face, or up onto its top.
    const pillar: Level = {
      ...emptyLevel,
      blocks: [
        { min: { x: 14, y: 0, z: -8 }, max: { x: 16, y: 3, z: -6 }, kind: 'block', color: '#000' },
        {
          min: { x: -16, y: 0, z: 14 },
          max: { x: -14, y: 3, z: 16 },
          kind: 'block',
          color: '#000',
        },
      ],
    };
    const half = PLAYER_SIZE.width / 2;
    const intoX = run(createPlayerState({ x: 18, y: 0, z: -7 }), {
      input: { x: -1, z: 0, jump: false },
      level: pillar,
      steps: 60,
    });
    const intoZ = run(createPlayerState({ x: -15, y: 0, z: 18 }), {
      input: { x: 0, z: -1, jump: false },
      level: pillar,
      steps: 60,
    });

    expect(intoX.position).toEqual({ x: expect.closeTo(16 + half), y: 0, z: -7 });
    expect(intoZ.position).toEqual({ x: -15, y: 0, z: expect.closeTo(16 + half) });
    expect([intoX.grounded, intoZ.grounded]).toEqual([true, true]);
  });

  it('slides along a wall when moving diagonally into it', () => {
    const wall: Level = {
      ...emptyLevel,
      blocks: [
        { min: { x: 2, y: 0, z: -50 }, max: { x: 3, y: 3, z: 50 }, kind: 'block', color: '#000' },
      ],
    };
    const after = run(createPlayerState({ x: 0, y: 0, z: 0 }), {
      input: { x: 1, z: -1, jump: false },
      level: wall,
      steps: 60,
    });

    expect(after.position.x).toBeCloseTo(2 - PLAYER_SIZE.width / 2);
    expect(after.position.z).toBeLessThan(-3);
  });

  it('lands on top of a block and stays there', () => {
    const step: Level = {
      ...emptyLevel,
      blocks: [
        { min: { x: -2, y: 0, z: -2 }, max: { x: 2, y: 0.6, z: 2 }, kind: 'block', color: '#000' },
      ],
    };
    const above: PlayerState = { ...createPlayerState({ x: 0, y: 2, z: 0 }), grounded: false };
    const after = run(above, { input: idle, level: step, steps: 120 });

    expect(after.position.y).toBe(0.6);
    expect(after.grounded).toBe(true);
  });

  it('can jump up onto a step it walks into', () => {
    const step: Level = {
      ...emptyLevel,
      blocks: [
        { min: { x: 1, y: 0, z: -2 }, max: { x: 20, y: 1, z: 2 }, kind: 'block', color: '#000' },
      ],
    };
    let state = stepPlayer(createPlayerState({ x: 0, y: 0, z: 0 }), {
      input: { x: 1, z: 0, jump: true },
      level: step,
      dt: DT,
      speed: SPEED,
    });
    state = run(state, { input: { x: 1, z: 0, jump: false }, level: step, steps: 60 });

    expect(state.position.y).toBe(1);
    expect(state.position.x).toBeGreaterThan(1);
  });

  it('bumps its head on a ceiling', () => {
    const ceiling: Level = {
      ...emptyLevel,
      blocks: [
        {
          min: { x: -2, y: 2.2, z: -2 },
          max: { x: 2, y: 2.7, z: 2 },
          kind: 'block',
          color: '#000',
        },
      ],
    };
    let state = stepPlayer(createPlayerState({ x: 0, y: 0, z: 0 }), {
      input: { ...idle, jump: true },
      level: ceiling,
      dt: DT,
      speed: SPEED,
    });
    let highest = 0;
    for (let i = 0; i < 60; i++) {
      state = stepPlayer(state, { input: idle, level: ceiling, dt: DT, speed: SPEED });
      highest = Math.max(highest, state.position.y + PLAYER_SIZE.height);
    }

    expect(highest).toBeLessThanOrEqual(2.2 + 1e-9);
  });

  it('cannot leave the map', () => {
    const after = run(createPlayerState({ x: 0, y: 0, z: 0 }), {
      input: { x: -1, z: 0, jump: false },
      level: emptyLevel,
      steps: 600,
    });

    expect(after.position.x).toBeCloseTo(-emptyLevel.halfExtent + PLAYER_SIZE.width / 2);
  });
});

describe('a jump made in the air', () => {
  const jump: MoveInput = { ...idle, jump: true };

  /** One step of `input` on the open floor. */
  function step(state: PlayerState, input: MoveInput = idle): PlayerState {
    return stepPlayer(state, { input, level: emptyLevel, dt: DT, speed: SPEED });
  }

  /** In the air, `steps` after jumping off the floor. */
  function airborne(steps: number): PlayerState {
    return run(step(createPlayerState(emptyLevel.spawn), jump), {
      input: idle,
      level: emptyLevel,
      steps,
    });
  }

  /** The highest her feet get from `state` on, with nothing pressed. */
  function peakFrom(state: PlayerState): number {
    let next = state;
    let peak = state.position.y;

    while (!next.grounded) {
      next = step(next);
      peak = Math.max(peak, next.position.y);
    }

    return peak;
  }

  it('fires on the press, while she is still rising', () => {
    const rising = airborne(6);
    const again = step(rising, jump);

    expect(rising.velocity.y).toBeGreaterThan(0);
    expect(again.velocity.y).toBeCloseTo(MOVEMENT.airJumpSpeed - MOVEMENT.gravity * DT);
    expect(again.airJumps).toBe(1);
  });

  it('fires on the press while she is falling, and sends her back up', () => {
    const falling = airborne(30);
    const again = step(falling, jump);

    expect(falling.velocity.y).toBeLessThan(0);
    expect(again.velocity.y).toBeGreaterThan(0);
    expect(again.position.y).toBeGreaterThan(falling.position.y);
  });

  it('is the only one: a third press in the air does nothing until she lands', () => {
    const twice = step(airborne(12), jump);
    const coasting = run(twice, { input: idle, level: emptyLevel, steps: 5 });
    const third = step(coasting, jump);

    expect(third.velocity.y).toBeCloseTo(step(coasting).velocity.y);
    expect(third.airJumps).toBe(1);
  });

  it('comes back when she lands', () => {
    let state = step(airborne(12), jump);
    while (!state.grounded) {
      state = step(state);
    }
    expect(state.airJumps).toBe(0);

    // Off the floor again, and again in the air.
    const again = step(run(step(state, jump), { input: idle, level: emptyLevel, steps: 12 }), jump);

    expect(again.airJumps).toBe(1);
    expect(again.velocity.y).toBeCloseTo(MOVEMENT.airJumpSpeed - MOVEMENT.gravity * DT);
  });

  it('is still hers after a jump just off a ledge (coyote time), and after walking off one', () => {
    const ledge: Level = {
      ...emptyLevel,
      blocks: [
        { min: { x: -5, y: 0, z: -5 }, max: { x: 0, y: 2, z: 5 }, kind: 'block', color: '#000' },
      ],
    };
    const walk: MoveInput = { x: 1, z: 0, jump: false };
    const onLedge = (input: MoveInput) => (state: PlayerState) =>
      stepPlayer(state, { input, level: ledge, dt: DT, speed: SPEED });
    const off = run(createPlayerState({ x: PLAYER_SIZE.width / 2 - 0.05, y: 2, z: 0 }), {
      input: walk,
      level: ledge,
      steps: 4,
    });

    // Pressed within the coyote time: a jump from the ground, which spends nothing.
    const coyote = onLedge({ ...walk, jump: true })(off);
    expect(coyote.velocity.y).toBeCloseTo(MOVEMENT.jumpSpeed - MOVEMENT.gravity * DT);
    expect(coyote.airJumps).toBe(0);
    expect(onLedge({ ...walk, jump: true })(onLedge(walk)(coyote)).airJumps).toBe(1);

    // Pressed too late for that: it is the jump in the air.
    const late = run(off, { input: walk, level: ledge, steps: 12 });
    const saved = onLedge({ ...walk, jump: true })(late);
    expect(late.airTime).toBeGreaterThan(MOVEMENT.coyoteTime);
    expect(saved.velocity.y).toBeGreaterThan(0);
    expect(saved.airJumps).toBe(1);
  });

  it('takes her higher than one jump, and never onto a wall from the floor', () => {
    const single = peakFrom(airborne(0));
    // Pressed at every moment of the first jump: the best of them is at its top.
    const best = Math.max(
      ...Array.from({ length: 40 }, (_, steps) => peakFrom(step(airborne(steps), jump))),
    );

    expect(best).toBeGreaterThan(single + 0.8);
    expect(best).toBeLessThan(COVER.wall.height - 0.1);
    expect(best).toBeLessThan(COVER.pillar.height - 0.1);
  });

  it('is a jump like the first, though she was rising already', () => {
    const rising = airborne(6);
    const again = step(rising, jump);

    expect(jumped(rising, again)).toBe(true);
    expect(jumped(again, step(again))).toBe(false);
  });

  it('has her rising on it until the top, and not on the first jump', () => {
    const first = airborne(6);
    let state = step(first, jump);
    let rising = 0;

    expect(risingOnAirJump(first)).toBe(false);
    while (risingOnAirJump(state)) {
      rising += 1;
      state = step(state);
    }

    // About airJumpSpeed / gravity seconds of it.
    expect(rising * DT).toBeCloseTo(MOVEMENT.airJumpSpeed / MOVEMENT.gravity, 1);
    expect(state.velocity.y).toBeLessThanOrEqual(0);
    while (!state.grounded) {
      state = step(state);
      expect(risingOnAirJump(state)).toBe(false);
    }
  });

  it('never puts her on a wall with a blast either, whenever it lifts her', () => {
    const lifted = (state: PlayerState) => knock(state, { x: 0, y: 100, z: 0 });
    // Both jumps, the second at every moment of the first, then a blast at every moment after.
    let best = 0;
    for (let first = 0; first < 40; first += 2) {
      const twice = step(airborne(first), jump);
      for (let after = 0; after < 40; after += 2) {
        const coasting = run(twice, { input: idle, level: emptyLevel, steps: after });
        best = Math.max(best, peakFrom(lifted(coasting)));
      }
    }

    expect(best).toBeGreaterThan(peakFrom(step(airborne(20), jump)));
    expect(best).toBeLessThan(COVER.wall.height - 0.05);
  });
});

describe('knock', () => {
  const standing = createPlayerState(emptyLevel.spawn);

  it('adds a blast’s push over the floor, and lifts her off it', () => {
    const thrown = knock(standing, { x: 3, y: 1, z: -2 });

    expect(thrown.velocity).toEqual({ x: 3, y: 1, z: -2 });
    expect(thrown.grounded).toBe(false);
    // A step later she is in the air, not jumping: no jump's sound, no drones under her.
    const next = stepPlayer(thrown, { input: idle, level: emptyLevel, dt: DT, speed: SPEED });
    expect(next.position.y).toBeGreaterThan(0);
    expect(jumped(thrown, next)).toBe(false);
    expect(risingOnAirJump(next)).toBe(false);
  });

  it('lifts her no more than knockLift, and never adds to a jump', () => {
    expect(knock(standing, { x: 0, y: 50, z: 0 }).velocity.y).toBe(MOVEMENT.knockLift);
    const rising = { ...standing, grounded: false, velocity: { x: 0, y: 6, z: 0 } };
    expect(knock(rising, { x: 0, y: 2, z: 0 }).velocity.y).toBe(6);
  });

  it('leaves a fall, and her feet, alone without a lift', () => {
    const falling = { ...standing, grounded: false, velocity: { x: 0, y: -5, z: 0 } };

    expect(knock(falling, { x: 1, y: 0, z: 0 }).velocity).toEqual({ x: 1, y: -5, z: 0 });
    expect(knock(standing, { x: 1, y: 0, z: 0 }).grounded).toBe(true);
  });

  it('throws her well over a metre at 9 m/s, and she stops where she lands', () => {
    let state = knock(standing, { x: 9, y: MOVEMENT.knockLift, z: 0 });
    for (let i = 0; i < 60; i++) {
      state = stepPlayer(state, { input: idle, level: emptyLevel, dt: DT, speed: SPEED });
    }

    expect(state.position.x - standing.position.x).toBeGreaterThan(1.2);
    expect(state.grounded).toBe(true);
    expect(state.velocity.x).toBe(0);
  });
});

describe('jumped', () => {
  const start = createPlayerState(emptyLevel.spawn);

  it('is true on the step a jump begins, and only that one', () => {
    let state = start;
    const steps: boolean[] = [];

    for (let i = 0; i < 90; i++) {
      const next = stepPlayer(state, {
        input: { ...idle, jump: i === 0 },
        level: emptyLevel,
        dt: DT,
        speed: SPEED,
      });
      steps.push(jumped(state, next));
      state = next;
    }

    expect(steps[0]).toBe(true);
    expect(steps.filter(Boolean)).toHaveLength(1);
    expect(state.grounded).toBe(true);
  });

  it('is false for walking, standing and falling', () => {
    const walked = stepPlayer(start, {
      input: { x: 1, z: 0, jump: false },
      level: emptyLevel,
      dt: DT,
      speed: SPEED,
    });
    const dropped = { ...start, position: { x: 0, y: 5, z: 0 }, grounded: false };
    const falling = stepPlayer(dropped, { input: idle, level: emptyLevel, dt: DT, speed: SPEED });

    expect(jumped(start, walked)).toBe(false);
    expect(
      jumped(start, stepPlayer(start, { input: idle, level: emptyLevel, dt: DT, speed: SPEED })),
    ).toBe(false);
    expect(jumped(dropped, falling)).toBe(false);
  });

  it('is true when a jump pressed in mid-air fires on landing', () => {
    // Just above the floor, falling, with the jump pressed: it fires as the player lands.
    let state: PlayerState = {
      ...start,
      position: { x: 0, y: 0.3, z: 0 },
      velocity: { x: 0, y: -6, z: 0 },
      grounded: false,
      airTime: 1,
      airJumps: MOVEMENT.airJumps,
    };
    let jumps = 0;

    for (let i = 0; i < 12; i++) {
      const next = stepPlayer(state, {
        input: { ...idle, jump: i === 0 },
        level: emptyLevel,
        dt: DT,
        speed: SPEED,
      });
      jumps += jumped(state, next) ? 1 : 0;
      state = next;
    }

    expect(jumps).toBe(1);
  });
});
