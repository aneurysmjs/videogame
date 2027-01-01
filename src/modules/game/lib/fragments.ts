import type { Heft, Shove } from '@/modules/game/lib/explosions';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import { MOVEMENT } from '@/modules/game/lib/physics';
import {
  add,
  capped,
  cross,
  dot,
  length,
  type Quat,
  rotate,
  scale,
  sub,
} from '@/modules/game/lib/vec3';

/**
 * The pieces a cut leaves, as rigid bodies: plain data plus pure functions, like the rest of the
 * game's physics, and against the same level (its blocks, its floor, its edge). No three.js: the
 * engine cuts the meshes (`engine/fragments.ts`), hands each piece's shape over, steps this at the
 * fixed physics rate and draws every piece where its body is.
 *
 * A piece falls, turns, bounces and slides, on the level and on other pieces, and once it has lain
 * still for a moment it is left alone (asleep) until something disturbs it.
 *
 * - **What touches** is the piece's own surface: points taken from its mesh. Against the level
 *   that is exact for the floor and for the faces of blocks.
 * - **What is touched**, piece against piece, is the other's `cell`: the box round it, trimmed by
 *   every cut that made it. Two halves of one cut meet exactly along the cut, so a top half sits
 *   on, or slides down, the half under it.
 * - **Every point that presses is a contact**, and the contacts are settled together, a few
 *   rounds each step (sequential impulses): none may keep closing, each may bounce once, and
 *   friction holds as hard as the contact is pressed. That is what lets a piece lie flat on four
 *   corners without rocking, and tip over when it lands on one.
 */

/** Half of space, in a piece's own frame: the piece is where `normal · p ≤ offset`. */
export interface HalfSpace {
  normal: Vec3;
  offset: number;
}

/** A piece as a solid, in its own frame, whose origin is its centre of mass. */
/**
 * A symmetric 3 × 3 matrix by its six numbers: a moment of inertia, or one over it, in a solid's
 * own frame.
 */
export interface Inertia {
  xx: number;
  yy: number;
  zz: number;
  xy: number;
  yz: number;
  zx: number;
}

export interface SolidShape {
  /** Points on its surface, flat: x, y, z, x, y, z… */
  points: readonly number[];
  /** The box round those points. */
  min: Vec3;
  max: Vec3;
  volume: number;
  /**
   * Its moment of inertia about its centre, for a density of 1, as its mesh has it (R8): so a
   * long, bent piece turns about the axes it really has. Without it, it turns as a box of its
   * size would.
   */
  inertia?: Inertia;
}

export interface FragmentShape extends SolidShape {
  /** The cuts that made it: the flat faces its box knows nothing of. */
  cuts: readonly HalfSpace[];
}

/**
 * A push a piece gives itself for a while: what was left of a rocket's motor. It pushes along a
 * line of the piece's own, so it turns as the piece tumbles.
 */
export interface Thrust {
  /** A unit vector, in the piece's own frame. */
  along: Vec3;
  /** Metres a second, each second. */
  acceleration: number;
  /** Seconds it burns, from the cut. */
  for: number;
}

/** A piece to add: where it is, how it moves and what it is like. */
export interface FragmentSpec {
  /** Its centre of mass. */
  position: Vec3;
  orientation: Quat;
  velocity: Vec3;
  /** Radians per second about each world axis. */
  spin: Vec3;
  shape: FragmentShape;
  /** A crumb of a cut, too small to keep: it burns away as it comes, shrinking from the start. */
  burning?: boolean;
  /** Pushing itself on, for a while. */
  thrust?: Thrust;
  /** The triangles it is drawn with (`CutPiece.triangles`): none, nothing to count. */
  triangles?: number;
}

export interface Fragment extends Omit<FragmentSpec, 'burning'> {
  id: number;
  mass: number;
  /** One over its moment of inertia, in its own frame. */
  invInertia: Inertia;
  /** Nothing of it is further than this from its centre. */
  radius: number;
  /** The fastest it may go: `maxSpeed`, or as fast as it was born, when that is faster. */
  topSpeed: number;
  /** Seconds since the cut that made it. */
  age: number;
  /** Seconds it has lain still. */
  still: number;
  /** Lying still: not simulated until something hits it or what it lies on goes. */
  asleep: boolean;
}

export interface Fragments {
  bodies: readonly Fragment[];
  nextId: number;
}

export const NO_FRAGMENTS: Fragments = { bodies: [], nextId: 1 };

/** A piece knocked into something hard enough to be heard (R6). */
export interface Knock {
  /** Where, in the world. */
  at: Vec3;
  /** How fast it came in, metres a second: `FRAGMENTS.knockSpeed` at least. */
  speed: number;
  /** The mass of the lighter piece in it (the piece's own, against the level). */
  mass: number;
}

/** The pieces after a step, and the knocks heard in it: the hardest of each piece on the level,
 * and of each two pieces against each other. */
export interface FragmentsStepped {
  fragments: Fragments;
  knocks: Knock[];
}

/**
 * What the pieces of the laser's cuts may cost (phase 6 of the slicer's plan: the phone budget),
 * as the rules hold them to it. The same on every device, so a game plays out the same on a phone
 * and a computer. What drawing them may take is the asset budgets' (`PIECE_DRAW_CALLS`,
 * `lib/budgets.ts`).
 */
export interface PieceBudget {
  /**
   * Triangles held in the pieces not yet going, together: past it, the oldest go early, as past
   * `FRAGMENTS.limit` pieces (`addFragments`).
   */
  triangles: number;
  /** Cuts made in one step: the rest wait for the next steps, in turn (`sweepLaser`). */
  cutsAStep: number;
}

export const PIECE_BUDGET: PieceBudget = {
  triangles: 150_000,
  cutsAStep: 1,
};

