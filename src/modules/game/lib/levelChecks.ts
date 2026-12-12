import { ENEMY } from '@/modules/game/lib/enemies';
import type { Block, Box, Level, Vec3 } from '@/modules/game/lib/level';
import { createNavGrid, type NavGrid } from '@/modules/game/lib/navigation';
import { PLAYER_SIZE } from '@/modules/game/lib/physics';
import { rayEntersBox } from '@/modules/game/lib/ray';

/**
 * What makes a level one the game can be played on, as a list of problems: the six rules the
 * yard was laid out by (they were `level.test.ts`'s), for any level. The content test runs it
 * over every level file, and the workbench's level editor shows the same list as a level is
 * drawn, each problem marked where it is.
 *
 * Its reports are English and not translated, like the content's other checks
 * (`contentProblems`, `checkModel`): the tests read them.
 */

/** Which rule a problem breaks. */
export type LevelCheck =
  /** Every patrol can be walked: no leg runs into a block, no point is off the floor. */
  | 'patrol'
  /** Enemies start clear of the player. */
  | 'start'
  /** Walls and pillars hide whoever is behind them; barricades are shot over. */
  | 'cover'
  /** There is something to hide behind near every place on the floor. */
  | 'hiding'
  /** The whole floor can be reached from the spawn. */
  | 'reach'
  /** There is room to walk round every block: between two of them, and along the edge. */
  | 'room';

export const LEVEL_CHECKS: readonly LevelCheck[] = [
  'patrol',
  'start',
  'cover',
  'hiding',
  'reach',
  'room',
];

/** A rule a level breaks, and where: what an editor marks. */
export interface LevelProblem {
  check: LevelCheck;
  message: string;
  /** The blocks it is about, by their place in `level.blocks`. */
  blocks: number[];
  /** The patrols it is about, by their place in `level.enemies`. */
  patrols: number[];
  /** Places on the floor it is about (where a patrol meets a block, places too far from cover). */
  points: Vec3[];
}

/** How far a place may be from something to hide behind: at most, for half, and for nine in ten. */
export const HIDING = {
  /** Nowhere, not even in a corner, further than enemies fight from. */
  farthest: ENEMY.farRange,
  /** Most places a short dash from it. */
  median: 4,
  /** Nearly everywhere within what an enemy closes to, and a step. */
  ninetieth: ENEMY.nearRange + 1,
} as const;

/** Room an enemy's grid needs to have a cell between two blocks: a gap narrower is a trap. */
const ROOM = ENEMY.width + 0.2;

/** How far an enemy's first place must be from the player's spawn, on top of their two widths. */
const START_CLEARANCE = 4;

/** A block grown by `margin` on x and z, so a thin ray stands in for a body that wide. */
function grow(box: Box, margin: number): Box {
  return {
    min: { x: box.min.x - margin, y: box.min.y, z: box.min.z - margin },
    max: { x: box.max.x + margin, y: box.max.y, z: box.max.z + margin },
  };
}

/** How far `point` is from a block's footprint on the floor. */
function distanceTo(point: Vec3, box: Box): number {
  return Math.hypot(
    Math.max(box.min.x - point.x, 0, point.x - box.max.x),
    Math.max(box.min.z - point.z, 0, point.z - box.max.z),
  );
}

