import { CHARACTER_TUNING } from '@/modules/game/lib/character';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';

/**
 * Player movement as a pure function of (state, input, level, dt). No three.js, no DOM: the engine
 * calls it at a fixed timestep and only *draws* the result, so every rule here is unit-testable.
 */

/** The player's collider. `position` is the center of its feet, so `y` is the height it stands at. */
export const PLAYER_SIZE = { width: 0.8, height: 1.8 } as const;

/** How the player moves. Run speed is not here: it is the editor's (`CharacterTuning.speed`). */
export const MOVEMENT = {
  /**
   * How fast horizontal velocity reaches what the keys ask for, units/s². On the ground it takes
   * about a tenth of a second: snappy, but not robotic. In the air it is a third of that, so a jump
   * keeps its momentum and can only be steered, not stopped dead.
   */
  groundAcceleration: 60,
  airAcceleration: 20,
  /** Initial upward velocity of a jump: peak height is jumpSpeed² / (2 · gravity) ≈ 1.45 units. */
  jumpSpeed: 8.5,
  gravity: 25,
  maxFallSpeed: 40,
  /** A jump pressed this long before landing still fires on landing. */
  jumpBuffer: 0.12,
  /** A jump pressed this long after walking off a ledge still fires. */
  coyoteTime: 0.1,
} as const;

/**
 * One step of player intent, in world axes: `x`/`z` is the direction of travel (length ≤ 1 is a
 * fraction of full speed; longer is normalised). `jump` is true only on the step the jump key was
 * *pressed*, not while it is held.
 */
export interface MoveInput {
  x: number;
  z: number;
  jump: boolean;
  /** Which way to face. Omitted: face the direction of travel (and keep facing it when stopped). */
  facing?: number;
}

export interface PlayerState {
  position: Vec3;
  velocity: Vec3;
  grounded: boolean;
  /** Yaw in radians; 0 faces +z. Kept when the player stops so it doesn't snap back. */
  facing: number;
  /** Seconds left in which a buffered jump press may still fire. */
  jumpBuffer: number;
  /** Seconds since the player last stood on something. */
  airTime: number;
}

export function createPlayerState(spawn: Vec3): PlayerState {
  return {
    position: { ...spawn },
    velocity: { x: 0, y: 0, z: 0 },
    grounded: true,
    facing: Math.PI,
    jumpBuffer: 0,
    airTime: 0,
  };
}

/** The box the player fills, standing with its feet at `p`. */
export function playerBox(p: Vec3): Box {
  const half = PLAYER_SIZE.width / 2;

  return {
    min: { x: p.x - half, y: p.y, z: p.z - half },
    max: { x: p.x + half, y: p.y + PLAYER_SIZE.height, z: p.z + half },
  };
}

/** Strict on purpose: touching faces don't overlap, so standing *on* a block isn't inside it. */
export function overlaps(a: Box, b: Box): boolean {
  return (
    a.min.x < b.max.x &&
    a.max.x > b.min.x &&
    a.min.y < b.max.y &&
    a.max.y > b.min.y &&
    a.min.z < b.max.z &&
    a.max.z > b.min.z
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Advance the player by `dt` seconds. Movement is resolved one axis at a time (x, then z, then y)
 * so that sliding along a wall and landing on a block each fall out of a single rule: undo the
 * part of the move that went inside something.
 */
export function stepPlayer(
  state: PlayerState,
  {
    input,
    level,
    dt,
    speed = CHARACTER_TUNING.speed,
  }: { input: MoveInput; level: Colliders; dt: number; speed?: number },
): PlayerState {
  const position = { ...state.position };
  const velocity = { ...state.velocity };
  const half = PLAYER_SIZE.width / 2;

  // Normalised so a diagonal is not faster than a straight line.
  const length = Math.hypot(input.x, input.z);
  const dirX = length > 1 ? input.x / length : input.x;
  const dirZ = length > 1 ? input.z / length : input.z;

  // Accelerate toward the target velocity, by at most `acceleration · dt` this step.
  const acceleration = state.grounded ? MOVEMENT.groundAcceleration : MOVEMENT.airAcceleration;
  const gapX = dirX * speed - velocity.x;
  const gapZ = dirZ * speed - velocity.z;
  const gap = Math.hypot(gapX, gapZ);
  const change = Math.min(1, (acceleration * dt) / (gap || 1));
  velocity.x += gapX * change;
  velocity.z += gapZ * change;

  const facing = input.facing ?? (length > 0 ? Math.atan2(dirX, dirZ) : state.facing);

  let jumpBuffer = input.jump ? MOVEMENT.jumpBuffer : Math.max(0, state.jumpBuffer - dt);
  let airTime = state.airTime;

  const canJump = state.grounded || airTime <= MOVEMENT.coyoteTime;

  if (jumpBuffer > 0 && canJump && velocity.y <= 0) {
    velocity.y = MOVEMENT.jumpSpeed;
    jumpBuffer = 0;
    // Spend the coyote window, so one press can't jump twice.
    airTime = MOVEMENT.coyoteTime + dt;
  }

  velocity.y = Math.max(velocity.y - MOVEMENT.gravity * dt, -MOVEMENT.maxFallSpeed);

  // x
  position.x += velocity.x * dt;
  for (const block of level.blocks) {
    if (overlaps(playerBox(position), block)) {
      position.x = velocity.x > 0 ? block.min.x - half : block.max.x + half;
      // A wall stops you; it shouldn't leave you pressing into it at full speed.
      velocity.x = 0;
    }
  }

  // z
  position.z += velocity.z * dt;
  for (const block of level.blocks) {
    if (overlaps(playerBox(position), block)) {
      position.z = velocity.z > 0 ? block.min.z - half : block.max.z + half;
      velocity.z = 0;
    }
  }

  // Keep the player on the map.
  const limit = level.halfExtent - half;
  if (Math.abs(position.x) > limit) {
    position.x = clamp(position.x, -limit, limit);
    velocity.x = 0;
  }
  if (Math.abs(position.z) > limit) {
    position.z = clamp(position.z, -limit, limit);
    velocity.z = 0;
  }

  // y
  let grounded = false;
  position.y += velocity.y * dt;
  for (const block of level.blocks) {
    if (overlaps(playerBox(position), block)) {
      if (velocity.y <= 0) {
        position.y = block.max.y;
        grounded = true;
      } else {
        // Bumped a ceiling.
        position.y = block.min.y - PLAYER_SIZE.height;
      }
      velocity.y = 0;
    }
  }

  if (position.y <= 0) {
    position.y = 0;
    velocity.y = 0;
    grounded = true;
  }

  return {
    position,
    velocity,
    grounded,
    facing,
    jumpBuffer,
    airTime: grounded ? 0 : airTime + dt,
  };
}

/**
 * Whether the step from `before` to `after` is the one a jump began on. Nothing else ever sends
 * the player upward, so it is the step their vertical velocity turns positive.
 */
export function jumped(before: PlayerState, after: PlayerState): boolean {
  return before.velocity.y <= 0 && after.velocity.y > 0;
}
