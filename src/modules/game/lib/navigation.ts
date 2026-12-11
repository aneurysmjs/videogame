import type { Colliders, Vec3 } from '@/modules/game/lib/level';

/**
 * Finding a way around blocks, for things that walk on the floor (enemies). The floor is cut into
 * a grid of small square cells, each walkable or not for a body of a given radius and height; a
 * route is an A* search over that grid, then pulled straight wherever a straight line is clear, so
 * walkers cut across open floor instead of zig-zagging from cell to cell.
 */

export interface NavGrid {
  cellSize: number;
  /** Cells along each side. */
  size: number;
  /** World x and z of the grid's corner (the map's -halfExtent). */
  origin: number;
  /** 1 where a walker's center can stand, row by row: index `z * size + x`. */
  walkable: Uint8Array;
}

interface Cell {
  x: number;
  z: number;
}

export interface CreateNavGridParams {
  radius: number;
  height: number;
  cellSize?: number;
}

/**
 * The grid for walkers `radius` wide (from center to side) and `height` tall. A cell is walkable
 * when a walker centered on it stays clear of every block it could bump (blocks starting above
 * its head, like a floating ledge, are walked under) and inside the map.
 */
export function createNavGrid(
  colliders: Colliders,
  { radius, height, cellSize = 0.5 }: CreateNavGridParams,
): NavGrid {
  const size = Math.ceil((colliders.halfExtent * 2) / cellSize);
  const origin = -colliders.halfExtent;
  const walkable = new Uint8Array(size * size);
  const limit = colliders.halfExtent - radius;
  const obstacles = colliders.blocks.filter((block) => block.min.y < height && block.max.y > 0);

  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const cx = origin + (x + 0.5) * cellSize;
      const cz = origin + (z + 0.5) * cellSize;
      const inside = Math.abs(cx) <= limit && Math.abs(cz) <= limit;
      const blocked = obstacles.some(
        (block) =>
          cx > block.min.x - radius &&
          cx < block.max.x + radius &&
          cz > block.min.z - radius &&
          cz < block.max.z + radius,
      );

      walkable[z * size + x] = inside && !blocked ? 1 : 0;
    }
  }

  return { cellSize, size, origin, walkable };
}

function cellOf(grid: NavGrid, point: Vec3): Cell {
  const clampCell = (value: number) =>
    Math.min(grid.size - 1, Math.max(0, Math.floor((value - grid.origin) / grid.cellSize)));

  return { x: clampCell(point.x), z: clampCell(point.z) };
}

function centerOf(grid: NavGrid, cell: Cell): Vec3 {
  return {
    x: grid.origin + (cell.x + 0.5) * grid.cellSize,
    y: 0,
    z: grid.origin + (cell.z + 0.5) * grid.cellSize,
  };
}

function isOpen(grid: NavGrid, x: number, z: number): boolean {
  return (
    x >= 0 && z >= 0 && x < grid.size && z < grid.size && grid.walkable[z * grid.size + x] === 1
  );
}

export function isWalkable(grid: NavGrid, point: Vec3): boolean {
  const cell = cellOf(grid, point);

  return isOpen(grid, cell.x, cell.z);
}

/** Whether a walker can go straight from `from` to `to`: every cell along the line is walkable. */
export function lineWalkable(grid: NavGrid, from: Vec3, to: Vec3): boolean {
  const length = Math.hypot(to.x - from.x, to.z - from.z);
  const samples = Math.max(1, Math.ceil(length / (grid.cellSize * 0.25)));

  for (let i = 0; i <= samples; i++) {
    const t = i / samples;

    if (
      !isWalkable(grid, { x: from.x + (to.x - from.x) * t, y: 0, z: from.z + (to.z - from.z) * t })
    ) {
      return false;
    }
  }

  return true;
}

/** The walkable cell nearest to `cell`, searching outward ring by ring, or null if none is close. */
function nearestOpen(grid: NavGrid, cell: Cell, maxRadius: number): Cell | null {
  if (isOpen(grid, cell.x, cell.z)) {
    return cell;
  }

  for (let radius = 1; radius <= maxRadius; radius++) {
    let best: Cell | null = null;
    let bestDistance = Infinity;

    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) {
          continue;
        }

        const distance = dx * dx + dz * dz;

        if (distance < bestDistance && isOpen(grid, cell.x + dx, cell.z + dz)) {
          best = { x: cell.x + dx, z: cell.z + dz };
          bestDistance = distance;
        }
      }
    }

    if (best) {
      return best;
    }
  }

  return null;
}

