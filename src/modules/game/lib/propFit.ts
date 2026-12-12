import type { Box, Vec3 } from '@/modules/game/lib/level';

/**
 * How a prop's model is fitted to a box: the math that puts a model drawn in any size and any
 * units where a level's block (or a piece of decor) is. Pure: `engine/world.ts` measures the
 * model, asks this where each copy goes, and draws it there.
 *
 * - `stretch` scales each axis to the box: a crate, a slab, a whole wall drawn as one.
 * - `contain` scales evenly and stands the model in the middle of the box, on its floor: a barrel,
 *   a statue, anything that must not look squashed.
 * - `tile` lays copies of a segment end to end along the box's long side, each as tall and as
 *   thick as the box, as many as keep it about its own proportions: a five-unit wall from pieces
 *   one unit long.
 *
 * Each turns the model a quarter about the vertical when that lays its longer side along the
 * box's longer side, so a wall modelled along x fills a block that runs along z. The model never
 * leaves the box: what is drawn is never bigger than what collides.
 */

export type PropFit = 'stretch' | 'contain' | 'tile';

export const PROP_FITS: readonly PropFit[] = ['stretch', 'contain', 'tile'];

/** A quarter turn about the vertical, in radians. */
export const QUARTER_TURN = Math.PI / 2;

/**
 * Where one copy of a model goes: scaled along its own axes, turned about the vertical, then
 * moved. A point `p` of the model is drawn at `position + turn(scale × p)`: three.js's order for
 * an object's `position`, `rotation.y` and `scale`.
 */
export interface PropPlacement {
  position: Vec3;
  /** 0, or `QUARTER_TURN`: the model's +x then runs along the world's -z. */
  turn: number;
  /** Along the model's own axes, before it is turned. */
  scale: Vec3;
}

export interface PropPlacementsParams {
  /** The model's bounds, in its own frame. */
  model: Box;
  /** The box to fill. */
  box: Box;
  fit: PropFit;
}

/** Sizes under this are taken as flat: such an axis is left at its own scale. */
const FLAT = 1e-6;

function sizeOf(box: Box): Vec3 {
  return { x: box.max.x - box.min.x, y: box.max.y - box.min.y, z: box.max.z - box.min.z };
}

/** How much `size` must grow to be `target`: 1 for a flat axis, which cannot be stretched. */
function ratio(target: number, size: number): number {
  return size > FLAT ? target / size : 1;
}

/** The box `model` takes up drawn by `placement`. */
export function placedBox(model: Box, { position, turn, scale }: PropPlacement): Box {
  const low = { x: model.min.x * scale.x, y: model.min.y * scale.y, z: model.min.z * scale.z };
  const high = { x: model.max.x * scale.x, y: model.max.y * scale.y, z: model.max.z * scale.z };

  // A quarter turn takes the model's x to the world's -z, and its z to the world's x.
  const turned = turn !== 0;
  const min = turned ? { x: low.z, y: low.y, z: -high.x } : low;
  const max = turned ? { x: high.z, y: high.y, z: -low.x } : high;

  return {
    min: { x: min.x + position.x, y: min.y + position.y, z: min.z + position.z },
    max: { x: max.x + position.x, y: max.y + position.y, z: max.z + position.z },
  };
}

/** Whether the model must be turned a quarter for its longer side to lie along the box's. */
function turnsFor(model: Box, box: Box): boolean {
  const m = sizeOf(model);
  const b = sizeOf(box);

  return m.x >= m.z !== b.x >= b.z;
}

/**
 * A scale in the model's axes from one in the world's (`along x`, `up`, `along z`), for a model
 * turned or not: turned, the world's x is the model's z.
 */
function modelScale(world: Vec3, turned: boolean): Vec3 {
  return turned ? { x: world.z, y: world.y, z: world.x } : world;
}

/** The model's size along the world's axes once turned (or not). */
function worldSize(model: Box, turned: boolean): Vec3 {
  const m = sizeOf(model);

  return turned ? { x: m.z, y: m.y, z: m.x } : m;
}

/** `placement` without a position, moved so the model's box starts at `corner`. */
function startingAt(model: Box, placement: PropPlacement, corner: Vec3): PropPlacement {
  const { min } = placedBox(model, placement);

  return {
    ...placement,
    position: { x: corner.x - min.x, y: corner.y - min.y, z: corner.z - min.z },
  };
}

function stretch(model: Box, box: Box): PropPlacement[] {
  const turned = turnsFor(model, box);
  const size = worldSize(model, turned);
  const target = sizeOf(box);
  const scale = modelScale(
    { x: ratio(target.x, size.x), y: ratio(target.y, size.y), z: ratio(target.z, size.z) },
    turned,
  );
  const placement = { position: { x: 0, y: 0, z: 0 }, turn: turned ? QUARTER_TURN : 0, scale };

  return [startingAt(model, placement, box.min)];
}

function contain(model: Box, box: Box): PropPlacement[] {
  const turned = turnsFor(model, box);
  const size = worldSize(model, turned);
  const target = sizeOf(box);
  const ratios = [ratio(target.x, size.x), ratio(target.y, size.y), ratio(target.z, size.z)].filter(
    (_, axis) => [size.x, size.y, size.z][axis] > FLAT,
  );
  const even = ratios.length > 0 ? Math.min(...ratios) : 1;
  const placement = {
    position: { x: 0, y: 0, z: 0 },
    turn: turned ? QUARTER_TURN : 0,
    scale: { x: even, y: even, z: even },
  };
  // In the middle of the box's floor.
  const drawn = sizeOf(placedBox(model, placement));

  return [
    startingAt(model, placement, {
      x: box.min.x + (target.x - drawn.x) / 2,
      y: box.min.y,
      z: box.min.z + (target.z - drawn.z) / 2,
    }),
  ];
}

function tile(model: Box, box: Box): PropPlacement[] {
  const turned = turnsFor(model, box);
  const size = worldSize(model, turned);
  const target = sizeOf(box);
  const alongX = target.x >= target.z;
  const length = alongX ? target.x : target.z;
  const segment = alongX ? size.x : size.z;
  // As tall and as thick as the box; along it, as long as its own proportions make it.
  const up = ratio(target.y, size.y);
  const count = segment > FLAT ? Math.max(1, Math.round(length / (segment * up))) : 1;
  const along = ratio(length / count, segment);
  const world = alongX
    ? { x: along, y: up, z: ratio(target.z, size.z) }
    : { x: ratio(target.x, size.x), y: up, z: along };
  const placement = {
    position: { x: 0, y: 0, z: 0 },
    turn: turned ? QUARTER_TURN : 0,
    scale: modelScale(world, turned),
  };
  const step = length / count;

  return Array.from({ length: count }, (_, at) =>
    startingAt(model, placement, {
      x: box.min.x + (alongX ? at * step : 0),
      y: box.min.y,
      z: box.min.z + (alongX ? 0 : at * step),
    }),
  );
}

/** Where each copy of a model goes to fill `box` as `fit` says: one, or a row of them to tile. */
export function propPlacements({ model, box, fit }: PropPlacementsParams): PropPlacement[] {
  if (fit === 'contain') {
    return contain(model, box);
  }
  if (fit === 'tile') {
    return tile(model, box);
  }

  return stretch(model, box);
}