export const FRAGMENTS = {
  /** The same pull as on the player. */
  gravity: MOVEMENT.gravity,
  /** How much of its speed into a surface a piece keeps on the way back out. */
  bounce: 0.3,
  /** Slower than this into a surface, a piece doesn't bounce at all: that is what lets it rest. */
  bounceSpeed: 1.2,
  /** Grip on the level. */
  friction: 0.6,
  /** Grip on other pieces: little, so the top of a cut slides off instead of sitting there. */
  pieceFriction: 0.15,
  /** How fast spin dies away, per second: in the air, and touching something. */
  airDrag: 0.4,
  restDrag: 5,
  /** How deep into a surface a piece may sit before it is pushed back out. */
  slop: 0.005,
  /**
   * Nothing goes faster than this, against a knock that goes wrong; a piece born faster (a
   * missile's) keeps its speed (`Fragment.topSpeed`).
   */
  maxSpeed: 20,
  maxSpin: 20,
  /** Slower than these, on something, for `settleTime`: the piece goes to sleep. */
  stillSpeed: 0.25,
  stillSpin: 0.8,
  settleTime: 0.5,
  /** A knock harder than this wakes a sleeping piece. */
  wakeSpeed: 0.8,
  /**
   * A knock harder than this (metres a second into what it hits) is heard (`Knock`): a piece
   * landing from a fall, thrown against a block or another piece. One resting, sliding or rolling
   * comes in far slower.
   */
  knockSpeed: 2,
  /** Seconds a piece lasts, the last `fadeTime` of them shrinking away. */
  lifetime: 10,
  fadeTime: 0.4,
  /** The most pieces at once, not counting those going: past it, the oldest go early. */
  limit: 40,
  /**
   * A cut counts only if it leaves two pieces at least this big; a smaller lump it leaves is a
   * crumb, and burns away.
   */
  minVolume: 0.003,
  /** A piece smaller than this that a beam cannot cut in two burns away instead. */
  scrapVolume: 0.012,
  /** What a cut does to the pieces: apart, along the beam's sweep, and away down the beam. */
  partSpeed: 0.9,
  sweepSpeed: 2.5,
  shoveSpeed: 1,
  /** The most that push may set a piece turning, radians per second. */
  maxKickSpin: 5,
  /**
   * Kilograms a cubic metre of a piece weighs, a body's (water's): what a blast's impulse is
   * measured against (`heftOf`). Nothing else reads it: to each other, only the pieces' ratios of
   * mass matter.
   */
  density: 1000,
} as const;

/** Thinner than this, a piece is treated as this thick when working out how easily it turns. */
const MIN_THICKNESS = 0.05;
/**
 * The least speed a point is taken to have come in through a face at: about what gravity gives
 * anything in one step. It keeps a face a piece is resting on (hardly closing, hardly behind it)
 * ahead of one it is merely sliding past.
 */
const ENTRY_SPEED = 0.4;
/** A point beside a solid (in its skin, not inside it) can only rest on a face: this shallow. */
const REST_DEPTH = 0.02;
/** Rounds of settling the contacts each step. */
const ROUNDS = 6;
/** The most parts a step is split into while a piece goes fast (`subStepsOf`). */
const MAX_SUB_STEPS = 8;
/** How much of what is left of an overlap is pushed out each step: gently, or pieces hop. */
const EASE_OUT = 0.5;
/**
 * How far outside a piece's box a point still counts as over it. Two halves of one cut share
 * the rim of the cut exactly, so the points of one lie on the very edge of the other's box.
 */
const SKIN = 0.01;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** One over a symmetric matrix, or `null` for one that is not a moment of inertia. */
function inverseOf({ xx, yy, zz, xy, yz, zx }: Inertia): Inertia | null {
  const cxx = yy * zz - yz * yz;
  const cyy = xx * zz - zx * zx;
  const czz = xx * yy - xy * xy;
  const cxy = yz * zx - xy * zz;
  const cyz = xy * zx - xx * yz;
  const czx = xy * yz - yy * zx;
  const determinant = xx * cxx + xy * cxy + zx * czx;

  // Every way it turns must take some doing: its leading minors all above 0.
  if (!(xx > 0 && czz > 0 && determinant > 0) || !Number.isFinite(determinant)) {
    return null;
  }

  return {
    xx: cxx / determinant,
    yy: cyy / determinant,
    zz: czz / determinant,
    xy: cxy / determinant,
    yz: cyz / determinant,
    zx: czx / determinant,
  };
}

/** A symmetric matrix times `vector`. */
function timesInertia(m: Inertia, { x, y, z }: Vec3): Vec3 {
  return {
    x: m.xx * x + m.xy * y + m.zx * z,
    y: m.xy * x + m.yy * y + m.yz * z,
    z: m.zx * x + m.yz * y + m.zz * z,
  };
}

/**
 * How easily a solid turns, in its own frame: as its mesh says (R8), at its mass, never as easily
 * as something thinner than `MIN_THICKNESS` would; or, without that, as a box of its size would.
 */
function invInertiaOf(shape: SolidShape, mass: number): Inertia {
  if (shape.inertia && shape.volume > 0) {
    const per = mass / shape.volume;
    const floor = (mass * MIN_THICKNESS * MIN_THICKNESS) / 6;
    const { xx, yy, zz, xy, yz, zx } = shape.inertia;
    const inverse = inverseOf({
      xx: xx * per + floor,
      yy: yy * per + floor,
      zz: zz * per + floor,
      xy: xy * per,
      yz: yz * per,
      zx: zx * per,
    });

    if (inverse) {
      return inverse;
    }
  }

  const width = Math.max(MIN_THICKNESS, shape.max.x - shape.min.x);
  const height = Math.max(MIN_THICKNESS, shape.max.y - shape.min.y);
  const depth = Math.max(MIN_THICKNESS, shape.max.z - shape.min.z);

  return {
    xx: 12 / (mass * (height * height + depth * depth)),
    yy: 12 / (mass * (width * width + depth * depth)),
    zz: 12 / (mass * (width * width + height * height)),
    xy: 0,
    yz: 0,
    zx: 0,
  };
}

/** A solid's mass: its volume, at a density of 1 (only the ratios between pieces matter). */
function massOf(shape: SolidShape): number {
  return Math.max(shape.volume, FRAGMENTS.minVolume);
}

