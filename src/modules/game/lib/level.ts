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

/** A point on the floor. */
export function at(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

export interface BlockParams {
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  color: string;
  baseY?: number;
}

/** A block standing on the floor, from its footprint center, size and height. */
export function block({ x, z, width, depth, height, color, baseY = 0 }: BlockParams): Block {
  return {
    min: { x: x - width / 2, y: baseY, z: z - depth / 2 },
    max: { x: x + width / 2, y: baseY + height, z: z + depth / 2 },
    color,
  };
}

/**
 * Cover, the three kinds a fight is made of. A **wall** is too tall to see or shoot over:
 * somewhere to get out of sight, with two ends to come round. A **pillar** hides one. A
 * **barricade** is low enough to shoot over (under an enemy's eye and the player's chest) and
 * still stops what is aimed at the legs.
 */
export const COVER = {
  wall: { height: 2.6, thickness: 0.8, color: '#8d939e' },
  pillar: { height: 3, thickness: 2, color: '#7f8794' },
  barricade: { height: 1, thickness: 0.6, color: '#c8b68f' },
} as const;

export interface CoverParams {
  x: number;
  z: number;
  length: number;
  along: 'x' | 'z';
}

/** A wall or a barricade, `length` long, running along x or along z. */
export function cover(kind: 'wall' | 'barricade', { x, z, length, along }: CoverParams): Block {
  const { height, thickness, color } = COVER[kind];

  return block({
    x,
    z,
    width: along === 'x' ? length : thickness,
    depth: along === 'z' ? length : thickness,
    height,
    color,
  });
}

/** A pillar standing at `x`, `z`. */
export function pillar(x: number, z: number): Block {
  const { height, thickness, color } = COVER.pillar;

  return block({ x, z, width: thickness, depth: thickness, height, color });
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

    // Cover, about nine units apart all over the map, so wherever a fight happens there is
    // something to get behind within the distance enemies fight from (`ENEMY.nearRange` to
    // `farRange`). Row by row from the far side (-z); every other row is shifted half a step, so
    // no long straight line of sight runs between them. `level.test.ts` checks that nowhere is
    // far from something to hide behind, and that a walker still gets everywhere.
    cover('wall', { x: -20, z: -23, length: 5, along: 'z' }),
    cover('wall', { x: -10, z: -25, length: 5, along: 'x' }),
    pillar(0, -25),
    cover('wall', { x: 9, z: -23, length: 5, along: 'z' }),
    cover('barricade', { x: 17, z: -24, length: 4, along: 'x' }),
    pillar(25, -22),

    cover('barricade', { x: -22, z: -16, length: 4, along: 'z' }),
    pillar(-9.5, -14),
    cover('wall', { x: -1, z: -12, length: 5, along: 'x' }),
    cover('wall', { x: 17, z: -14, length: 5, along: 'z' }),
    pillar(25, -13),

    cover('wall', { x: -23, z: -5, length: 5, along: 'z' }),
    pillar(-16, -2),
    cover('wall', { x: -1, z: -3.5, length: 3.5, along: 'x' }),
    pillar(15, -7),
    cover('wall', { x: 22, z: -5, length: 5, along: 'x' }),

    pillar(-19, 4),
    cover('wall', { x: -9, z: 5, length: 5, along: 'z' }),
    pillar(8, 3),
    cover('wall', { x: 23, z: 4, length: 5, along: 'z' }),

    cover('wall', { x: -21, z: 12, length: 5, along: 'x' }),
    pillar(-15, 15),
    cover('barricade', { x: -5, z: 12, length: 4, along: 'x' }),
    pillar(2, 12.5),
    cover('barricade', { x: 10, z: 9, length: 4, along: 'z' }),
    cover('wall', { x: 19, z: 11, length: 5, along: 'z' }),

    pillar(-25, 25),
    cover('barricade', { x: -19, z: 21, length: 4, along: 'x' }),
    cover('wall', { x: -10, z: 20, length: 5, along: 'z' }),
    cover('wall', { x: -1, z: 20, length: 5, along: 'x' }),
    cover('barricade', { x: 8, z: 19, length: 4, along: 'x' }),
    pillar(15, 20),
    cover('wall', { x: 24, z: 20, length: 5, along: 'x' }),
  ],
  // Patrols run over open floor: a test checks that no route crosses a block.
  enemies: [
    // Straight ahead of the spawn, pacing in front of the wide platform: it walks out from
    // behind a wall, into view, in the first seconds.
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
