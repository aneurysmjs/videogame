/**
 * A level is data, shared by everything that must agree on it: the physics (which collides
 * against these boxes), the enemies' grid and tactics, the camera and the renderer (which draws
 * them). Levels are content (`content/levels/<id>.json`, `LevelDefinition`); this is their shape
 * as the rules take it, and the helpers that build blocks by kind (tests build their levels with
 * them, and the workbench's level editor adds blocks with `COVER`'s sizes).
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

/**
 * What a block is, for the eye and for the checks (`validateLevel`): a **wall** hides whoever is
 * behind it and has two ends to come round, a **pillar** hides one, a **barricade** is shot over,
 * and a plain **block** is anything else (a step, a platform, a crate). The rules collide with
 * every kind alike.
 */
export type BlockKind = 'wall' | 'pillar' | 'barricade' | 'block';

export const BLOCK_KINDS: readonly BlockKind[] = ['wall', 'pillar', 'barricade', 'block'];

export interface Block extends Box {
  kind: BlockKind;
  color: string;
  /**
   * The prop drawn in its place (`content/props/<id>.json`), fitted to its box. Only the look:
   * the box is what collides, hides and is walked round, with or without one.
   */
  prop?: string;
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
  kind?: BlockKind;
}

/** A block standing on the floor, from its footprint center, size and height. */
export function block({
  x,
  z,
  width,
  depth,
  height,
  color,
  baseY = 0,
  kind = 'block',
}: BlockParams): Block {
  return {
    min: { x: x - width / 2, y: baseY, z: z - depth / 2 },
    max: { x: x + width / 2, y: baseY + height, z: z + depth / 2 },
    kind,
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
    kind,
  });
}

/** A pillar standing at `x`, `z`. */
export function pillar(x: number, z: number): Block {
  const { height, thickness, color } = COVER.pillar;

  return block({ x, z, width: thickness, depth: thickness, height, color, kind: 'pillar' });
}