function createFragment(id: number, { burning = false, ...spec }: FragmentSpec): Fragment {
  const { points } = spec.shape;
  const mass = massOf(spec.shape);
  let reach = 0;

  for (let i = 0; i < points.length; i += 3) {
    reach = Math.max(reach, Math.hypot(points[i], points[i + 1], points[i + 2]));
  }

  return {
    ...spec,
    id,
    mass,
    invInertia: invInertiaOf(spec.shape, mass),
    radius: reach,
    // A thrust takes it past its speed at birth: as far as it can push it.
    topSpeed: Math.max(
      FRAGMENTS.maxSpeed,
      length(spec.velocity) + (spec.thrust ? spec.thrust.acceleration * spec.thrust.for : 0),
    ),
    age: burning ? FRAGMENTS.lifetime - FRAGMENTS.fadeTime : 0,
    still: 0,
    asleep: false,
  };
}

function touching(a: Fragment, b: Fragment): boolean {
  const reach = a.radius + b.radius;
  const dx = a.position.x - b.position.x;
  const dy = a.position.y - b.position.y;
  const dz = a.position.z - b.position.z;

  return dx * dx + dy * dy + dz * dz < reach * reach;
}

function woken(fragment: Fragment): Fragment {
  return fragment.asleep ? { ...fragment, asleep: false, still: 0 } : fragment;
}

export interface FragmentsAdded {
  state: Fragments;
  ids: number[];
}

/**
 * Add pieces. Returns their ids, in the order given. Past `limit` pieces (not counting those
 * already going), or past `PIECE_BUDGET.triangles` held in them, the oldest ones start to fade
 * now, so a long fight never piles up more than the game can carry; and if a cut alone leaves
 * more than that, its smallest pieces go at once.
 */
export function addFragments(state: Fragments, specs: readonly FragmentSpec[]): FragmentsAdded {
  const born = specs.map((spec, index) => createFragment(state.nextId + index, spec));
  const fading = FRAGMENTS.lifetime - FRAGMENTS.fadeTime;
  const held = [...state.bodies, ...born].filter(lasting);
  let count = held.length;
  let triangles = held.reduce((sum, body) => sum + (body.triangles ?? 0), 0);
  const going = new Set<number>();
  const staying = state.bodies.filter(lasting).sort((a, b) => b.age - a.age);
  const coming = born.filter(lasting).sort((a, b) => a.shape.volume - b.shape.volume);

  for (const body of [...staying, ...coming]) {
    if (count <= FRAGMENTS.limit && triangles <= PIECE_BUDGET.triangles) {
      break;
    }
    going.add(body.id);
    count -= 1;
    triangles -= body.triangles ?? 0;
  }
  const goes = (body: Fragment) => (going.has(body.id) ? { ...body, age: fading } : body);

  return {
    state: {
      bodies: [...state.bodies.map(goes), ...born.map(goes)],
      nextId: state.nextId + born.length,
    },
    ids: born.map((fragment) => fragment.id),
  };
}

/** Take a piece away (it was cut again). Pieces asleep against it wake: it may have held them up. */
export function removeFragment(state: Fragments, id: number): Fragments {
  const gone = state.bodies.find((body) => body.id === id);

  if (!gone) {
    return state;
  }

  return {
    ...state,
    bodies: state.bodies
      .filter((body) => body !== gone)
      .map((body) => (touching(body, gone) ? woken(body) : body)),
  };
}

/**
 * Burn a piece away: it starts to shrink now, and is gone `fadeTime` later. For a piece too small
 * to cut again, which would otherwise shield whatever is behind it from the beam.
 */
export function burnFragment(state: Fragments, id: number): Fragments {
  const fading = FRAGMENTS.lifetime - FRAGMENTS.fadeTime;

  if (!state.bodies.some((body) => body.id === id && body.age < fading)) {
    return state;
  }

  return {
    ...state,
    bodies: state.bodies.map((body) => (body.id === id ? { ...body, age: fading } : body)),
  };
}

/** A piece as a blast sees it: where its middle is, and what it weighs (`FRAGMENTS.density`). */
export function heftOf({ id, position, mass }: Fragment): Heft {
  return { id, at: position, mass: mass * FRAGMENTS.density };
}

/**
 * The pieces after a blast's pushes (`blastShoves`, over `heftOf` each): each pushed goes as much
 * faster as its impulse over its weight, and is woken.
 */
export function shoveFragments(state: Fragments, shoves: readonly Shove[]): Fragments {
  if (shoves.length === 0) {
    return state;
  }

  const byId = new Map(shoves.map(({ id, impulse }) => [id, impulse]));
  const bodies = state.bodies.map((body) => {
    const impulse = byId.get(body.id);

    return impulse
      ? {
          ...woken(body),
          velocity: add(body.velocity, impulse, 1 / (body.mass * FRAGMENTS.density)),
        }
      : body;
  });

  return { ...state, bodies };
}

/** Not going yet: younger than when a piece starts to fade (a crumb is born going). */
export function lasting(fragment: Fragment): boolean {
  return fragment.age < FRAGMENTS.lifetime - FRAGMENTS.fadeTime;
}

/** How much of the piece is left to see: 1, then down to 0 over the last `fadeTime` of its life. */
export function fadeOf(fragment: Fragment): number {
  return clamp((FRAGMENTS.lifetime - fragment.age) / FRAGMENTS.fadeTime, 0, 1);
}

/** The solid being cut: where its frame is in the world, how it moves, and the cuts it carries. */
export interface CutSolid {
  position: Vec3;
  orientation: Quat;
  velocity: Vec3;
  /** About `position`. */
  spin: Vec3;
  cuts: readonly HalfSpace[];
}

/** The cut, in the solid's frame: see `Cut` in `lib/laser.ts`. */
export interface CutPlane {
  point: Vec3;
  normal: Vec3;
  direction: Vec3;
  sweep: Vec3;
}

/** A piece a cut leaves, in the solid's frame. */
export interface CutPiece {
  /**
   * Which side of the plane it is on: 1 is the side the normal points to; 0 is both, held
   * together by a face of the plane the cut did not go through.
   */
  side: 1 | 0 | -1;
  /** Its centre of mass. */
  center: Vec3;
  /** Its shape, about that centre. */
  shape: SolidShape;
  /** Smaller than a piece may be (`minVolume`): it burns away as it comes. */
  crumb?: boolean;
  /** The triangles it is drawn with, which count against `PIECE_BUDGET.triangles`. */
  triangles?: number;
}

