/**
 * What the floor and the plain blocks of a level are drawn with: a **surface** is a set of maps
 * that tile (its colour, its bumps, its roughness), repeated every so many metres whatever it
 * covers, and a level's **dress** says which surface its floor and each kind of its blocks
 * wear. Only a look: what collides, hides and is walked round is the level's boxes, dressed or
 * not.
 *
 * Neither is content the rules read, and neither is in `Content`: a surface is
 * `content/surfaces/<id>.json`, a dress `content/dress/<level>.json`, read by
 * `infra/surfaces.ts` and nothing else, as the look of the picture is (`lib/look.ts`). So
 * dressing a level moves no content version, restarts no match and redeploys no game server (its
 * bundle holds every level's file whole, and none of these).
 *
 * Pure: no three.js. `engine/surfaces.ts` draws with it.
 */

import { BLOCK_KINDS, type Block, type BlockKind, type Vec3 } from '@/modules/game/lib/level';

/** A surface: `content/surfaces/<id>.json`. Data alone. */
export interface SurfaceDefinition {
  /** Its file's name, and how a dress names it. Never changes once a level wears it. */
  id: string;
  /** Its name, as the workbench shows it. */
  label: string;
  notes: string;
  /**
   * Its maps: `assets/surfaces/<model>.glb`, one material on a square, made from a photo by
   * `scripts/make-surface.mts` and brought in by `pnpm asset:add --kind surface`. None there:
   * what wears it is drawn plain, as a block whose prop has no model is drawn as its box.
   */
  model: string;
  /** Metres one repeat of its maps covers, each way: a picture of 2 m of wall says 2. */
  tile: number;
  /**
   * Whether a block that wears it keeps its own colour over it, as a tint: its colour map is
   * then multiplied by the block's colour, so a level's coloured steps stay told apart. Without
   * it the maps show as they are. The floor has no colour of its own and is never tinted.
   */
  tinted: boolean;
}

/** What one level wears: `content/dress/<level>.json`. */
export interface LevelDress {
  /** The level it dresses, by its id: its file's name. */
  level: string;
  notes: string;
  /** The surface its floor wears, by id; `null`: its plain colour, under its grid of lines. */
  floor: string | null;
  /**
   * The surface its blocks of each kind wear, by id; `null`: their own colours. Only the blocks
   * that name no prop: a prop's model is its look.
   */
  blocks: Record<BlockKind, string | null>;
}

/** Every surface there is and what every level wears: what a game is drawn with. */
export interface Dressing {
  /** By id. */
  surfaces: readonly SurfaceDefinition[];
  /** One a level at most, by the level's id; a level with none is plain. */
  dress: readonly LevelDress[];
}

/** No surface and no level dressed: every level as it was before there were any. */
export const NO_DRESSING: Dressing = { surfaces: [], dress: [] };

/** `level` wearing nothing: its floor and its blocks plain. */
export function plainDress(level: string): LevelDress {
  return {
    level,
    notes: '',
    floor: null,
    blocks: { wall: null, pillar: null, barricade: null, block: null },
  };
}

/** What `level` wears in `dressing`: its dress, or nothing. */
export function dressOf({ dress }: Dressing, level: string): LevelDress {
  return dress.find((each) => each.level === level) ?? plainDress(level);
}

/** Whether `dress` names no surface: its file then says nothing, and is not kept. */
export function isPlain({ floor, blocks }: LevelDress): boolean {
  return floor === null && BLOCK_KINDS.every((kind) => blocks[kind] === null);
}

/** The surfaces `dress` names, each once, in order of id. */
export function surfacesWorn({ floor, blocks }: LevelDress): string[] {
  const named = [floor, ...BLOCK_KINDS.map((kind) => blocks[kind])];

  return [...new Set(named.filter((id): id is string => id !== null))].sort();
}

/**
 * The maps each level of `dressing` wears, by the level's id: each the `model` of a surface its
 * dress names, once, in order (`ModelUsers.worn`, `lib/gameModels.ts`). A surface that is not
 * there gives none.
 */
export function wornByLevel({ surfaces, dress }: Dressing): Record<string, string[]> {
  return Object.fromEntries(
    dress.map((each) => {
      const worn = surfacesWorn(each);
      const models = surfaces.filter(({ id }) => worn.includes(id)).map(({ model }) => model);

      return [each.level, [...new Set(models)].sort()];
    }),
  );
}

