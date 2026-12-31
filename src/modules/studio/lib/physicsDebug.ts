import type { Touch } from '@/modules/game/lib/bodies';
import {
  type BlastTuning,
  EXPLOSION,
  type Explosion,
  nearestIn,
  sightLinesOf,
} from '@/modules/game/lib/explosions';
import { arcAhead, type Grenade } from '@/modules/game/lib/grenades';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { PLANT, type PlantedCharge } from '@/modules/game/lib/planted';
import { add, cross, length, lerp, scale, sub, unit } from '@/modules/game/lib/vec3';

/**
 * The admin's physics debug view, as data (phase 6 of the grenade launcher's spec): what it draws
 * of the grenades, their contacts and the blasts, as segments of lines. Rapier draws its own
 * colliders (`PhysicsWorld.debugLines`); this is the rest. Nothing of the game reads it.
 */
export const PHYSICS_DEBUG = {
  /** Seconds of travel a grenade's velocity is drawn as: an arrow as long as it goes in that. */
  arrow: 0.1,
  /** Seconds of flight the arc ahead of a grenade is drawn for, at most. */
  ahead: 1.5,
  /** Metres a second a grenade must go for its arc ahead and its arrow to be drawn. */
  moving: 0.5,
  /** Seconds of game time a contact stays marked, fading. */
  contact: 1.5,
  /** Metres a contact's mark reaches each way, and its normal twice that. */
  mark: 0.08,
  /** Seconds of game time a grenade's flown path stays once it is gone, fading. */
  path: 2,
  /** Points a flown path keeps at most: the oldest go first. */
  pathPoints: 600,
  /** Metres apart a flown path's points are at least. */
  pathSpacing: 0.05,
  /** Straight pieces a circle is drawn with. */
  circle: 48,
  /** The shares of its damage a blast's falloff rings are drawn at, on the floor of its centre. */
  falloff: [0.75, 0.5, 0.25],
  /** Metres a blast's centre cross reaches each way. */
  cross: 0.3,
  /** How strongly a planted charge's rings are drawn: once it is armed, and before. */
  planted: { armed: 0.8, waiting: 0.3 },
} as const;

/** What a segment shows: each is drawn in its own colour (`DEBUG_INKS` in the engine). */
export type DebugInk =
  | 'path'
  | 'ahead'
  | 'velocity'
  | 'contact'
  | 'normal'
  | 'centre'
  | 'reach'
  | 'inner'
  | 'falloff'
  | 'clear'
  | 'blocked';

/** Each ink's colour, as `#rrggbb`: the lines' and the legend's (`PhysicsDebugLegend`). */
export const DEBUG_INKS: Record<DebugInk, string> = {
  path: '#38bdf8',
  ahead: '#e2e8f0',
  velocity: '#facc15',
  contact: '#f43f5e',
  normal: '#fb7185',
  centre: '#ffffff',
  reach: '#d946ef',
  inner: '#fb923c',
  falloff: '#f0abfc',
  clear: '#22c55e',
  blocked: '#ef4444',
};

/**
 * The colours Rapier (0.21) draws colliders in, for the legend: it picks them itself. Dark, a
 * fifth as bright, while a body is asleep. Each body's axes are drawn too, in dark red, green and
 * blue.
 */
export const COLLIDER_INKS = {
  level: '#cc6600',
  body: '#990033',
  mover: '#993300',
} as const;

/** A line to draw: from, to, what it shows, and how strongly (1, fading to 0). */
export interface DebugSegment {
  from: Vec3;
  to: Vec3;
  ink: DebugInk;
  strength: number;
}

/** Where a grenade has been. */
export interface FlownPath {
  /** The grenade's id. */
  id: number;
  points: readonly Vec3[];
  /** Seconds of game time since its grenade went; `null` while it flies. */
  gone: number | null;
}

