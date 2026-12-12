import type { Vec3 } from '@/modules/game/lib/level';

/**
 * A weapon made from a model (`assets/weapons/<model>.glb`), as pure geometry over its points:
 * how to lay it in a weapon's own frame when it is brought in (`weaponFrame`), and where the
 * hands go on it once it is drawn (`handPlaces`). A weapon's frame is the drawn weapons' one
 * (`engine/weapon.ts`): its held end (the butt) at the origin, its barrel along +z, up +y. So the
 * muzzle of a model laid this way is the far end of its barrel, on the z axis, and scaling it to
 * `points.muzzle` puts it exactly where the rules have shots leave from.
 */

/** How far in from each end the points that make up that end are, as a share of its length. */
const END = 0.05;

/** Points of a model, as a flat list: x, y, z, x, y, z… */
export type Positions = ArrayLike<number>;

/**
 * How a model is laid in a weapon's frame: a rotation about the up axis and a move, as a 4×4
 * matrix in columns (as glTF and gl-matrix take one), and how long it is then, butt to muzzle.
 */
export interface WeaponFrame {
  matrix: number[];
  length: number;
}

/** The box round some points: its least and greatest corner. */
interface Bounds {
  min: Vec3;
  max: Vec3;
}

function boundsOf(points: readonly Vec3[]): Bounds {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const { x, y, z } of points) {
    min.x = Math.min(min.x, x);
    min.y = Math.min(min.y, y);
    min.z = Math.min(min.z, z);
    max.x = Math.max(max.x, x);
    max.y = Math.max(max.y, y);
    max.z = Math.max(max.z, z);
  }

  return { min, max };
}

function pointsOf(positions: Positions): Vec3[] {
  const points: Vec3[] = [];
  for (let index = 0; index + 2 < positions.length; index += 3) {
    points.push({ x: positions[index], y: positions[index + 1], z: positions[index + 2] });
  }

  return points;
}

/**
 * How to lay a model, its points `positions` (up +y, lying flat as Meshy exports one), in a
 * weapon's frame: its longest side along z, the thinner of its two ends forward (a barrel is
 * thinner than a stock), its other end at z = 0, and the middle of its forward end on the axis.
 * Throws for a model with no points, or standing up (taller than it is long).
 */
export function weaponFrame(positions: Positions): WeaponFrame {
  const points = pointsOf(positions);
  if (points.length === 0) {
    throw new Error('It has no points: there is nothing to lay along a barrel.');
  }
  const { min, max } = boundsOf(points);
  const along = max.x - min.x >= max.z - min.z ? 'x' : 'z';
  const length = max[along] - min[along];
  if (max.y - min.y > length) {
    throw new Error(
      'It is taller than it is long: lay it down, its barrel level, and export it again.',
    );
  }

  /** The points within `END` of one end along the model, and the box round them. */
  const endAt = (from: number, to: number) =>
    boundsOf(points.filter((point) => point[along] >= from && point[along] <= to));
  /** How big an end is across: its height by its width (not its length, which may be nil). */
  const across = along === 'x' ? 'z' : 'x';
  const area = ({ min: low, max: high }: Bounds) =>
    (high.y - low.y) * (high[across] - low[across]) || 0;
  const low = endAt(min[along], min[along] + END * length);
  const high = endAt(max[along] - END * length, max[along]);
  // Forward is the way to the thinner end: its box the smaller.
  const sign = area(high) <= area(low) ? 1 : -1;
  const muzzle = sign > 0 ? high : low;
  // The direction forward, in the model: one of ±x, ±z.
  const dx = along === 'x' ? sign : 0;
  const dz = along === 'z' ? sign : 0;

  // Turned about y so forward is +z (x' = dz·x − dx·z, z' = dx·x + dz·z: a turn, never a mirror),
  // then moved so the back end is at z = 0 and the middle of the muzzle end on the axis.
  const middle = {
    x: (muzzle.min.x + muzzle.max.x) / 2,
    y: (muzzle.min.y + muzzle.max.y) / 2,
    z: (muzzle.min.z + muzzle.max.z) / 2,
  };
  const back = sign > 0 ? min[along] : max[along];
  const tx = -(dz * middle.x - dx * middle.z);
  const ty = -middle.y;
  const tz = -(along === 'x' ? dx * back : dz * back);

  return {
    matrix: [dz, 0, dx, 0, 0, 1, 0, 0, -dx, 0, dz, 0, tx, ty, tz, 1],
    length,
  };
}

/**
 * Where the hands go on a weapon drawn from a model, in its frame (metres): the middle of what
 * the right hand grips and of what the left steadies, and how far from those middles the hands
 * closing round them are. What `engine/hold.ts` bends the arms to, as for a drawn weapon.
 */
export interface HandPlaces {
  grip: Vec3;
  support: Vec3;
  gripWidth: number;
  gripDepth: number;
  supportWidth: number;
  supportHeight: number;
}

export interface HandPlacesParams {
  /** Where along it, from its butt, the right hand grips and the left steadies it (metres). */
  grip: number;
  support: number;
  /** Metres a unit of `positions`: the model as drawn, scaled to its muzzle. */
  scale: number;
}

/** How thick a slice of the model the hands are measured in, either side of where they go. */
const SLICE = 0.015;

/** Half a grip's depth, front to back: as the drawn weapons' (a hand closes round about 4 cm). */
const GRIP_DEPTH = 0.02;

/**
 * Where the hands go on a model, its points `positions` laid in a weapon's frame
 * (`weaponFrame`), drawn `scale` times its size: measured from a slice of it where each hand is.
 * The left hand is round the middle of what is there (a handguard); the right round what hangs
 * under the barrel (a pistol grip). Where a slice is empty, a hand is on the axis.
 *
 * shortcut: a scope or a magazine in a slice moves the hand toward it; a model that needs better
 * would say where its hands go in its definition.
 */
export function handPlaces(
  positions: Positions,
  { grip, support, scale }: HandPlacesParams,
): HandPlaces {
  const points = pointsOf(positions).map(({ x, y, z }) => ({
    x: x * scale,
    y: y * scale,
    z: z * scale,
  }));
  const slice = (at: number) => points.filter(({ z }) => Math.abs(z - at) <= SLICE);
  const atGrip = slice(grip);
  const under = atGrip.filter(({ y }) => y < 0);
  const gripBox = boundsOf(under.length > 0 ? under : atGrip);
  const supportBox = boundsOf(slice(support));
  /** A box's middle across and up, at `z`; on the axis for an empty one. */
  const middle = ({ min, max }: Bounds, z: number): Vec3 =>
    Number.isFinite(min.x)
      ? { x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z }
      : { x: 0, y: 0, z };
  const half = (from: number, to: number) => (Number.isFinite(from) ? (to - from) / 2 : 0);

  return {
    grip: middle(gripBox, grip),
    support: middle(supportBox, support),
    gripWidth: half(gripBox.min.x, gripBox.max.x),
    gripDepth: GRIP_DEPTH,
    supportWidth: half(supportBox.min.x, supportBox.max.x),
    supportHeight: half(supportBox.min.y, supportBox.max.y),
  };
}
