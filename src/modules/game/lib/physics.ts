import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';

/**
 * Player movement as a pure function of (state, input, level, dt). No three.js, no DOM: the engine
 * calls it at a fixed timestep and only *draws* the result, so every rule here is unit-testable.
 */

/** The player's collider. `position` is the center of its feet, so `y` is the height it stands at. */
export const PLAYER_SIZE = { width: 0.8, height: 1.8 } as const;

/** How high above her feet her eyes are, in metres. */
export const EYES = PLAYER_SIZE.height * 0.9;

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
  /** How many more jumps she can make in the air before she stands again: the double jump. */
  airJumps: 1,
  /**
   * Upward velocity of a jump made in the air. Less than the first one's on purpose: from the top
   * of a jump off the floor it adds airJumpSpeed² / (2 · gravity) ≈ 0.98 units, 2.43 in all, so the
   * top of a wall (`COVER.wall.height`, 2.6) stays out of reach from the floor and walls stay
   * cover. A test holds the two numbers to each other.
   */
  airJumpSpeed: 7,
  /**
   * The most a blast lifts her, units/s upward (`knock`): enough to take her off the floor, so its
   * throw is not braked by her feet at once, and no more. At the top of both jumps it adds
   * knockLift² / (2 · gravity) ≈ 0.08 units, so a blast never puts her on a wall either. A test
   * holds it to them.
   */
  knockLift: 2,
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
  /** Jumps made in the air since the player last stood on something (`MOVEMENT.airJumps` at most). */
  airJumps: number;
}

export function createPlayerState(spawn: Vec3): PlayerState {
  return {
    position: { ...spawn },
    velocity: { x: 0, y: 0, z: 0 },
    grounded: true,
    facing: Math.PI,
    jumpBuffer: 0,
    airTime: 0,
    airJumps: 0,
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

/**
 * How far two boxes may run into each other, in metres, and not overlap: a nanometre. Pushed out
 * of a face, she is put at `face ± half`, and her box's side at that `± half` again, which can
 * round a hair inside the block (`16 + 0.4 − 0.4` is `15.999999999999998`). Counted as inside, the
 * next pass would push her out of another face, or up onto the block's top.
 */
export const OVERLAP_TOLERANCE = 1e-9;

/**
 * Strict on purpose: touching faces don't overlap, so standing *on* a block isn't inside it; nor
 * does running in by less than `OVERLAP_TOLERANCE`.
 */
export function overlaps(a: Box, b: Box): boolean {
  const e = OVERLAP_TOLERANCE;

  return (
    a.min.x < b.max.x - e &&
    a.max.x > b.min.x + e &&
    a.min.y < b.max.y - e &&
    a.max.y > b.min.y + e &&
    a.min.z < b.max.z - e &&
    a.max.z > b.min.z + e
  );
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export interface StepPlayerParams {
  input: MoveInput;
  level: Colliders;
  dt: number;
  speed: number;
}

/**
 * Advance the player by `dt` seconds. Movement is resolved one axis at a time (x, then z, then y)
 * so that sliding along a wall and landing on a block each fall out of a single rule: undo the
 * part of the move that went inside something.
 */
export function stepPlayer(
  state: PlayerState,
  { input, level, dt, speed }: StepPlayerParams,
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
  let airJumps = state.airJumps;

  const canJump = state.grounded || airTime <= MOVEMENT.coyoteTime;

  if (jumpBuffer > 0 && canJump && velocity.y <= 0) {
    velocity.y = MOVEMENT.jumpSpeed;
    jumpBuffer = 0;
    // Spend the coyote window, so one press can't jump twice.
    airTime = MOVEMENT.coyoteTime + dt;
  } else if (input.jump && !canJump && airJumps < MOVEMENT.airJumps) {
    // A press in the air: the second jump, on this step, rising or falling. With none left the
    // press stays buffered, for the landing.
    velocity.y = MOVEMENT.airJumpSpeed;
    jumpBuffer = 0;
    airJumps += 1;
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
    airJumps: grounded ? 0 : airJumps,
  };
}

/**
 * `state` thrown by a blast: `push` added to her velocity over the floor, and lifted off it to at
 * least its upward part, which is never more than `MOVEMENT.knockLift` and never added to a jump
 * (a blast only lifts her as far as it would from standing).
 */
export function knock(state: PlayerState, push: Vec3): PlayerState {
  const lift = Math.min(Math.max(push.y, 0), MOVEMENT.knockLift);
  const lifted = lift > 0 && lift > state.velocity.y;

  return {
    ...state,
    velocity: {
      x: state.velocity.x + push.x,
      y: lifted ? lift : state.velocity.y,
      z: state.velocity.z + push.z,
    },
    grounded: state.grounded && !lifted,
  };
}

/**
 * Whether the step from `before` to `after` is the one a jump began on, from the ground or in
 * the air. Nothing else sends the player upward within a step (a blast's `knock` comes between
 * steps, and the next begins with her rising already), so a jump from the ground is the step
 * their vertical velocity turns positive; one made in the air may find them rising already.
 */
export function jumped(before: PlayerState, after: PlayerState): boolean {
  return (before.velocity.y <= 0 && after.velocity.y > 0) || after.airJumps > before.airJumps;
}

/**
 * Whether the player is rising on a jump made in the air: all the while their drones, if they
 * have any, are under their feet (`DroneOwner.lifted`).
 */
export function risingOnAirJump(player: PlayerState): boolean {
  return !player.grounded && player.airJumps > 0 && player.velocity.y > 0;
}