const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/** A* over the grid's cells, 8 ways round, never cutting a blocked corner. Cell indices, start first. */
function search(grid: NavGrid, start: number, goal: number): number[] | null {
  const { size } = grid;
  const count = size * size;
  const cost = new Float64Array(count).fill(Infinity);
  const cameFrom = new Int32Array(count).fill(-1);
  const closed = new Uint8Array(count);
  const goalX = goal % size;
  const goalZ = Math.floor(goal / size);

  // Octile distance: the exact cost on an empty 8-way grid, so the search stays optimal.
  const estimate = (index: number) => {
    const dx = Math.abs((index % size) - goalX);
    const dz = Math.abs(Math.floor(index / size) - goalZ);
    return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
  };

  // A binary min-heap of [priority, index] pairs, kept in two parallel arrays.
  const heapIndex: number[] = [];
  const heapPriority: number[] = [];
  const swap = (a: number, b: number) => {
    [heapIndex[a], heapIndex[b]] = [heapIndex[b], heapIndex[a]];
    [heapPriority[a], heapPriority[b]] = [heapPriority[b], heapPriority[a]];
  };
  const push = (index: number, priority: number) => {
    heapIndex.push(index);
    heapPriority.push(priority);
    let i = heapIndex.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heapPriority[parent] <= heapPriority[i]) break;
      swap(i, parent);
      i = parent;
    }
  };
  const pop = (): number => {
    const top = heapIndex[0];
    const lastIndex = heapIndex.pop() as number;
    const lastPriority = heapPriority.pop() as number;
    if (heapIndex.length > 0) {
      heapIndex[0] = lastIndex;
      heapPriority[0] = lastPriority;
      let i = 0;
      for (;;) {
        const left = i * 2 + 1;
        const right = left + 1;
        let smallest = i;
        if (left < heapIndex.length && heapPriority[left] < heapPriority[smallest]) smallest = left;
        if (right < heapIndex.length && heapPriority[right] < heapPriority[smallest])
          smallest = right;
        if (smallest === i) break;
        swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  };

  cost[start] = 0;
  push(start, estimate(start));

  while (heapIndex.length > 0) {
    const current = pop();

    if (current === goal) {
      const route = [current];
      let step = current;
      while (cameFrom[step] !== -1) {
        step = cameFrom[step];
        route.push(step);
      }
      return route.reverse();
    }

    if (closed[current]) {
      continue;
    }
    closed[current] = 1;

    const x = current % size;
    const z = Math.floor(current / size);

    for (const [dx, dz] of NEIGHBOURS) {
      const nx = x + dx;
      const nz = z + dz;

      if (!isOpen(grid, nx, nz)) {
        continue;
      }
      // Diagonals only where both sides are open, or a walker would clip the corner of a block.
      if (dx !== 0 && dz !== 0 && (!isOpen(grid, x + dx, z) || !isOpen(grid, x, z + dz))) {
        continue;
      }

      const next = nz * size + nx;
      const nextCost = cost[current] + (dx !== 0 && dz !== 0 ? Math.SQRT2 : 1);

      if (nextCost < cost[next]) {
        cost[next] = nextCost;
        cameFrom[next] = current;
        push(next, nextCost + estimate(next));
      }
    }
  }

  return null;
}

/**
 * A route from `from` toward `to`: the points to walk to in turn, ending at `to` (or, when `to`
 * can't be stood on, at the nearest place that can). `null` when there is no way there.
 * A straight line is used whenever it is clear, and corners are cut wherever a straight line
 * allows, so a route has only the turns it needs.
 */
export function findPath(grid: NavGrid, from: Vec3, to: Vec3): Vec3[] | null {
  const start = nearestOpen(grid, cellOf(grid, from), 4);
  const goal = nearestOpen(grid, cellOf(grid, to), 12);

  if (!start || !goal) {
    return null;
  }

  const end = isWalkable(grid, to) ? { x: to.x, y: 0, z: to.z } : centerOf(grid, goal);

  if (lineWalkable(grid, from, end)) {
    return [end];
  }

  const cells = search(grid, start.z * grid.size + start.x, goal.z * grid.size + goal.x);

  if (!cells) {
    return null;
  }

  const points = cells
    .slice(1)
    .map((index) => centerOf(grid, { x: index % grid.size, z: Math.floor(index / grid.size) }));
  points.push(end);

  // Pull the route straight: from each point, go directly to the furthest one in clear view.
  const route: Vec3[] = [];
  let anchor = isWalkable(grid, from) ? from : centerOf(grid, start);
  let i = 0;

  while (i < points.length) {
    let furthest = i;
    for (let j = points.length - 1; j > i; j--) {
      if (lineWalkable(grid, anchor, points[j])) {
        furthest = j;
        break;
      }
    }
    route.push(points[furthest]);
    anchor = points[furthest];
    i = furthest + 1;
  }

  return route;
}