/** Where a body touched something, as the world told it. */
export interface ContactMark {
  at: Vec3;
  /** A unit vector from the body into what it touched. */
  normal: Vec3;
  /** Seconds of game time since. */
  age: number;
}

/** What the debug view remembers between frames: the paths flown and the contacts. */
export interface PhysicsDebugState {
  paths: readonly FlownPath[];
  contacts: readonly ContactMark[];
}

export const NO_PHYSICS_DEBUG: PhysicsDebugState = { paths: [], contacts: [] };

export interface TrackPathsParams {
  /** The grenades where they are drawn now. */
  grenades: readonly Grenade[];
  /** Game time since the last frame. */
  dt: number;
}

/**
 * The paths a frame on: a point added for each grenade gone `pathSpacing` on (the oldest let go
 * past `pathPoints`), a path whose grenade is gone kept `PHYSICS_DEBUG.path` seconds.
 */
export function trackPaths(
  paths: readonly FlownPath[],
  { grenades, dt }: TrackPathsParams,
): FlownPath[] {
  const byId = new Map(paths.map((path) => [path.id, path]));
  const flying = new Set(grenades.map(({ id }) => id));

  const kept = paths.flatMap((path): FlownPath[] => {
    if (flying.has(path.id)) {
      return [];
    }
    const gone = path.gone === null ? 0 : path.gone + dt;

    return gone < PHYSICS_DEBUG.path ? [{ ...path, gone }] : [];
  });

  const flown = grenades.map(({ id, position }): FlownPath => {
    const path = byId.get(id);
    if (!path || path.gone !== null) {
      return { id, points: [position], gone: null };
    }
    const last = path.points[path.points.length - 1];
    if (length(sub(position, last)) < PHYSICS_DEBUG.pathSpacing) {
      return path;
    }

    return { id, points: [...path.points, position].slice(-PHYSICS_DEBUG.pathPoints), gone: null };
  });

  return [...flown, ...kept];
}

export interface MarkContactsParams {
  /** What touched since the last frame. */
  touches: readonly Touch[];
  /** Game time since the last frame. */
  dt: number;
}

/** The contacts a frame on: the old ones older (gone past `PHYSICS_DEBUG.contact`), the new ones at 0. */
export function markContacts(
  contacts: readonly ContactMark[],
  { touches, dt }: MarkContactsParams,
): ContactMark[] {
  return [
    ...contacts
      .map((mark) => ({ ...mark, age: mark.age + dt }))
      .filter(({ age }) => age < PHYSICS_DEBUG.contact),
    ...touches.map(({ at, normal }) => ({ at, normal, age: 0 })),
  ];
}

export interface GrenadesAtParams {
  /** As the last step left them. */
  now: readonly Grenade[];
  /** As that step began. */
  before: readonly Grenade[];
  /** How far the frame is from `before` (0) to `now` (1). */
  alpha: number;
}

/** The grenades where the frame draws them: between the last two steps, as their view does. */
export function grenadesAt({ now, before, alpha }: GrenadesAtParams): Grenade[] {
  const was = new Map(before.map((grenade) => [grenade.id, grenade]));

  return now.map((grenade) => {
    const then = was.get(grenade.id);

    return then ? { ...grenade, position: lerp(then.position, grenade.position, alpha) } : grenade;
  });
}

/** An arrow from `from` to `to`: its shaft and the two sides of its head. */
function arrow(from: Vec3, to: Vec3): Vec3[][] {
  const along = sub(to, from);
  const size = length(along);
  const ahead = unit(along);
  if (!ahead) {
    return [];
  }
  const side = unit(cross(ahead, { x: 0, y: 1, z: 0 })) ?? { x: 1, y: 0, z: 0 };
  const head = Math.min(0.15, size * 0.3);
  const back = add(to, ahead, -head);

  return [
    [from, to],
    [to, add(back, side, head * 0.5)],
    [to, add(back, side, -head * 0.5)],
  ];
}

