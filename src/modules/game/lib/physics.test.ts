import { describe, expect, it } from 'vitest';
import type { Level } from '@/modules/game/lib/level';
import {
  createPlayerState,
  MOVEMENT,
  type MoveInput,
  type PlayerState,
  PLAYER_SIZE,
  stepPlayer,
} from '@/modules/game/lib/physics';

const DT = 1 / 60;
const idle: MoveInput = { x: 0, z: 0, jump: false };

const emptyLevel: Level = { halfExtent: 30, spawn: { x: 0, y: 0, z: 0 }, blocks: [] };

function run(state: PlayerState, input: MoveInput, level: Level, steps: number): PlayerState {
  let next = state;
  for (let i = 0; i < steps; i++) {
    next = stepPlayer(next, input, level, DT);
  }
  return next;
}

describe('stepPlayer', () => {
  it('walks at constant speed in the pressed direction', () => {
    const start = createPlayerState({ x: 0, y: 0, z: 0 });
    const after = run(start, { x: 1, z: 0, jump: false }, emptyLevel, 60);

    expect(after.position.x).toBeCloseTo(MOVEMENT.speed, 5);
    expect(after.position.z).toBe(0);
    expect(after.grounded).toBe(true);
  });

  it('is not faster on a diagonal', () => {
    const start = createPlayerState({ x: 0, y: 0, z: 0 });
    const after = run(start, { x: 1, z: -1, jump: false }, emptyLevel, 60);

    expect(Math.hypot(after.position.x, after.position.z)).toBeCloseTo(MOVEMENT.speed, 5);
  });

  it('faces the direction it moves and keeps facing it when stopped', () => {
    const start = createPlayerState({ x: 0, y: 0, z: 0 });
    const moving = stepPlayer(start, { x: 1, z: 0, jump: false }, emptyLevel, DT);
    const stopped = stepPlayer(moving, idle, emptyLevel, DT);

    expect(moving.facing).toBeCloseTo(Math.PI / 2);
    expect(stopped.facing).toBeCloseTo(Math.PI / 2);
  });

  it('jumps on a press, peaks near the expected height, and lands', () => {
    let state = stepPlayer(
      createPlayerState({ x: 0, y: 0, z: 0 }),
      { ...idle, jump: true },
      emptyLevel,
      DT,
    );
    expect(state.grounded).toBe(false);

    let peak = 0;
    for (let i = 0; i < 120; i++) {
      state = stepPlayer(state, idle, emptyLevel, DT);
      peak = Math.max(peak, state.position.y);
    }

    const expectedPeak = MOVEMENT.jumpSpeed ** 2 / (2 * MOVEMENT.gravity);
    expect(peak).toBeGreaterThan(expectedPeak * 0.9);
    expect(peak).toBeLessThan(expectedPeak * 1.05);
    expect(state.position.y).toBe(0);
    expect(state.grounded).toBe(true);
  });

  it('does not jump again in mid-air', () => {
    let state = stepPlayer(
      createPlayerState({ x: 0, y: 0, z: 0 }),
      { ...idle, jump: true },
      emptyLevel,
      DT,
    );
    state = run(state, idle, emptyLevel, 20);
    const velocityBefore = state.velocity.y;

    state = stepPlayer(state, { ...idle, jump: true }, emptyLevel, DT);

    expect(state.velocity.y).toBeLessThan(velocityBefore);
  });

  it('fires a jump pressed just before landing (jump buffer)', () => {
    const falling: PlayerState = {
      ...createPlayerState({ x: 0, y: 0.05, z: 0 }),
      grounded: false,
      velocity: { x: 0, y: -3, z: 0 },
      airTime: 1,
    };

    let state = stepPlayer(falling, { ...idle, jump: true }, emptyLevel, DT);
    expect(state.grounded).toBe(true);

    state = stepPlayer(state, idle, emptyLevel, DT);
    expect(state.velocity.y).toBeGreaterThan(0);
  });

  it('allows a jump just after walking off a ledge (coyote time)', () => {
    const ledge: Level = {
      ...emptyLevel,
      blocks: [{ min: { x: -5, y: 0, z: -5 }, max: { x: 0, y: 2, z: 5 } }].map((b) => ({
        ...b,
        color: '#000',
      })),
    };
    // Standing at the edge, walking off it.
    let state = createPlayerState({ x: PLAYER_SIZE.width / 2 - 0.05, y: 2, z: 0 });
    state = run(state, { x: 1, z: 0, jump: false }, ledge, 4);
    expect(state.grounded).toBe(false);

    state = stepPlayer(state, { x: 1, z: 0, jump: true }, ledge, DT);
    expect(state.velocity.y).toBeGreaterThan(0);
  });

  it('is stopped by the side of a block', () => {
    const wall: Level = {
      ...emptyLevel,
      blocks: [{ min: { x: 2, y: 0, z: -5 }, max: { x: 3, y: 3, z: 5 }, color: '#000' }],
    };
    const after = run(
      createPlayerState({ x: 0, y: 0, z: 0 }),
      { x: 1, z: 0, jump: false },
      wall,
      60,
    );

    expect(after.position.x).toBeCloseTo(2 - PLAYER_SIZE.width / 2);
  });

  it('slides along a wall when moving diagonally into it', () => {
    const wall: Level = {
      ...emptyLevel,
      blocks: [{ min: { x: 2, y: 0, z: -50 }, max: { x: 3, y: 3, z: 50 }, color: '#000' }],
    };
    const after = run(
      createPlayerState({ x: 0, y: 0, z: 0 }),
      { x: 1, z: -1, jump: false },
      wall,
      60,
    );

    expect(after.position.x).toBeCloseTo(2 - PLAYER_SIZE.width / 2);
    expect(after.position.z).toBeLessThan(-3);
  });

  it('lands on top of a block and stays there', () => {
    const step: Level = {
      ...emptyLevel,
      blocks: [{ min: { x: -2, y: 0, z: -2 }, max: { x: 2, y: 0.6, z: 2 }, color: '#000' }],
    };
    const above: PlayerState = { ...createPlayerState({ x: 0, y: 2, z: 0 }), grounded: false };
    const after = run(above, idle, step, 120);

    expect(after.position.y).toBe(0.6);
    expect(after.grounded).toBe(true);
  });

  it('can jump up onto a step it walks into', () => {
    const step: Level = {
      ...emptyLevel,
      blocks: [{ min: { x: 1, y: 0, z: -2 }, max: { x: 20, y: 1, z: 2 }, color: '#000' }],
    };
    let state = stepPlayer(
      createPlayerState({ x: 0, y: 0, z: 0 }),
      { x: 1, z: 0, jump: true },
      step,
      DT,
    );
    state = run(state, { x: 1, z: 0, jump: false }, step, 60);

    expect(state.position.y).toBe(1);
    expect(state.position.x).toBeGreaterThan(1);
  });

  it('bumps its head on a ceiling', () => {
    const ceiling: Level = {
      ...emptyLevel,
      blocks: [{ min: { x: -2, y: 2.2, z: -2 }, max: { x: 2, y: 2.7, z: 2 }, color: '#000' }],
    };
    let state = stepPlayer(
      createPlayerState({ x: 0, y: 0, z: 0 }),
      { ...idle, jump: true },
      ceiling,
      DT,
    );
    let highest = 0;
    for (let i = 0; i < 60; i++) {
      state = stepPlayer(state, idle, ceiling, DT);
      highest = Math.max(highest, state.position.y + PLAYER_SIZE.height);
    }

    expect(highest).toBeLessThanOrEqual(2.2 + 1e-9);
  });

  it('cannot leave the map', () => {
    const after = run(
      createPlayerState({ x: 0, y: 0, z: 0 }),
      { x: -1, z: 0, jump: false },
      emptyLevel,
      600,
    );

    expect(after.position.x).toBeCloseTo(-emptyLevel.halfExtent + PLAYER_SIZE.width / 2);
  });
});
