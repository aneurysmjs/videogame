import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import { rayEntersBox } from '@/modules/game/lib/ray';
import type { Shot } from '@/modules/game/lib/shooting';
import { add, cross, dot, length, lerp, scale, sub, unit } from '@/modules/game/lib/vec3';

/**
 * A laser that cuts, as plain data plus pure functions. No three.js: the engine finds where the
 * beam meets the actual meshes (`engine/laserBeam.ts`) and does the cutting
 * (`engine/geometrySlicer.ts`); everything decided about the weapon is decided here.
 *
 * - **The weapon** (`LaserWeapon`, `switchLaser`) is on or off: a key leaves it on, a button fires
 *   it while held. Nothing here knows who holds it, so a drone can carry one too.
 * - **The beam** (`Beam`, `castBeam`) is a ray from the muzzle: it stops at the first block, at the
 *   floor, or at the end of its range. A beam that swings fast is checked at the places in between
 *   as well (`sweepBeams`), so it can't jump over something thin.
 * - **The cut** (`traceStroke`) comes from how the beam crosses a solid. While the beam is on it,
 *   the points it touches are followed in the solid's own frame; the cut is the plane the beam
 *   swept through, so its place and its angle are the ones the player drew. A beam held still
 *   burns through on a slant.
 * - **It ends where the beam ended** (`facesCut`): of the faces the plane makes through the solid,
 *   only those the beam went across are cut, so a stroke across an arm leaves the body beside it
 *   whole.
 */

export const LASER = {
  /** How far the beam reaches. Close work: enemies shoot from further away than this. */
  range: 18,
  /** A beam that swings is checked at points no further apart than this, measured at its far end. */
  sweepStep: 0.15,
  /** The most places one step's swing is checked at. */
  maxSweepSteps: 12,
  /** How far across a solid the beam must travel for that travel to set the angle of the cut. */
  minSweep: 0.08,
  /** Seconds the beam may stay on one solid before it cuts through, swept or not. */
  burnTime: 0.25,
  /**
   * How steep the cut of a beam held still is, in radians from level. Steeper than the pieces'
   * grip on each other, so the top slides off rather than sit there.
   */
  restingSlant: 0.5,
} as const;

/** What the holder asks of the weapon this step. */
export interface LaserControl {
  /** The on/off key was pressed since the last step. */
  toggled: boolean;
  /** The fire button is down. */
  held: boolean;
}

/** A ray of light: from `origin` along `direction` (a unit vector) for `length`. */
export interface Beam {
  origin: Vec3;
  direction: Vec3;
  length: number;
  /** A block or the floor stopped it, rather than the end of its range. */
  blocked: boolean;
}

/**
 * Something that can be cut: which kind of thing it is (an enemy, a piece left by an earlier cut,
 * whatever else a kind of cuttable is made for: `lib/cuttables.ts`), and which one of them.
 */
export interface CutTarget {
  kind: string;
  id: number;
}

/**
 * Where a beam meets a solid, in the solid's own frame (its origin and axes, wherever it stands
 * and however it is turned), so that a solid moving under the beam is traced as it should be.
 */
export interface BeamContact {
  target: CutTarget;
  point: Vec3;
  /** The beam's direction. */
  direction: Vec3;
  /** Which way is up in the world. */
  up: Vec3;
}

/** The beam's path across one solid so far, in that solid's frame. */
export interface Stroke {
  target: CutTarget;
  /** Where the beam first touched it, and where it touches it now. */
  entry: Vec3;
  last: Vec3;
  direction: Vec3;
  up: Vec3;
  /** Seconds the beam has been on it. */
  time: number;
}

/** A cut to make, in the target's frame: the plane through `point` with unit `normal`. */
export interface Cut {
  target: CutTarget;
  point: Vec3;
  normal: Vec3;
  /** The beam's direction, and the way it was moving across the target (zero if it wasn't). */
  direction: Vec3;
  sweep: Vec3;
  /**
   * Where the beam first touched the target: from here to `point`, across the beam, is how far
   * the cut goes (`facesCut`).
   */
  from: Vec3;
}

