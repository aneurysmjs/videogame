import { describe, expect, it } from 'vitest';
import { TEST_TUNING } from '@/modules/game/lib/fixtures';
import type { Level } from '@/modules/game/lib/level';
import {
  createPlayerState,
  MOVEMENT,
  type MoveInput,
  type PlayerState,
  PLAYER_SIZE,
  stepPlayer,
  jumped,
} from '@/modules/game/lib/physics';

const DT = 1 / 60;
const SPEED = TEST_TUNING.character.speed;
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

  it('does not jump again in mid-air', () => {
    let state = stepPlayer(createPlayerState({ x: 0, y: 0, z: 0 }), {
      input: { ...idle, jump: true },
      level: emptyLevel,
      dt: DT,
      speed: SPEED,
    });
    state = run(state, { input: idle, level: emptyLevel, steps: 20 });
    const velocityBefore = state.velocity.y;

    state = stepPlayer(state, {
      input: { ...idle, jump: true },
      level: emptyLevel,
      dt: DT,
      speed: SPEED,
    });

    expect(state.velocity.y).toBeLessThan(velocityBefore);
  });

  it('fires a jump pressed just before landing (jump buffer)', () => {
    const falling: PlayerState = {
      ...createPlayerState({ x: 0, y: 0.05, z: 0 }),
      grounded: false,
      velocity: { x: 0, y: -3, z: 0 },
      airTime: 1,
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
