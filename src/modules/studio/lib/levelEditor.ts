import type { Content, LevelDefinition } from '@/modules/game/lib/content';
import {
  at,
  type Block,
  type BlockKind,
  block,
  COVER,
  cover,
  pillar,
  type Vec3,
} from '@/modules/game/lib/level';

/**
 * What the Level tab does to a level, as pure functions of the level: each gives a new one and
 * never changes the one it is given. Every place is snapped to `SNAP`, so a level drawn by hand
 * lines up as the code-built ones did, and every block stays on the floor.
 */

/** Places and sizes are on a grid of half a unit. */
export const SNAP = 0.5;

/** A block is never thinner than this on the floor. */
export const MIN_SIDE = 0.5;

/** `value` to the nearest `SNAP`. */
export function snap(value: number): number {
  // `+ 0` turns -0 into 0, so a block moved back to the middle reads as it was.
  return Math.round(value / SNAP) * SNAP + 0;
}

/** A place on the floor, snapped. */
export interface FloorPoint {
  x: number;
  z: number;
}

/** `level` with its block `index` replaced by what `change` makes of it. */
function withBlock(
  level: LevelDefinition,
  index: number,
  change: (block: Block) => Block,
): LevelDefinition {
  return {
    ...level,
    blocks: level.blocks.map((each, at) => (at === index ? change(each) : each)),
  };
}

/** Where a block is along one axis. */
interface Span {
  low: number;
  high: number;
}

/** How far a block on `span` can move `by` and stay on a floor `halfExtent` from the middle. */
function within({ low, high }: Span, halfExtent: number, by: number): number {
  return Math.min(Math.max(by, -halfExtent - low), halfExtent - high);
}

export interface MoveBlockParams {
  index: number;
  /** How far, on the floor: snapped, and cut short at the floor's edge. */
  by: FloorPoint;
}

/** Block `index` moved `by`, kept on the floor. */
export function moveBlock(level: LevelDefinition, { index, by }: MoveBlockParams): LevelDefinition {
  return withBlock(level, index, (each) => {
    const x = within({ low: each.min.x, high: each.max.x }, level.halfExtent, snap(by.x));
    const z = within({ low: each.min.z, high: each.max.z }, level.halfExtent, snap(by.z));
    return {
      ...each,
      min: { ...each.min, x: each.min.x + x, z: each.min.z + z },
      max: { ...each.max, x: each.max.x + x, z: each.max.z + z },
    };
  });
}

/** A side of a block on the floor: where a handle is to resize it. */
export type BlockEdge = 'west' | 'east' | 'north' | 'south';

export const BLOCK_EDGES: readonly BlockEdge[] = ['west', 'east', 'north', 'south'];

export interface ResizeBlockParams {
  index: number;
  edge: BlockEdge;
  /** Where that side goes: snapped, on the floor, and at least `MIN_SIDE` from the other. */
  to: number;
}

/**
 * Block `index` with one side moved to `to` (west is its least x, east its most, north its least
 * z, south its most: north is up on the map).
 */
export function resizeBlock(
  level: LevelDefinition,
  { index, edge, to }: ResizeBlockParams,
): LevelDefinition {
  const place = Math.min(Math.max(snap(to), -level.halfExtent), level.halfExtent);

  return withBlock(level, index, (each) => {
    const { min, max } = each;
    switch (edge) {
      case 'west':
        return { ...each, min: { ...min, x: Math.min(place, max.x - MIN_SIDE) } };
      case 'east':
        return { ...each, max: { ...max, x: Math.max(place, min.x + MIN_SIDE) } };
      case 'north':
        return { ...each, min: { ...min, z: Math.min(place, max.z - MIN_SIDE) } };
      case 'south':
        return { ...each, max: { ...max, z: Math.max(place, min.z + MIN_SIDE) } };
    }
  });
}

/** A plain block's look, until it is given another. */
export const PLAIN_BLOCK = { side: 1, height: 1, color: '#9a8f7a' } as const;

/** How long a new wall or barricade is. */
export const NEW_LENGTH = { wall: 4, barricade: 3 } as const;

/** A new block of `kind` at `at` (its middle, snapped), as the code built them. */
export function newBlock(kind: BlockKind, { x, z }: FloorPoint): Block {
  const middle = { x: snap(x), z: snap(z) };
  switch (kind) {
    case 'wall':
    case 'barricade':
      return cover(kind, { ...middle, length: NEW_LENGTH[kind], along: 'x' });
    case 'pillar':
      return pillar(middle.x, middle.z);
    case 'block':
      return block({
        ...middle,
        width: PLAIN_BLOCK.side,
        depth: PLAIN_BLOCK.side,
        height: PLAIN_BLOCK.height,
        color: PLAIN_BLOCK.color,
      });
  }
}

export interface AddBlockParams {
  kind: BlockKind;
  at: FloorPoint;
}