/**
 * The bodies a cut leaves, ready to add. Each piece keeps going as the solid was (its velocity,
 * and the speed its spin gave that part of it), carries the solid's cuts plus the new one, and
 * gets a small push from the cut itself: away from the plane, along the beam's sweep and down
 * the beam. The push lands where the beam was, so it sets the piece turning as well. A piece on
 * both sides of the plane gets no new face and is not pushed apart; a crumb burns away.
 */
export function bodiesAfterCut(
  solid: CutSolid,
  cut: CutPlane,
  pieces: readonly CutPiece[],
): FragmentSpec[] {
  return pieces.map((piece) => {
    const arm = rotate(solid.orientation, piece.center);
    // The new flat face: this piece is on its own side of the plane.
    const faces: HalfSpace[] =
      piece.side === 0
        ? []
        : [
            {
              normal: scale(cut.normal, -piece.side),
              offset: -piece.side * dot(cut.normal, cut.point),
            },
          ];
    // Cuts are kept about the piece's own centre.
    const cuts = [...solid.cuts, ...faces].map((half) => ({
      normal: half.normal,
      offset: half.offset - dot(half.normal, piece.center),
    }));

    // The push, in the solid's frame, and the turn it gives from where it lands.
    const push = add(
      add(scale(cut.normal, piece.side * FRAGMENTS.partSpeed), cut.sweep, FRAGMENTS.sweepSpeed),
      cut.direction,
      FRAGMENTS.shoveSpeed,
    );
    const mass = massOf(piece.shape);
    const invInertia = invInertiaOf(piece.shape, mass);
    const twist = cross(sub(cut.point, piece.center), scale(push, mass));
    const turn = capped(timesInertia(invInertia, twist), FRAGMENTS.maxKickSpin);

    return {
      position: add(solid.position, arm),
      orientation: solid.orientation,
      velocity: add(add(solid.velocity, cross(solid.spin, arm)), rotate(solid.orientation, push)),
      spin: add(solid.spin, rotate(solid.orientation, turn)),
      shape: { ...piece.shape, cuts },
      ...(piece.crumb ? { burning: true } : {}),
      // None given, none written: a key left `undefined` is one JSON drops, and the state goes
      // through JSON and back unchanged.
      ...(piece.triangles === undefined ? {} : { triangles: piece.triangles }),
    };
  });
}

/**
 * A piece while a step works on it: its state in plain numbers, changed in place. Local to
 * `stepFragments`, which copies every piece in and builds new ones out, so nothing given to it is
 * ever touched.
 */
interface Body {
  source: Fragment;
  px: number;
  py: number;
  pz: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
  vx: number;
  vy: number;
  vz: number;
  wx: number;
  wy: number;
  wz: number;
  /** Its orientation as a matrix, row by row: its own frame → the world. */
  m: number[];
  asleep: boolean;
  still: number;
  /** Something touched it this step, and something held it up. */
  touched: boolean;
  held: boolean;
  /** Knocked awake this step. */
  roused: boolean;
  /** How far it has been pushed out of things this step. */
  ox: number;
  oy: number;
  oz: number;
}

/**
 * A point of body `a` pressing into something: body `b`, or the level (`null`), which never
 * moves. The unit normal points the way `a` has to go to get out.
 */
interface Contact {
  a: Body;
  b: Body | null;
  /** From each body's centre to the point. */
  rax: number;
  ray: number;
  raz: number;
  rbx: number;
  rby: number;
  rbz: number;
  nx: number;
  ny: number;
  nz: number;
  depth: number;
  friction: number;
  /** How readily the point gives way along the normal, both bodies counted. */
  yielding: number;
  /** The speed apart to leave with: a bounce, or none. */
  bounce: number;
  /** The push so far this step, along the normal and against sliding. */
  pushed: number;
  rubbed: number;
}

function setMatrix(body: Body) {
  const { qx: x, qy: y, qz: z, qw: w, m } = body;

  m[0] = 1 - 2 * (y * y + z * z);
  m[1] = 2 * (x * y - w * z);
  m[2] = 2 * (x * z + w * y);
  m[3] = 2 * (x * y + w * z);
  m[4] = 1 - 2 * (x * x + z * z);
  m[5] = 2 * (y * z - w * x);
  m[6] = 2 * (x * z - w * y);
  m[7] = 2 * (y * z + w * x);
  m[8] = 1 - 2 * (x * x + y * y);
}

function toBody(source: Fragment): Body {
  const { position: p, orientation: q, velocity: v, spin: w } = source;
  const body: Body = {
    source,
    px: p.x,
    py: p.y,
    pz: p.z,
    qx: q.x,
    qy: q.y,
    qz: q.z,
    qw: q.w,
    vx: v.x,
    vy: v.y,
    vz: v.z,
    wx: w.x,
    wy: w.y,
    wz: w.z,
    m: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    asleep: source.asleep,
    still: source.still,
    touched: false,
    held: false,
    roused: false,
    ox: 0,
    oy: 0,
    oz: 0,
  };
  setMatrix(body);

  return body;
}

/** Move and turn for `dt`, at the speed and spin the contacts have left it. */
function move(body: Body, dt: number) {
  body.px += body.vx * dt + body.ox;
  body.py += body.vy * dt + body.oy;
  body.pz += body.vz * dt + body.oz;

  const half = dt / 2;
  const { qx, qy, qz, qw, wx, wy, wz } = body;
  const x = qx + half * (wx * qw + wy * qz - wz * qy);
  const y = qy + half * (wy * qw + wz * qx - wx * qz);
  const z = qz + half * (wz * qw + wx * qy - wy * qx);
  const w = qw - half * (wx * qx + wy * qy + wz * qz);
  const size = Math.hypot(x, y, z, w);
  body.qx = x / size;
  body.qy = y / size;
  body.qz = z / size;
  body.qw = w / size;
}