/** A number as a message shows it: one decimal at most. */
function show(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** A block as a message names it: its kind, its place in the list and where its middle is. */
function nameOf(block: Block, index: number): string {
  const x = (block.min.x + block.max.x) / 2;
  const z = (block.min.z + block.max.z) / 2;

  return `${block.kind} ${index} (at ${show(x)}, ${show(z)})`;
}

function problem(check: LevelCheck, message: string, where: Partial<LevelProblem>): LevelProblem {
  return { check, message, blocks: [], patrols: [], points: [], ...where };
}

/** The floor as the enemies walk it (`createEnemyWorld` builds the same). */
function walkersGrid(level: Level): NavGrid {
  return createNavGrid(level, { radius: ENEMY.width / 2 + 0.1, height: ENEMY.height });
}

/** Every place on the floor a unit apart where an enemy can stand. */
function floorOf(level: Level, grid: NavGrid): Vec3[] {
  const places: Vec3[] = [];
  const { size, origin, cellSize, walkable } = grid;
  const cellOf = (value: number) => Math.floor((value - origin) / cellSize);

  for (let x = -level.halfExtent + 1; x < level.halfExtent; x++) {
    for (let z = -level.halfExtent + 1; z < level.halfExtent; z++) {
      const cell = cellOf(z) * size + cellOf(x);
      if (walkable[cell] === 1) {
        places.push({ x, y: 0, z });
      }
    }
  }

  return places;
}

/** Every patrol stays on the floor, and no leg of it runs into a block. */
function patrolProblems(level: Level): LevelProblem[] {
  const problems: LevelProblem[] = [];
  const edge = level.halfExtent - ENEMY.width;

  for (const [index, { patrol }] of level.enemies.entries()) {
    for (const [i, from] of patrol.entries()) {
      if (Math.abs(from.x) >= edge || Math.abs(from.z) >= edge) {
        problems.push(
          problem(
            'patrol',
            `Patrol ${index}: its point ${i} (${show(from.x)}, ${show(from.z)}) is off the floor, or too near its edge.`,
            { patrols: [index], points: [from] },
          ),
        );
      }

      const to = patrol[(i + 1) % patrol.length];
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      if (length === 0) {
        continue;
      }

      // Half a body's width either side, plus a little room.
      const direction = { x: (to.x - from.x) / length, y: 0, z: (to.z - from.z) / length };
      const feet = { ...from, y: 0.1 };

      for (const [j, block] of level.blocks.entries()) {
        const hit = rayEntersBox(feet, direction, grow(block, ENEMY.width / 2 + 0.1));

        if (hit !== null && hit <= length) {
          problems.push(
            problem(
              'patrol',
              `Patrol ${index}: its way from point ${i} runs into ${nameOf(block, j)}.`,
              {
                patrols: [index],
                blocks: [j],
                points: [{ x: from.x + direction.x * hit, y: 0, z: from.z + direction.z * hit }],
              },
            ),
          );
        }
      }
    }
  }

  return problems;
}

/** Every enemy starts clear of the player: not on top of them as the game begins. */
function startProblems(level: Level): LevelProblem[] {
  const least = PLAYER_SIZE.width + ENEMY.width + START_CLEARANCE;

  return level.enemies.flatMap(({ patrol }, index) => {
    const [first] = patrol;
    const distance = Math.hypot(first.x - level.spawn.x, first.z - level.spawn.z);

    return distance > least
      ? []
      : [
          problem(
            'start',
            `Patrol ${index} starts ${show(distance)} from the player's spawn: it must be over ${show(least)} away.`,
            { patrols: [index], points: [first] },
          ),
        ];
  });
}

/**
 * Walls and pillars stand on the floor and are taller than the player and an enemy, so they
 * hide them; barricades stand on the floor under an enemy's eye, with room for a shot to pass
 * over. That every weapon is held over a barricade is the content's to keep (`contentProblems`).
 */
function coverProblems(level: Level): LevelProblem[] {
  const tallest = Math.max(PLAYER_SIZE.height, ENEMY.height);
  const lowest = ENEMY.eyeHeight - 0.1;

  return level.blocks.flatMap((block, index): LevelProblem[] => {
    const grounded = block.min.y <= 0;
    const name = nameOf(block, index);

    if (
      (block.kind === 'wall' || block.kind === 'pillar') &&
      !(grounded && block.max.y > tallest)
    ) {
      return [
        problem(
          'cover',
          `${name} hides nobody: it must stand on the floor and be over ${show(tallest)} high, and is ${show(block.min.y)} to ${show(block.max.y)}.`,
          { blocks: [index] },
        ),
      ];
    }
    if (block.kind === 'barricade' && !(grounded && block.max.y < lowest)) {
      return [
        problem(
          'cover',
          `${name} is not shot over: it must stand on the floor and be under ${show(lowest)} high, and is ${show(block.min.y)} to ${show(block.max.y)}.`,
          { blocks: [index] },
        ),
      ];
    }

    return [];
  });
}

/** The value `share` of the way up `sorted` (0.5: the median). */
function quantile(sorted: readonly number[], share: number): number {
  return sorted[Math.floor(sorted.length * share)] ?? 0;
}

/**
 * Something to hide behind near every place: nowhere further from it than enemies fight from,
 * and most places a short dash away. What hides is what stands on the floor taller than an
 * enemy, whatever its kind: nothing of them shows over the top.
 */
function hidingProblems(level: Level, floor: readonly Vec3[]): LevelProblem[] {
  if (floor.length === 0) {
    return [];
  }

  const hides = level.blocks.filter((block) => block.min.y <= 0 && block.max.y > ENEMY.height);
  const nearest = floor.map((place) => Math.min(...hides.map((block) => distanceTo(place, block))));
  const sorted = [...nearest].sort((a, b) => a - b);
  const beyond = (limit: number) => floor.filter((_, at) => nearest[at] >= limit);
  const problems: LevelProblem[] = [];

  const farthest = sorted[sorted.length - 1];
  if (farthest >= HIDING.farthest) {
    const far = beyond(HIDING.farthest);
    problems.push(
      problem(
        'hiding',
        hides.length === 0
          ? 'Nothing stands on the floor taller than an enemy: there is nowhere to hide.'
          : `${far.length} places are ${show(HIDING.farthest)} or more from anything to hide behind (the farthest ${show(farthest)}).`,
        { points: far },
      ),
    );
  }
  const median = quantile(sorted, 0.5);
  if (median >= HIDING.median) {
    problems.push(
      problem(
        'hiding',
        `Half the floor is ${show(median)} or more from anything to hide behind: most places should be under ${show(HIDING.median)}.`,
        { points: beyond(HIDING.median) },
      ),
    );
  }
  const ninetieth = quantile(sorted, 0.9);
  if (ninetieth >= HIDING.ninetieth) {
    problems.push(
      problem(
        'hiding',
        `A tenth of the floor is ${show(ninetieth)} or more from anything to hide behind: nine places in ten should be under ${show(HIDING.ninetieth)}.`,
        { points: beyond(HIDING.ninetieth) },
      ),
    );
  }

  return problems;
}

/** No part of the floor is closed off: a walker gets everywhere from the spawn. */
function reachProblems(level: Level, grid: NavGrid): LevelProblem[] {
  const { size, origin, cellSize, walkable } = grid;
  const cellOf = (value: number) =>
    Math.min(size - 1, Math.max(0, Math.floor((value - origin) / cellSize)));
  const start = cellOf(level.spawn.z) * size + cellOf(level.spawn.x);

  if (walkable[start] !== 1) {
    return [
      problem(
        'reach',
        `The player's spawn (${show(level.spawn.x)}, ${show(level.spawn.z)}) is in a block, or too near one or the edge, for anyone to walk from.`,
        { points: [level.spawn] },
      ),
    ];
  }

  const reached = new Uint8Array(walkable.length);
  reached[start] = 1;
  const queue = [start];

  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    const x = next % size;
    const z = Math.floor(next / size);
    const around = [
      x > 0 ? next - 1 : -1,
      x < size - 1 ? next + 1 : -1,
      z > 0 ? next - size : -1,
      z < size - 1 ? next + size : -1,
    ];

    for (const cell of around) {
      if (cell >= 0 && walkable[cell] === 1 && reached[cell] === 0) {
        reached[cell] = 1;
        queue.push(cell);
      }
    }
  }

  const closedOff: Vec3[] = [];
  for (let cell = 0; cell < walkable.length; cell++) {
    if (walkable[cell] === 1 && reached[cell] === 0) {
      closedOff.push({
        x: origin + ((cell % size) + 0.5) * cellSize,
        y: 0,
        z: origin + (Math.floor(cell / size) + 0.5) * cellSize,
      });
    }
  }

  return closedOff.length === 0
    ? []
    : [
        problem(
          'reach',
          `${show(closedOff.length * cellSize * cellSize)} m² of floor cannot be reached from the player's spawn.`,
          { points: closedOff },
        ),
      ];
}