/** `level` with a new block of `kind` at `at`, last: its index is the old count. */
export function addBlock(
  level: LevelDefinition,
  { kind, at: place }: AddBlockParams,
): LevelDefinition {
  const added = newBlock(kind, place);
  const index = level.blocks.length;

  // Moved by nothing: brought onto the floor if it was put past the edge.
  return moveBlock({ ...level, blocks: [...level.blocks, added] }, { index, by: { x: 0, z: 0 } });
}

/** `level` without block `index`. */
export function removeBlock(level: LevelDefinition, index: number): LevelDefinition {
  return { ...level, blocks: level.blocks.filter((_, at) => at !== index) };
}

/** How a block is, past where it stands: what the Level tab's block form edits. */
export interface BlockLook {
  kind: BlockKind;
  /** A prop's id, or `null` for the box itself. */
  prop: string | null;
  /** From its base to its top. Only a plain block's is free: cover has its kind's. */
  height: number;
}

/** What block `block` is, as its form shows it. */
export function lookOf({ kind, prop, min, max }: Block): BlockLook {
  return { kind, prop: prop ?? null, height: max.y - min.y };
}

export interface RestyleBlockParams {
  index: number;
  look: BlockLook;
}

/**
 * Block `index` as `look` says, standing where it stood: a wall, a pillar or a barricade takes its
 * kind's height and colour (`COVER`), so the checks see cover as cover; a plain block keeps its
 * colour and takes the height asked for.
 */
export function restyleBlock(
  level: LevelDefinition,
  { index, look }: RestyleBlockParams,
): LevelDefinition {
  return withBlock(level, index, (each) => {
    const covering = look.kind === 'block' ? null : COVER[look.kind];
    const height = covering?.height ?? look.height;
    const { prop: _prop, ...rest } = each;
    return {
      ...rest,
      kind: look.kind,
      color: covering?.color ?? (each.kind === 'block' ? each.color : PLAIN_BLOCK.color),
      max: { ...each.max, y: each.min.y + height },
      ...(look.prop === null ? {} : { prop: look.prop }),
    };
  });
}

/** `level` with the player's spawn at `to` (snapped, on the floor). */
export function moveSpawn(level: LevelDefinition, to: FloorPoint): LevelDefinition {
  const inside = (value: number) =>
    Math.min(Math.max(snap(value), -level.halfExtent + SNAP), level.halfExtent - SNAP);

  return { ...level, spawn: at(inside(to.x), inside(to.z)) };
}

/**
 * `level` with its floor `halfExtent` from the middle each way, the spawn brought onto it if the
 * edge passed it. What stands past a smaller floor stays where it is, for the checks to point at.
 */
export function resizeFloor(level: LevelDefinition, halfExtent: number): LevelDefinition {
  const resized = { ...level, halfExtent };

  return moveSpawn(resized, level.spawn);
}

/** `level` with a patrol through `points` (snapped), last. */
export function addPatrol(level: LevelDefinition, points: readonly FloorPoint[]): LevelDefinition {
  const patrol: Vec3[] = points.map(({ x, z }) => at(snap(x), snap(z)));

  return { ...level, enemies: [...level.enemies, { patrol }] };
}

/** `level` without patrol `index`. */
export function removePatrol(level: LevelDefinition, index: number): LevelDefinition {
  return { ...level, enemies: level.enemies.filter((_, at) => at !== index) };
}

/** A new level's floor, until it is made bigger or smaller. */
export const NEW_LEVEL_SIZE = 15;

export interface NewLevelParams {
  id: string;
  name: string;
}

/** An empty level: a floor, the spawn near its south edge, every type of enemy, nothing else. */
export function newLevel({ id, name }: NewLevelParams): LevelDefinition {
  return {
    id,
    name,
    notes: 'Drawn in the workbench: say here what it is for and how it is meant to play.',
    halfExtent: NEW_LEVEL_SIZE,
    spawn: at(0, NEW_LEVEL_SIZE - 3),
    enemyTypes: 'all',
    blocks: [],
    enemies: [],
    decor: [],
  };
}

/** `content` with `level` in it: in place of the level with its id, or added, by id as read. */
export function withLevel(content: Content, level: LevelDefinition): Content {
  const others = content.levels.filter(({ id }) => id !== level.id);

  return {
    ...content,
    levels: [...others, level].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

/** A place on the page, in CSS pixels. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** What the map is drawn in, and where it is on the page, for `floorPointOf`. */
export interface FloorPointParams {
  /** Where the pointer is, on the page. */
  client: ScreenPoint;
  /** The map's box on the page (`getBoundingClientRect`). */
  rect: MapRect;
  /** How far the map shows from the middle, each way: the floor's half plus a margin. */
  reach: number;
}

export interface MapRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where on the floor (x, z) the pointer is, on a map drawn square (`viewBox` from -reach to
 * reach, `xMidYMid meet`) in `rect`: north (least z) at the top. Not snapped.
 */
export function floorPointOf({ client, rect, reach }: FloorPointParams): FloorPoint {
  const side = Math.min(rect.width, rect.height);
  const scale = (2 * reach) / side;
  const left = rect.left + (rect.width - side) / 2;
  const top = rect.top + (rect.height - side) / 2;

  return { x: (client.x - left) * scale - reach, z: (client.y - top) * scale - reach };
}