/** What a turning force does to the body's spin, given how easily it turns. */
function turnFrom(body: Body, { x: tx, y: ty, z: tz }: Vec3): [number, number, number] {
  const { m } = body;
  const inv = body.source.invInertia;
  // Into its own frame, where its inertia is known, and back out.
  const ox = m[0] * tx + m[3] * ty + m[6] * tz;
  const oy = m[1] * tx + m[4] * ty + m[7] * tz;
  const oz = m[2] * tx + m[5] * ty + m[8] * tz;
  const lx = inv.xx * ox + inv.xy * oy + inv.zx * oz;
  const ly = inv.xy * ox + inv.yy * oy + inv.yz * oz;
  const lz = inv.zx * ox + inv.yz * oy + inv.zz * oz;

  return [
    m[0] * lx + m[1] * ly + m[2] * lz,
    m[3] * lx + m[4] * ly + m[5] * lz,
    m[6] * lx + m[7] * ly + m[8] * lz,
  ];
}

/** A sudden push `impulse` at `arm` from the body's centre. */
function applyImpulse(body: Body, impulse: Vec3, arm: Vec3) {
  const { x: jx, y: jy, z: jz } = impulse;
  const { x: rx, y: ry, z: rz } = arm;
  const invMass = 1 / body.source.mass;
  body.vx += jx * invMass;
  body.vy += jy * invMass;
  body.vz += jz * invMass;

  const [ax, ay, az] = turnFrom(body, {
    x: ry * jz - rz * jy,
    y: rz * jx - rx * jz,
    z: rx * jy - ry * jx,
  });
  body.wx += ax;
  body.wy += ay;
  body.wz += az;
}

/**
 * How readily a push along the unit `along` at `arm` from the body's centre moves that point:
 * the body's mass and its turning, both counted.
 */
function give(body: Body, arm: Vec3, along: Vec3): number {
  const { x: rx, y: ry, z: rz } = arm;
  const { x: nx, y: ny, z: nz } = along;
  const [ax, ay, az] = turnFrom(body, {
    x: ry * nz - rz * ny,
    y: rz * nx - rx * nz,
    z: rx * ny - ry * nx,
  });

  return (
    1 / body.source.mass +
    (ay * rz - az * ry) * nx +
    (az * rx - ax * rz) * ny +
    (ax * ry - ay * rx) * nz
  );
}

/** How fast body `a`'s point is moving against `b`'s at a contact. */
function closing(contact: Contact): [number, number, number] {
  const { a, b, rax, ray, raz, rbx, rby, rbz } = contact;
  let ux = a.vx + a.wy * raz - a.wz * ray;
  let uy = a.vy + a.wz * rax - a.wx * raz;
  let uz = a.vz + a.wx * ray - a.wy * rax;

  if (b) {
    ux -= b.vx + b.wy * rbz - b.wz * rby;
    uy -= b.vy + b.wz * rbx - b.wx * rbz;
    uz -= b.vz + b.wx * rby - b.wy * rbx;
  }

  return [ux, uy, uz];
}

/** The bodies of a contact that can move: a piece asleep stays put, like the level. */
function movers(contact: Contact): [Body | null, Body | null] {
  const { a, b } = contact;

  return [a.asleep ? null : a, b && !b.asleep ? b : null];
}

function rouse(body: Body) {
  if (body.asleep) {
    body.asleep = false;
    body.still = 0;
    body.roused = true;
  }
}

/** The knocks of a step so far: the hardest of each piece on the level, and of each two pieces. */
type KnocksHeard = Map<string, Knock>;

/** A contact that came in at `speed`, kept if it is the hardest of its piece, or its two pieces. */
function hearKnock(contact: Contact, speed: number, knocks: KnocksHeard) {
  const { a, b } = contact;
  const key = b
    ? `${Math.min(a.source.id, b.source.id)}:${Math.max(a.source.id, b.source.id)}`
    : `${a.source.id}`;
  const known = knocks.get(key);

  if (!known || speed > known.speed) {
    knocks.set(key, {
      at: { x: a.px + contact.rax, y: a.py + contact.ray, z: a.pz + contact.raz },
      speed,
      mass: b ? Math.min(a.source.mass, b.source.mass) : a.source.mass,
    });
  }
}

/**
 * Get a contact ready: a hard enough knock wakes whoever is asleep, and is heard; the contact
 * notes how readily its point gives way and whether it should bounce, from how fast the bodies
 * came in.
 */
function prepare(contact: Contact, knocks: KnocksHeard) {
  const { a, b, nx, ny, nz } = contact;
  const [ux, uy, uz] = closing(contact);
  const into = ux * nx + uy * ny + uz * nz;

  if (into < -FRAGMENTS.knockSpeed) {
    hearKnock(contact, -into, knocks);
  }
  if (into < -FRAGMENTS.wakeSpeed) {
    rouse(a);
    if (b) {
      rouse(b);
    }
  }

  const [first, second] = movers(contact);
  const normal = { x: nx, y: ny, z: nz };
  contact.yielding =
    (first ? give(first, { x: contact.rax, y: contact.ray, z: contact.raz }, normal) : 0) +
    (second ? give(second, { x: contact.rbx, y: contact.rby, z: contact.rbz }, normal) : 0);
  contact.bounce = into < -FRAGMENTS.bounceSpeed ? -into * FRAGMENTS.bounce : 0;

  if (first || second) {
    a.touched = true;
    a.held ||= ny > 0.5;
    if (b) {
      b.touched = true;
      b.held ||= ny < -0.5;
    }
  }
}

/**
 * One round on one contact: push just enough that the bodies stop closing there (or part at the
 * bounce), never pulling them together, and rub against any sliding, no harder than the grip
 * allows for how hard the contact is pressed.
 */
