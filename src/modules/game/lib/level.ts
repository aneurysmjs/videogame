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

export interface Level {
  /** The walkable floor is a square from -halfExtent to +halfExtent on x and z, at y = 0. */
  halfExtent: number;
  spawn: Vec3;
  blocks: Block[];
}

/** A block standing on the floor, from its footprint center, size and height. */
function block(
  x: number,
  z: number,
  width: number,
  depth: number,
  height: number,
  color: string,
  baseY = 0,
): Block {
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
    block(-6, -4, 3, 3, 0.6, '#e8a33d'),
    block(-9, -6, 3, 3, 1.2, '#e07a3d'),
    block(-12, -8, 3, 3, 1.8, '#d9553d'),
    block(-15, -11, 4, 4, 2.4, '#c43d52'),

    // A wide platform and a pillar to walk around.
    block(8, -6, 6, 4, 1, '#4f9fd6'),
    block(14, 2, 2, 2, 4, '#3d6fd9'),

    // Low crates scattered around the spawn.
    block(3, 2, 1.5, 1.5, 0.75, '#7bbf5a'),
    block(-3, 5, 1.5, 1.5, 0.75, '#7bbf5a'),
    block(5, 9, 2, 1, 1.1, '#5aa46e'),

    // A floating ledge, reachable from the wide platform.
    block(8, -12, 4, 3, 0.5, '#9a6fd9', 1.6),
  ],
};