export interface LaserWeapon {
  /** Left switched on by the on/off key. */
  latched: boolean;
  /** The beam as of the last step, or `null` while the weapon is off. */
  beam: Beam | null;
  /** What the beam is cutting into, if anything. */
  stroke: Stroke | null;
  /**
   * Cuts the beam made that wait their turn, the first first: past `PIECE_BUDGET.cutsAStep` a
   * step, a cut is made in a later one (`sweepLaser`), in the frame of what it cuts.
   */
  queued: readonly Cut[];
}

export const LASER_OFF: LaserWeapon = { latched: false, beam: null, stroke: null, queued: [] };

/** The beam to draw: from `origin` to `end`. */
export interface ShownBeam {
  origin: Vec3;
  end: Vec3;
  /** It ends on something (a solid, a block, the floor), rather than in thin air. */
  striking: boolean;
}

/** The weapon as switched for this step, and whether its beam is out. */
export interface LaserSwitch {
  weapon: LaserWeapon;
  firing: boolean;
}

/**
 * Switch the weapon for this step: the key turns it on or off and leaves it so, the button fires
 * it for as long as it is held. A holder that isn't `ready` (down, say) has it switched off.
 */
export function switchLaser(
  weapon: LaserWeapon,
  control: LaserControl,
  ready: boolean,
): LaserSwitch {
  if (!ready) {
    return { weapon: weapon.latched ? { ...weapon, latched: false } : weapon, firing: false };
  }

  const latched = control.toggled ? !weapon.latched : weapon.latched;

  return {
    weapon: latched === weapon.latched ? weapon : { ...weapon, latched },
    firing: latched || control.held,
  };
}

/** The point `distance` along a beam: by default its far end. */
export function beamEnd(beam: Beam, distance: number = beam.length): Vec3 {
  return add(beam.origin, beam.direction, distance);
}

/**
 * The beam for a shot: from its origin toward its target, as far as the first block, the floor or
 * `range`. `null` for a shot that points nowhere.
 */
export function castBeam(shot: Shot, level: Colliders, range: number = LASER.range): Beam | null {
  const direction = unit(sub(shot.target, shot.origin));

  if (!direction) {
    return null;
  }

  let reach = range;

  for (const block of level.blocks) {
    const hit = rayEntersBox(shot.origin, direction, block);

    if (hit !== null && hit < reach) {
      reach = hit;
    }
  }

  if (direction.y < 0) {
    const floor = Math.max(0, -shot.origin.y / direction.y);

    if (floor < reach) {
      reach = floor;
    }
  }

  return { origin: shot.origin, direction, length: reach, blocked: reach < range };
}

export interface SweepBeamsParams {
  from: Beam | null;
  to: Beam;
  level: Colliders;
  range?: number;
  /**
   * The furthest anything the beam may meet moved in the step: the beam is checked often enough
   * for it too, so a thing quicker than it is thick never crosses a still beam unmet.
   */
  travel?: number;
}

/**
 * The beams to check for one step: `to`, and before it the places the beam passed through on its
 * way from `from`, close enough together that nothing `sweepStep` wide is skipped, by the beam's
 * swing or by what it meets moving (`travel`). They are evenly spread over the step: of `n`, the
 * `k`th (from 1) is where the beam was `k / n` of the way through it. Each is cast against the
 * level afresh.
 */
export function sweepBeams({
  from,
  to,
  level,
  range = LASER.range,
  travel = 0,
}: SweepBeamsParams): Beam[] {
  if (!from) {
    return [to];
  }

  const reach = Math.max(from.length, to.length);
  const swing = length(sub(beamEnd(to, reach), beamEnd(from, reach)));
  const steps = Math.min(LASER.maxSweepSteps, Math.ceil(Math.max(swing, travel) / LASER.sweepStep));
  const beams: Beam[] = [];

  for (let step = 1; step < steps; step++) {
    const t = step / steps;
    const origin = lerp(from.origin, to.origin, t);
    const direction = unit(lerp(from.direction, to.direction, t));
    const between = direction && castBeam({ origin, target: add(origin, direction) }, level, range);

    if (between) {
      beams.push(between);
    }
  }

  beams.push(to);

  return beams;
}