function settleContact(contact: Contact) {
  const [first, second] = movers(contact);

  if (!first && !second) {
    return;
  }

  const { nx, ny, nz, rax, ray, raz, rbx, rby, rbz } = contact;
  const armA = { x: rax, y: ray, z: raz };
  const armB = { x: rbx, y: rby, z: rbz };
  let [ux, uy, uz] = closing(contact);
  const into = ux * nx + uy * ny + uz * nz;
  const pushed = Math.max(0, contact.pushed + (contact.bounce - into) / contact.yielding);
  const more = pushed - contact.pushed;
  contact.pushed = pushed;

  if (more !== 0) {
    if (first) {
      applyImpulse(first, { x: nx * more, y: ny * more, z: nz * more }, armA);
    }
    if (second) {
      applyImpulse(second, { x: -nx * more, y: -ny * more, z: -nz * more }, armB);
    }
  }

  [ux, uy, uz] = closing(contact);
  const along = ux * nx + uy * ny + uz * nz;
  let tx = ux - nx * along;
  let ty = uy - ny * along;
  let tz = uz - nz * along;
  const sliding = Math.hypot(tx, ty, tz);
  const grip = contact.friction * contact.pushed - contact.rubbed;

  if (sliding < 1e-6 || grip <= 0) {
    return;
  }

  tx /= sliding;
  ty /= sliding;
  tz /= sliding;
  const slide = { x: tx, y: ty, z: tz };
  const slip = (first ? give(first, armA, slide) : 0) + (second ? give(second, armB, slide) : 0);
  const rub = Math.min(sliding / slip, grip);
  contact.rubbed += rub;

  if (first) {
    applyImpulse(first, { x: -tx * rub, y: -ty * rub, z: -tz * rub }, armA);
  }
  if (second) {
    applyImpulse(second, { x: tx * rub, y: ty * rub, z: tz * rub }, armB);
  }
}

/**
 * Ease the bodies of a contact out of each other: part of what is left of the overlap, counting
 * what other contacts have already moved them this step. The lighter body moves more; the level
 * and sleeping pieces not at all.
 */
function easeOut(contact: Contact) {
  const [first, second] = movers(contact);

  if (!first && !second) {
    return;
  }

  const { a, b, nx, ny, nz } = contact;
  const apart =
    (a.ox - (b ? b.ox : 0)) * nx + (a.oy - (b ? b.oy : 0)) * ny + (a.oz - (b ? b.oz : 0)) * nz;
  const left = (contact.depth - FRAGMENTS.slop) * EASE_OUT - apart;

  if (left <= 0) {
    return;
  }

  const firstShare = first ? 1 / first.source.mass : 0;
  const secondShare = second ? 1 / second.source.mass : 0;

  if (first) {
    const by = (left * firstShare) / (firstShare + secondShare);
    first.ox += nx * by;
    first.oy += ny * by;
    first.oz += nz * by;
  }
  if (second) {
    const by = (left * secondShare) / (firstShare + secondShare);
    second.ox -= nx * by;
    second.oy -= ny * by;
    second.oz -= nz * by;
  }
}

/** The six ways out of a box: +x, -x, +y, -y, +z, -z. */
const FACES = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;

/**
 * Which face of a solid a point of body `a` inside it presses on, or -1 for none. For each face:
 * `depths[i]` is how far the point is behind it, `speeds[i]` how fast the point is closing on it,
 * and `clear[i]` how far `a`'s centre is in front of it, as seen from the point.
 *
 * A piece presses on a face from outside it, so only faces with `a`'s centre in front of them
 * count: that rules out the side of a box a piece is merely lying over the edge of, or sliding
 * past. Of those, the point came in through the one it would reach soonest going backwards.
 *
 * A point that is not behind every face is only beside the solid, within its skin: it may be
 * resting on a face it is just behind, but it didn't come in through one from further off.
 */
function pressedFace(
  depths: readonly number[],
  speeds: readonly number[],
  clear: readonly number[],
): number {
  const deepest = depths.some((depth) => depth <= 0) ? REST_DEPTH : Infinity;
  let face = -1;
  let soonest = Infinity;

  for (let i = 0; i < depths.length; i++) {
    if (depths[i] <= 0 || depths[i] > deepest || clear[i] <= 0) {
      continue;
    }

    const since = depths[i] / Math.max(speeds[i], ENTRY_SPEED);

    if (since < soonest) {
      soonest = since;
      face = i;
    }
  }

  return face;
}

/**
 * Body `a` against the level: its floor, its edge and the `blocks` near it. Every point of its
 * surface that is under the floor, past the edge or inside a block becomes a contact.
 */
function touchLevel(a: Body, { halfExtent, blocks }: Colliders, contacts: Contact[]) {
  const { points } = a.source.shape;
  const { m } = a;

  for (let i = 0; i < points.length; i += 3) {
    const rx = m[0] * points[i] + m[1] * points[i + 1] + m[2] * points[i + 2];
    const ry = m[3] * points[i] + m[4] * points[i + 1] + m[5] * points[i + 2];
    const rz = m[6] * points[i] + m[7] * points[i + 1] + m[8] * points[i + 2];
    const x = a.px + rx;
    const y = a.py + ry;
    const z = a.pz + rz;

    const press = (face: number, depth: number) => {
      const [nx, ny, nz] = FACES[face];
      contacts.push({
        a,
        b: null,
        rax: rx,
        ray: ry,
        raz: rz,
        rbx: 0,
        rby: 0,
        rbz: 0,
        nx,
        ny,
        nz,
        depth,
        friction: FRAGMENTS.friction,
        yielding: 1,
        bounce: 0,
        pushed: 0,
        rubbed: 0,
      });
    };

    if (y < 0) {
      press(2, -y);
    }
    if (x > halfExtent) {
      press(1, x - halfExtent);
    } else if (x < -halfExtent) {
      press(0, -halfExtent - x);
    }
    if (z > halfExtent) {
      press(5, z - halfExtent);
    } else if (z < -halfExtent) {
      press(4, -halfExtent - z);
    }

    for (const block of blocks) {
      const { min, max } = block;
      // A block standing on the floor has no underside to come out of: a point resting on the
      // floor beside it is a hair under the floor, and must still be stopped by its side.
      const grounded = min.y <= 0;

      if (
        x <= min.x ||
        x >= max.x ||
        (y <= min.y && !grounded) ||
        y >= max.y ||
        z <= min.z ||
        z >= max.z
      ) {
        continue;
      }

      const ux = a.vx + a.wy * rz - a.wz * ry;
      const uy = a.vy + a.wz * rx - a.wx * rz;
      const uz = a.vz + a.wx * ry - a.wy * rx;
      const depths = [
        max.x - x,
        x - min.x,
        max.y - y,
        grounded ? Infinity : y - min.y,
        max.z - z,
        z - min.z,
      ];
      const speeds = [-ux, ux, -uy, uy, -uz, uz];
      // The piece's centre is (-rx, -ry, -rz) from the point.
      let face = pressedFace(depths, speeds, [-rx, rx, -ry, ry, -rz, rz]);

      // Its centre is in the block too: out by the nearest face, whatever it takes.
      if (face < 0) {
        face = depths.indexOf(Math.min(...depths));
      }

      press(face, depths[face]);
    }
  }
}