/** A circle round `centre`, `radius` across, in the plane of `u` and `v` (unit and square). */
function circle(centre: Vec3, radius: number, axes: readonly [Vec3, Vec3]): Vec3[][] {
  const [u, v] = axes;
  const point = (k: number) => {
    const angle = (k / PHYSICS_DEBUG.circle) * Math.PI * 2;

    return add(add(centre, u, Math.cos(angle) * radius), v, Math.sin(angle) * radius);
  };

  return Array.from({ length: PHYSICS_DEBUG.circle }, (_, k) => [point(k), point(k + 1)]);
}

const X: Vec3 = { x: 1, y: 0, z: 0 };
const Y: Vec3 = { x: 0, y: 1, z: 0 };
const Z: Vec3 = { x: 0, y: 0, z: 1 };

/** Three lines through `centre`, one along each axis, `reach` each way. */
function crossAt(centre: Vec3, reach: number): Vec3[][] {
  return [X, Y, Z].map((axis) => [add(centre, axis, -reach), add(centre, axis, reach)]);
}

/** The pairs of points as segments of one ink. */
function inked(pairs: readonly Vec3[][], ink: DebugInk, strength: number): DebugSegment[] {
  return pairs.map(([from, to]) => ({ from, to, ink, strength }));
}

/**
 * How far from its centre a blast still takes `share` of its damage, along its curve from its
 * inner radius (`blastShare` the other way round): none when its damage never falls that low
 * (`edgeDamage` at or over it, or an inner radius out to its radius).
 */
export function radiusAtShare(share: number, blast: BlastTuning): number | null {
  const { blastRadius, innerRadius = 0, falloff = 'linear', edgeDamage } = blast;

  if (edgeDamage >= share || innerRadius >= blastRadius) {
    return null;
  }
  const fallen = (1 - share) / (1 - edgeDamage);
  const out = falloff === 'quadratic' ? Math.sqrt(fallen) : fallen;

  return innerRadius + (blastRadius - innerRadius) * out;
}

interface BlastRingsParams {
  at: Vec3;
  radius: number;
  /** What its weapon's blast does; `null` draws only its centre and reach. */
  blast: BlastTuning | null;
  strength: number;
}

/**
 * A blast's rings round `at`: its centre; its reach, a sphere drawn as three circles; its inner
 * radius, where it has one; and its damage falling off (`PHYSICS_DEBUG.falloff`).
 */
function blastRings({ at, radius, blast, strength }: BlastRingsParams): DebugSegment[] {
  const falloff = blast
    ? PHYSICS_DEBUG.falloff.flatMap((share) => {
        const ring = radiusAtShare(share, blast);

        return ring === null ? [] : circle(at, ring, [X, Z]);
      })
    : [];

  const inner = blast?.innerRadius ? circle(at, blast.innerRadius, [X, Z]) : [];

  return [
    ...inked(crossAt(at, PHYSICS_DEBUG.cross), 'centre', strength),
    ...inked(
      [circle(at, radius, [X, Z]), circle(at, radius, [X, Y]), circle(at, radius, [Z, Y])].flat(),
      'reach',
      strength,
    ),
    ...inked(inner, 'inner', strength),
    ...inked(falloff, 'falloff', strength),
  ];
}

export interface PlantedSegmentsParams {
  /** The charge where the frame draws it (`plantedBetween`). */
  charge: PlantedCharge;
  blast: BlastTuning | null;
}

/** The rings a planted charge's blast would have from where it is: faint until it is armed. */
export function plantedSegments({ charge, blast }: PlantedSegmentsParams): DebugSegment[] {
  return blast
    ? blastRings({
        at: add(charge.position, charge.normal, PLANT.proud),
        radius: blast.blastRadius,
        blast,
        strength: PHYSICS_DEBUG.planted[charge.phase === 'armed' ? 'armed' : 'waiting'],
      })
    : [];
}

export interface BlastSegmentsParams {
  explosion: Explosion;
  /** What its weapon's blast does; `null` draws only its centre and reach. */
  blast: BlastTuning | null;
  blocks: readonly Box[];
}

