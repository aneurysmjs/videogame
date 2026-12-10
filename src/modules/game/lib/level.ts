/**
 * The level is data, shared by two consumers that must agree: the physics (which collides against
 * these boxes) and the renderer (which draws them). Neither owns a private copy.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** An axis-aligned box: the only collider shape the physics knows. */
export interface Box {
  min: Vec3;
  max: Vec3;
}

export interface Block extends Box {
  color: string;
}

/** Where an enemy appears and the loop it walks: from the first point, round and back again. */
export interface EnemySpawn {
  patrol: readonly Vec3[];
}

/** What things collide against: solid boxes and the edge of the map. */
export interface Colliders {
  /** The walkable floor is a square from -halfExtent to +halfExtent on x and z, at y = 0. */
  halfExtent: number;
  blocks: readonly Box[];
}

export interface Level extends Colliders {
  spawn: Vec3;
  blocks: Block[];
  enemies: EnemySpawn[];
}

function at(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

/** A block standing on the floor, from its footprint center, size and height. */
function block({
  x,
  z,
  width,
  depth,
  height,
  color,
  baseY = 0,
}: {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  color: string;
  baseY?: number;
}): Block {
  return {
    min: { x: x - width / 2, y: baseY, z: z - depth / 2 },
    max: { x: x + width / 2, y: baseY + height, z: z + depth / 2 },
    color,
  };
}

export const level: Level = {
  halfExtent: 30,
  spawn: { x: 0, y: 0, z: 6 },
  blocks: [
    // A staircase: each step is one comfortable jump above the last.
    block({ x: -6, z: -4, width: 3, depth: 3, height: 0.6, color: '#e8a33d' }),
    block({ x: -9, z: -6, width: 3, depth: 3, height: 1.2, color: '#e07a3d' }),
    block({ x: -12, z: -8, width: 3, depth: 3, height: 1.8, color: '#d9553d' }),
    block({ x: -15, z: -11, width: 4, depth: 4, height: 2.4, color: '#c43d52' }),

    // A wide platform and a pillar to walk around.
    block({ x: 8, z: -6, width: 6, depth: 4, height: 1, color: '#4f9fd6' }),
    block({ x: 14, z: 2, width: 2, depth: 2, height: 4, color: '#3d6fd9' }),

    // Low crates scattered around the spawn.
    block({ x: 3, z: 2, width: 1.5, depth: 1.5, height: 0.75, color: '#7bbf5a' }),
    block({ x: -3, z: 5, width: 1.5, depth: 1.5, height: 0.75, color: '#7bbf5a' }),
    block({ x: 5, z: 9, width: 2, depth: 1, height: 1.1, color: '#5aa46e' }),

    // A floating ledge, reachable from the wide platform.
    block({ x: 8, z: -12, width: 4, depth: 3, height: 0.5, color: '#9a6fd9', baseY: 1.6 }),
  ],
  // Patrols run over open floor: a test checks that no route crosses a block.
  enemies: [
    // In view from the start: pacing in front of the wide platform.
    { patrol: [at(-2, -7), at(3, -7)] },
    // Circling the pillar.
    { patrol: [at(11, -1), at(17, -1), at(17, 5), at(11, 5)] },
    // Off to the left, past the staircase: side-on to the spawn, so it doesn't see you arrive.
    { patrol: [at(-12, 0), at(-12, 12)] },
    // Far back, behind the staircase.
    { patrol: [at(2, -17), at(-9, -18), at(-4, -22)] },
    // Behind the spawn, past the long crate.
    { patrol: [at(12, 13), at(3, 15)] },
  ],
};