/**
 * Body `a`'s surface against body `b`'s cell (its box, trimmed by its cuts). Every point of `a`
 * inside the cell becomes a contact with the face of the cell it presses on.
 */
function touchPiece(a: Body, b: Body, contacts: Contact[]) {
  const { points } = a.source.shape;
  const { min, max, cuts } = b.source.shape;
  const ma = a.m;
  const mb = b.m;
  // a's centre, in b's frame.
  const ax = a.px - b.px;
  const ay = a.py - b.py;
  const az = a.pz - b.pz;
  const cx = mb[0] * ax + mb[3] * ay + mb[6] * az;
  const cy = mb[1] * ax + mb[4] * ay + mb[7] * az;
  const cz = mb[2] * ax + mb[5] * ay + mb[8] * az;

  for (let i = 0; i < points.length; i += 3) {
    const rx = ma[0] * points[i] + ma[1] * points[i + 1] + ma[2] * points[i + 2];
    const ry = ma[3] * points[i] + ma[4] * points[i + 1] + ma[5] * points[i + 2];
    const rz = ma[6] * points[i] + ma[7] * points[i + 1] + ma[8] * points[i + 2];
    // From b's centre to the point, in the world and in b's frame.
    const dx = a.px + rx - b.px;
    const dy = a.py + ry - b.py;
    const dz = a.pz + rz - b.pz;
    const lx = mb[0] * dx + mb[3] * dy + mb[6] * dz;
    const ly = mb[1] * dx + mb[4] * dy + mb[7] * dz;
    const lz = mb[2] * dx + mb[5] * dy + mb[8] * dz;

    if (
      lx < min.x - SKIN ||
      lx > max.x + SKIN ||
      ly < min.y - SKIN ||
      ly > max.y + SKIN ||
      lz < min.z - SKIN ||
      lz > max.z + SKIN
    ) {
      continue;
    }
    if (
      cuts.some(
        (cut) => cut.normal.x * lx + cut.normal.y * ly + cut.normal.z * lz > cut.offset + SKIN,
      )
    ) {
      continue;
    }

    // How the point is moving against b there, in b's frame.
    const wx = a.vx + a.wy * rz - a.wz * ry - (b.vx + b.wy * dz - b.wz * dy);
    const wy = a.vy + a.wz * rx - a.wx * rz - (b.vy + b.wz * dx - b.wx * dz);
    const wz = a.vz + a.wx * ry - a.wy * rx - (b.vz + b.wx * dy - b.wy * dx);
    const ux = mb[0] * wx + mb[3] * wy + mb[6] * wz;
    const uy = mb[1] * wx + mb[4] * wy + mb[7] * wz;
    const uz = mb[2] * wx + mb[5] * wy + mb[8] * wz;

    // For each face of the box and each cut: how far behind it the point is, how fast it is
    // closing on it, and how far a's centre is in front of it.
    const depths = [max.x - lx, lx - min.x, max.y - ly, ly - min.y, max.z - lz, lz - min.z];
    const speeds = [-ux, ux, -uy, uy, -uz, uz];
    const clear = [cx - lx, lx - cx, cy - ly, ly - cy, cz - lz, lz - cz];

    for (const cut of cuts) {
      const { normal } = cut;
      depths.push(cut.offset - (normal.x * lx + normal.y * ly + normal.z * lz));
      speeds.push(-(ux * normal.x + uy * normal.y + uz * normal.z));
      clear.push(normal.x * (cx - lx) + normal.y * (cy - ly) + normal.z * (cz - lz));
    }

    const face = pressedFace(depths, speeds, clear);

    if (face < 0) {
      continue;
    }

    const [fx, fy, fz] =
      face < 6
        ? FACES[face]
        : [cuts[face - 6].normal.x, cuts[face - 6].normal.y, cuts[face - 6].normal.z];

    contacts.push({
      a,
      b,
      rax: rx,
      ray: ry,
      raz: rz,
      rbx: dx,
      rby: dy,
      rbz: dz,
      nx: mb[0] * fx + mb[1] * fy + mb[2] * fz,
      ny: mb[3] * fx + mb[4] * fy + mb[5] * fz,
      nz: mb[6] * fx + mb[7] * fy + mb[8] * fz,
      depth: depths[face],
      friction: FRAGMENTS.pieceFriction,
      yielding: 1,
      bounce: 0,
      pushed: 0,
      rubbed: 0,
    });
  }
}

function near(a: Body, b: Body): boolean {
  const reach = a.source.radius + b.source.radius;
  const dx = a.px - b.px;
  const dy = a.py - b.py;
  const dz = a.pz - b.pz;

  return dx * dx + dy * dy + dz * dz < reach * reach;
}