/**
 * A blast as the debug view draws it: its centre; its reach, a sphere drawn as three circles; its
 * inner radius, where it has one, a ring it takes its full damage out to; its damage falling off, rings on the level of its centre at each of `PHYSICS_DEBUG.falloff`; and
 * the lines it saw everyone in reach along, as `exposureOf` drew them, clear or blocked. Fading
 * as it ages, gone with it.
 */
export function blastSegments({ explosion, blast, blocks }: BlastSegmentsParams): DebugSegment[] {
  const { at, radius, age, among } = explosion;
  const strength = Math.max(0, 1 - age / EXPLOSION.shown);

  const sight = among
    .filter((box) => length(sub(nearestIn(box, at), at)) <= radius)
    .flatMap((box) =>
      sightLinesOf({ at, box, blocks }).map(({ from, to, clear }): DebugSegment => ({
        from,
        to,
        ink: clear ? 'clear' : 'blocked',
        strength,
      })),
    );

  return [...blastRings({ at, radius, blast, strength }), ...sight];
}

export interface DebugSegmentsParams {
  debug: PhysicsDebugState;
  /** The grenades where the frame draws them (`grenadesAt`). */
  grenades: readonly Grenade[];
  explosions: readonly Explosion[];
  /** The charges planted, where the frame draws them (`plantedBetween`): none, unless given. */
  planted?: readonly PlantedCharge[];
  /** The level's blocks: what the arcs ahead and the sight lines meet. */
  blocks: readonly Box[];
  /** What pulls a weapon's grenades down, metres a second². */
  gravityOf(weapon: string): number;
  /** What a weapon's blast does; `null` for one with none. */
  blastOf(weapon: string): BlastTuning | null;
}

/** Everything the debug view draws but the colliders, as segments. */
export function debugSegments({
  debug,
  grenades,
  explosions,
  planted = [],
  blocks,
  gravityOf,
  blastOf,
}: DebugSegmentsParams): DebugSegment[] {
  const paths = debug.paths.flatMap(({ points, gone }) => {
    const strength = gone === null ? 1 : 1 - gone / PHYSICS_DEBUG.path;

    return points
      .slice(1)
      .map((to, k): DebugSegment => ({ from: points[k], to, ink: 'path', strength }));
  });

  const moving = grenades.filter(
    ({ velocity, asleep }) => !asleep && length(velocity) >= PHYSICS_DEBUG.moving,
  );
  const ahead = moving.flatMap(({ position, velocity, weapon }) => {
    const points = arcAhead({
      from: position,
      velocity,
      gravity: gravityOf(weapon),
      blocks,
      seconds: PHYSICS_DEBUG.ahead,
    });

    return inked(
      points.slice(1).map((to, k) => [points[k], to]),
      'ahead',
      0.6,
    );
  });
  const arrows = moving.flatMap(({ position, velocity }) =>
    inked(arrow(position, add(position, scale(velocity, PHYSICS_DEBUG.arrow))), 'velocity', 1),
  );

  const contacts = debug.contacts.flatMap(({ at, normal, age }) => {
    const strength = 1 - age / PHYSICS_DEBUG.contact;

    return [
      ...inked(crossAt(at, PHYSICS_DEBUG.mark), 'contact', strength),
      // Out of what it touched: the surface's own normal, seen from the body's side.
      ...inked([[at, add(at, normal, -PHYSICS_DEBUG.mark * 2)]], 'normal', strength),
    ];
  });

  const blasts = explosions.flatMap((explosion) =>
    blastSegments({ explosion, blast: blastOf(explosion.weapon), blocks }),
  );

  const charges = planted.flatMap((charge) =>
    plantedSegments({ charge, blast: blastOf(charge.weapon) }),
  );

  return [...paths, ...ahead, ...arrows, ...contacts, ...blasts, ...charges];
}