/**
 * Room to walk round every block. Blocks that touch (a staircase) are one obstacle; any other two
 * are far enough apart that the enemies' grid has a cell between them, and so is every block and
 * the edge of the map: a gap the player squeezes through and they cannot is a way out of every
 * fight.
 */
function roomProblems(level: Level, grid: NavGrid): LevelProblem[] {
  const room = ROOM + grid.cellSize;
  const problems: LevelProblem[] = [];
  const standing = [...level.blocks.entries()].filter(([, block]) => block.min.y < ENEMY.height);

  for (const [at, [i, one]] of standing.entries()) {
    const edge = Math.min(
      level.halfExtent - one.max.x,
      level.halfExtent - one.max.z,
      one.min.x + level.halfExtent,
      one.min.z + level.halfExtent,
    );
    // A block right against the edge (or past it) closes nothing off: only a narrow gap does.
    if (edge > 0 && edge <= room) {
      problems.push(
        problem(
          'room',
          `${nameOf(one, i)} leaves ${show(edge)} to the edge of the map: walk round it needs over ${show(room)}, or none at all.`,
          { blocks: [i] },
        ),
      );
    }

    for (const [j, other] of standing.slice(at + 1)) {
      const gapX = Math.max(one.min.x - other.max.x, other.min.x - one.max.x, 0);
      const gapZ = Math.max(one.min.z - other.max.z, other.min.z - one.max.z, 0);
      const gap = Math.hypot(gapX, gapZ);

      if (gap > 0 && gap <= room) {
        problems.push(
          problem(
            'room',
            `${nameOf(one, i)} and ${nameOf(other, j)} are ${show(gap)} apart: enemies need over ${show(room)} to pass between them, or none at all.`,
            { blocks: [i, j] },
          ),
        );
      }
    }
  }

  return problems;
}

/**
 * Everything that keeps `level` from being played as the game's rules expect, in the order of
 * `LEVEL_CHECKS`: an empty list for a level that keeps them all.
 */
export function validateLevel(level: Level): LevelProblem[] {
  const grid = walkersGrid(level);

  return [
    ...patrolProblems(level),
    ...startProblems(level),
    ...coverProblems(level),
    ...hidingProblems(level, floorOf(level, grid)),
    ...reachProblems(level, grid),
    ...roomProblems(level, grid),
  ];
}