/**
 * How fast the beam is swinging, in radians a second: the angle between where it pointed a step
 * ago and where it points now. Nothing for a beam that has only just come on, or is off.
 */
export function beamSwing(from: Beam | null, to: Beam | null, dt: number): number {
  if (!from || !to || dt <= 0) {
    return 0;
  }

  // Both are unit vectors. Of the two ways to get the angle, this one stays exact for the small
  // angles a beam turns in one step.
  return (
    Math.atan2(length(cross(from.direction, to.direction)), dot(from.direction, to.direction)) / dt
  );
}

export function sameTarget(a: CutTarget, b: CutTarget): boolean {
  return a.kind === b.kind && a.id === b.id;
}

/**
 * The cut a stroke makes. Swept far enough across the solid, it is the plane the beam passed
 * through: the one holding the beam and its travel. Otherwise the beam was resting: nothing
 * unless it `burned` through, and then a cut on a slant, across the beam.
 */
function cutOf(stroke: Stroke, burned: boolean): Cut | null {
  const { target, direction, last } = stroke;
  const travel = sub(last, stroke.entry);
  // Only travel across the beam draws a line; along it, the beam just reaches deeper.
  const across = sub(travel, scale(direction, dot(travel, direction)));
  const sweep = length(across) >= LASER.minSweep ? unit(across) : null;
  const swept = sweep && unit(cross(direction, sweep));

  if (sweep && swept) {
    return { target, point: last, normal: swept, direction, sweep, from: stroke.entry };
  }

  if (!burned) {
    return null;
  }

  // Level and sideways to the beam; for a beam straight up or down, any sideways will do.
  const side = unit(cross(direction, stroke.up)) ?? unit(cross(direction, { x: 1, y: 0, z: 0 }));
  const flat = side && unit(cross(side, direction));

  if (!side || !flat) {
    return null;
  }

  const normal = add(scale(flat, Math.cos(LASER.restingSlant)), side, Math.sin(LASER.restingSlant));

  return {
    target,
    point: last,
    normal,
    direction,
    sweep: { x: 0, y: 0, z: 0 },
    from: stroke.entry,
  };
}

function startStroke(contact: BeamContact): Stroke {
  return {
    target: contact.target,
    entry: contact.point,
    last: contact.point,
    direction: contact.direction,
    up: contact.up,
    time: 0,
  };
}

/** The stroke as it stands after a step, and the cut to make now, if one is due. */
export interface StrokeTrace {
  stroke: Stroke | null;
  cut: Cut | null;
}

/**
 * Follow the beam across what it touches for `dt` seconds. `contact` is where it meets a solid
 * now (`null`: it touches none, or it is off). Returns the stroke as it stands and, when one is
 * due, the cut to make:
 *
 * - the beam left the solid it was on (or moved to another) having swept across it: cut along
 *   the sweep;
 * - the beam has been on one solid for `burnTime`: cut along the sweep so far, or on a slant if it
 *   has not moved.
 *
 * A beam that only brushed past cuts nothing.
 */
export function traceStroke(
  stroke: Stroke | null,
  contact: BeamContact | null,
  dt: number,
): StrokeTrace {
  if (!stroke) {
    return { stroke: contact ? startStroke(contact) : null, cut: null };
  }

  if (!contact || !sameTarget(stroke.target, contact.target)) {
    return { stroke: contact ? startStroke(contact) : null, cut: cutOf(stroke, false) };
  }

  const traced: Stroke = {
    ...stroke,
    last: contact.point,
    direction: contact.direction,
    up: contact.up,
    time: stroke.time + dt,
  };

  if (traced.time >= LASER.burnTime) {
    return { stroke: null, cut: cutOf(traced, true) };
  }

  return { stroke: traced, cut: null };
}

/**
 * A face the plane of a cut makes through a solid, in the solid's frame: its outlines, three
 * numbers a point, its outer edge first and then the edges of its holes.
 */
export interface CutFace {
  rings: readonly ArrayLike<number>[];
}

/** How far down the beam, past where it ended, that place is looked for in a face. */
const INTO = 1e-3;

/** Two axes across a cut's plane: the beam's direction as it lies in the plane, and one beside it. */
interface PlaneAxes {
  along: Vec3;
  beside: Vec3;
}