/** A file's name with no folder in it: what an id is, since it names a file. */
const FILE_NAME = /^[a-z0-9][a-z0-9-]*$/;

/**
 * What is wrong with `dressing` that its schemas can't see, each as a sentence that says what to
 * fix; none, and it is fit to ship. `levels` are the ids of the levels there are. Two surfaces
 * share no id, and an id is a file's name; a repeat covers some ground; a level has one dress,
 * which dresses a level there is and names only surfaces there are. A surface whose maps are not
 * in `assets/surfaces/` is not a problem here: what wears it is drawn plain.
 */
export function dressProblems({ surfaces, dress }: Dressing, levels: readonly string[]): string[] {
  const problems: string[] = [];
  const known = surfaces.map(({ id }) => id);

  for (const [index, { id, tile }] of surfaces.entries()) {
    if (known.indexOf(id) !== index) {
      problems.push(`Two surfaces are called "${id}": content/surfaces/ needs one file each.`);
    }
    if (!FILE_NAME.test(id)) {
      problems.push(`The surface "${id}" is no file name: lowercase letters, digits and dashes.`);
    }
    if (!(tile > 0)) {
      problems.push(`The surface "${id}" repeats every ${tile} m: it must cover some ground.`);
    }
  }

  const dressed = dress.map(({ level }) => level);
  for (const [index, { level, floor, blocks }] of dress.entries()) {
    if (dressed.indexOf(level) !== index) {
      problems.push(`Level ${level} has two dresses: content/dress/ needs one file a level.`);
    }
    if (!levels.includes(level)) {
      problems.push(`The dress "${level}" is for no level in content/levels/.`);
    }
    if (floor !== null && !known.includes(floor)) {
      problems.push(
        `Level ${level}: its floor wears "${floor}", which is no surface in content/surfaces/.`,
      );
    }
    for (const kind of BLOCK_KINDS) {
      const surface = blocks[kind];
      if (surface !== null && !known.includes(surface)) {
        problems.push(
          `Level ${level}: a ${kind} wears "${surface}", which is no surface in content/surfaces/.`,
        );
      }
    }
  }

  return problems;
}

/** A level's plain blocks by what they wear: those of each surface, and those left plain. */
export interface BlocksWorn {
  /** The blocks that wear nothing, in the level's order: drawn in their colours, as ever. */
  plain: Block[];
  /** The blocks that wear each surface, by its id, in the level's order. */
  dressed: Record<string, Block[]>;
}

/**
 * `blocks` sorted by what `dress` has their kind wear. A block that names a prop is in neither
 * list (its model is its look); a block whose surface is not one of `drawable` (it has no maps
 * to draw with) is plain.
 */
export function blocksWorn(
  blocks: readonly Block[],
  dress: LevelDress,
  drawable: readonly string[],
): BlocksWorn {
  const plain: Block[] = [];
  const dressed: Record<string, Block[]> = {};

  for (const block of blocks) {
    if (block.prop !== undefined) {
      continue;
    }
    const surface = dress.blocks[block.kind];
    if (surface === null || !drawable.includes(surface)) {
      plain.push(block);
    } else {
      (dressed[surface] ??= []).push(block);
    }
  }

  return { plain, dressed };
}

/** Where on a surface's maps a point is: 1 a repeat, each way. */
export interface MapPlace {
  u: number;
  v: number;
}

/**
 * Where on a surface's maps the point `at` of a face looking along `normal` is, the maps
 * repeated every `tile` metres: counted in metres of the world, so they tile at the same size
 * whatever the face's, and run on unbroken from a face to the next one in its plane (a wall
 * made of two blocks, the floor under them all). A wall's maps stand upright (`v` is up); the
 * floor's and a top's lie with `v` towards -z, as a map of the level is read. `normal` is one of
 * the six a box has.
 */
export function mapPlace(at: Vec3, normal: Vec3, tile: number): MapPlace {
  if (Math.abs(normal.y) > 0.5) {
    return { u: (at.x * Math.sign(normal.y)) / tile, v: -at.z / tile };
  }
  if (Math.abs(normal.x) > 0.5) {
    return { u: (-at.z * Math.sign(normal.x)) / tile, v: at.y / tile };
  }

  return { u: (at.x * Math.sign(normal.z)) / tile, v: at.y / tile };
}