/** Spin dies away, nothing goes absurdly fast, and a piece lying still long enough falls asleep. */
function settle(body: Body, dt: number) {
  const keep = Math.exp(-(body.touched ? FRAGMENTS.restDrag : FRAGMENTS.airDrag) * dt);
  body.wx *= keep;
  body.wy *= keep;
  body.wz *= keep;

  const speed = Math.hypot(body.vx, body.vy, body.vz);
  const spin = Math.hypot(body.wx, body.wy, body.wz);

  if (speed > body.source.topSpeed) {
    const slow = body.source.topSpeed / speed;
    body.vx *= slow;
    body.vy *= slow;
    body.vz *= slow;
  }
  if (spin > FRAGMENTS.maxSpin) {
    const slow = FRAGMENTS.maxSpin / spin;
    body.wx *= slow;
    body.wy *= slow;
    body.wz *= slow;
  }

  const quiet = body.held && speed < FRAGMENTS.stillSpeed && spin < FRAGMENTS.stillSpin;
  body.still = quiet ? body.still + dt : 0;

  if (body.still >= FRAGMENTS.settleTime) {
    body.asleep = true;
    body.vx = 0;
    body.vy = 0;
    body.vz = 0;
    body.wx = 0;
    body.wy = 0;
    body.wz = 0;
  }
}

/**
 * How many parts a step is split into: enough that no piece awake moves more than its radius in
 * one, so what it would pass through in a step it meets on the way. One for anything slower.
 */
function subStepsOf(bodies: readonly Body[], dt: number): number {
  let parts = 1;

  for (const body of bodies) {
    if (!body.asleep) {
      const travel = Math.hypot(body.vx, body.vy, body.vz) * dt;
      parts = Math.max(parts, Math.ceil(travel / Math.max(body.source.radius, MIN_THICKNESS)));
    }
  }

  return Math.min(MAX_SUB_STEPS, parts);
}

/** A piece's own thrust, while it burns: along its own line, as it is turned. */
function push(body: Body, dt: number) {
  const { thrust, age } = body.source;

  if (!thrust || age >= thrust.for) {
    return;
  }

  const { m } = body;
  const { x, y, z } = thrust.along;
  const gain = thrust.acceleration * dt;
  body.vx += (m[0] * x + m[1] * y + m[2] * z) * gain;
  body.vy += (m[3] * x + m[4] * y + m[5] * z) * gain;
  body.vz += (m[6] * x + m[7] * y + m[8] * z) * gain;
}

interface SimulateParams {
  level: Colliders;
  dt: number;
  /** Where the knocks heard go. */
  knocks: KnocksHeard;
}

/** Every piece through `dt`: pulled down, its contacts settled, moved, and left to settle. */
function simulate(bodies: Body[], { level, dt, knocks }: SimulateParams) {
  const contacts: Contact[] = [];

  for (const body of bodies) {
    body.touched = false;
    body.held = false;
    body.roused = false;
    body.ox = 0;
    body.oy = 0;
    body.oz = 0;
  }

  // Gravity first, so that what holds a piece up this step holds it against this step's pull:
  // a piece at rest then stays exactly where it is, instead of sinking a little and being
  // pushed back out.
  for (const body of bodies) {
    if (!body.asleep) {
      body.vy -= FRAGMENTS.gravity * dt;
      push(body, dt);
    }
  }

  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i];
      const b = bodies[j];

      if ((a.asleep && b.asleep) || !near(a, b)) {
        continue;
      }

      touchPiece(a, b, contacts);
      touchPiece(b, a, contacts);
    }
  }

  for (const body of bodies) {
    if (body.asleep) {
      continue;
    }

    const reach = body.source.radius;
    const blocks = level.blocks.filter(
      (block) =>
        body.px + reach > block.min.x &&
        body.px - reach < block.max.x &&
        body.py + reach > block.min.y &&
        body.py - reach < block.max.y &&
        body.pz + reach > block.min.z &&
        body.pz - reach < block.max.z,
    );
    touchLevel(body, { halfExtent: level.halfExtent, blocks }, contacts);
  }

  for (const contact of contacts) {
    prepare(contact, knocks);
  }
  for (let round = 0; round < ROUNDS; round++) {
    for (const contact of contacts) {
      settleContact(contact);
    }
  }
  for (const contact of contacts) {
    easeOut(contact);
  }

  // A piece knocked awake may have been holding others up: they wake too.
  for (const body of bodies) {
    if (body.roused) {
      for (const other of bodies) {
        if (other.asleep && near(body, other)) {
          other.asleep = false;
          other.still = 0;
        }
      }
    }
  }

  for (const body of bodies) {
    if (!body.asleep) {
      move(body, dt);
      settle(body, dt);
    }
  }
}

/**
 * One fixed step for every piece: those awake are pulled down, everything touching is settled
 * (pieces against each other and against the level), and then they move and turn; those lying
 * still fall asleep; those at the end of their life are gone. Pieces asleep cost nothing until
 * something knocks them, or what they lay on goes. While a piece goes fast, the step is taken in
 * parts (`subStepsOf`), so it meets a block it would have passed through. What came in hard
 * enough to be heard is reported (`Knock`): once a piece, and once a two of them, the hardest.
 */
export function stepFragments(state: Fragments, level: Colliders, dt: number): FragmentsStepped {
  if (state.bodies.length === 0) {
    return { fragments: state, knocks: [] };
  }

  const bodies = state.bodies.map(toBody);
  const parts = subStepsOf(bodies, dt);
  const knocks: KnocksHeard = new Map();

  for (let part = 0; part < parts; part++) {
    simulate(bodies, { level, dt: dt / parts, knocks });
  }

  const gone = bodies.filter((body) => body.source.age + dt >= FRAGMENTS.lifetime);
  const next: Fragment[] = [];

  for (const body of bodies) {
    if (gone.includes(body)) {
      continue;
    }

    const { source } = body;
    const age = source.age + dt;
    // What it lay on is gone: it has to fall.
    const dropped = body.asleep && gone.some((other) => near(body, other));

    if (body.asleep && source.asleep) {
      next.push(dropped ? { ...source, age, asleep: false, still: 0 } : { ...source, age });
      continue;
    }

    next.push({
      ...source,
      position: { x: body.px, y: body.py, z: body.pz },
      orientation: { x: body.qx, y: body.qy, z: body.qz, w: body.qw },
      velocity: { x: body.vx, y: body.vy, z: body.vz },
      spin: { x: body.wx, y: body.wy, z: body.wz },
      age,
      still: dropped ? 0 : body.still,
      asleep: body.asleep && !dropped,
    });
  }

  return { fragments: { ...state, bodies: next }, knocks: [...knocks.values()] };
}