function axesOf({ normal, direction }: Cut): PlaneAxes {
  const along =
    unit(sub(direction, scale(normal, dot(direction, normal)))) ??
    unit(cross(normal, { x: 1, y: 0, z: 0 })) ??
    unit(cross(normal, { x: 0, y: 1, z: 0 }));
  const beside = along ? cross(normal, along) : { x: 0, y: 0, z: 1 };

  return { along: along ?? { x: 1, y: 0, z: 0 }, beside };
}

/** A face's outer edge, from its least to its most along `axis`: where its middle is. */
function middleAlong(face: CutFace, axis: Vec3): number {
  const ring = face.rings[0];
  let low = Infinity;
  let high = -Infinity;

  for (let at = 0; at + 2 < ring.length; at += 3) {
    const along = ring[at] * axis.x + ring[at + 1] * axis.y + ring[at + 2] * axis.z;
    low = Math.min(low, along);
    high = Math.max(high, along);
  }

  return (low + high) / 2;
}

/** A point of the plane as the face sees it: how far it is from the face, 0 inside it. */
interface FaceReach {
  inside: boolean;
  /** From the nearest of its edges. */
  distance: number;
}

/** Where `point` is to `face`: inside it (its outlines crossed an odd number of times) or not. */
function reachOf(face: CutFace, point: Vec3, { along, beside }: PlaneAxes): FaceReach {
  const px = dot(point, along);
  const py = dot(point, beside);
  let inside = false;
  let nearest = Infinity;

  for (const ring of face.rings) {
    const count = Math.floor(ring.length / 3);
    for (let i = 0, j = count - 1; i < count; j = i++) {
      const ax = ring[i * 3] * along.x + ring[i * 3 + 1] * along.y + ring[i * 3 + 2] * along.z;
      const ay = ring[i * 3] * beside.x + ring[i * 3 + 1] * beside.y + ring[i * 3 + 2] * beside.z;
      const bx = ring[j * 3] * along.x + ring[j * 3 + 1] * along.y + ring[j * 3 + 2] * along.z;
      const by = ring[j * 3] * beside.x + ring[j * 3 + 1] * beside.y + ring[j * 3 + 2] * beside.z;

      if (ay > py !== by > py && px < ax + ((py - ay) / (by - ay)) * (bx - ax)) {
        inside = !inside;
      }

      const ex = bx - ax;
      const ey = by - ay;
      const span = ex * ex + ey * ey;
      const t = span > 0 ? Math.min(1, Math.max(0, ((px - ax) * ex + (py - ay) * ey) / span)) : 0;
      nearest = Math.min(nearest, Math.hypot(ax + ex * t - px, ay + ey * t - py));
    }
  }

  return { inside, distance: inside ? 0 : nearest };
}

/**
 * Which of `faces`, the faces the plane of `cut` makes through its target, the cut goes through:
 * the others hold what is either side of them together, for a cut ends where the beam ended.
 *
 * - A face is cut when the beam swept over its middle, across the beam, on its way from
 *   `cut.from` to `cut.point`: everything down the beam behind that, the beam went through.
 * - So is the face the beam ended in, a little down the beam from `cut.point` (it may have left
 *   the face before sweeping over its middle, and a beam held still sweeps over nothing); or,
 *   when that is in no face (a beam along an edge), the nearest to it.
 */
export function facesCut(cut: Cut, faces: readonly CutFace[]): boolean[] {
  if (faces.length === 0) {
    return [];
  }

  const { sweep, from, point, direction } = cut;
  const swept = dot(sweep, sweep) > 0;
  const low = Math.min(dot(from, sweep), dot(point, sweep));
  const high = Math.max(dot(from, sweep), dot(point, sweep));
  const axes = axesOf(cut);
  const ended = add(point, direction, INTO);
  const reaches = faces.map((face) => reachOf(face, ended, axes));
  const nearest = reaches.reduce(
    (best, reach, index) => (reach.distance < reaches[best].distance ? index : best),
    0,
  );

  return faces.map((face, index) => {
    const middle = swept ? middleAlong(face, sweep) : NaN;

    return (swept && middle >= low && middle <= high) || index === nearest || reaches[index].inside;
  });
}
