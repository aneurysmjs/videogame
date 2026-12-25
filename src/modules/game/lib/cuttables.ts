import { PIECE_BUDGET } from '@/modules/game/lib/budgets';
import {
  addFragments,
  bodiesAfterCut,
  burnFragment,
  type CutPiece,
  type CutSolid,
  type Fragment,
  type FragmentSpec,
  type Fragments,
  FRAGMENTS,
  lasting,
  removeFragment,
} from '@/modules/game/lib/fragments';
import {
  type Beam,
  type BeamContact,
  beamEnd,
  type Cut,
  type CutTarget,
  sameTarget,
  type Stroke,
  sweepBeams,
  traceStroke,
} from '@/modules/game/lib/laser';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import {
  add,
  angleBetween,
  length,
  lerp,
  type Quat,
  rotate,
  sub,
  turnBetween,
  unrotate,
} from '@/modules/game/lib/vec3';

/**
 * What the laser cuts, and the cutting, whatever is cut: a table of kinds of thing, not a branch
 * for each. A new thing to cut is a `Cuttable` (pure, here in `lib/`, with a test) and a way for
 * the engine to give its solid (the port's `solid`): nothing below changes for it.
 *
 * - **A kind** (`Cuttable`) says which of its things there are to cut this step (`things`: each
 *   one's id, where it is, where it was as the step began, how it moves) and what being cut does
 *   to one (`cut`: an enemy goes down, a piece is replaced by its pieces). The pieces of earlier
 *   cuts are always a kind (`PIECE_KIND`): every cut leaves some.
 * - **The beam is swept across each thing in its own frame** (`sweepLaser`). Its passes are spread
 *   over the step, and each meets a moving thing where it was at that moment: the ray is moved
 *   by how far the thing still had to go (`rayFor`), so the solid is met where the engine has it
 *   now and the contact comes out in its own frame. A thing quicker than it is thick never
 *   crosses a still beam unmet, and a missile flown through one is traced along its length.
 * - **The world it cuts in** (`CutWorld`) is the step's: whatever the kinds read, and the pieces.
 *   The game's is its enemies and pieces (`lib/step/cuttables.ts`); a test's can be anything else.
 */

/** Where a thing's frame is in the world: its origin, and how it is turned. */
export interface Pose {
  position: Vec3;
  orientation: Quat;
}

/** How a thing moves as it is cut, and the cuts it already carries: what its pieces start from. */
export type CutMotion = Pick<CutSolid, 'velocity' | 'spin' | 'cuts'>;

/** One thing of a kind, as it stands this step. */
export interface CuttableThing {
  id: number;
  /** Where its frame is now, and where it was as the step began. */
  now: Pose;
  was: Pose;
  motion: CutMotion;
  /** Nothing of it is further than this from its frame's origin: how far a turn carries it. */
  reach: number;
}

/** The pieces as the step began: where each was. */
export interface CutWorldBefore {
  fragments: Fragments;
}

/** What every world the laser cuts in holds: the pieces of earlier cuts, now and as the step began. */
export interface CutWorld {
  fragments: Fragments;
  before: CutWorldBefore;
}

/**
 * A kind of thing the laser can cut: how the step finds them, and what being cut does to one.
 * Every function is pure.
 */
export interface Cuttable<W extends CutWorld> {
  /** Its name in a `CutTarget`: the port's key for its solids. */
  kind: string;
  /** Each one there is to cut now. `dt` is the step's length, to tell how fast one went. */
  things(world: W, dt: number): CuttableThing[];
  /** The world once `id` is cut: its pieces are added to `world.fragments` apart from this. */
  cut(world: W, id: number): W;
  /**
   * How the pieces of `id` go, as bodies, before they are added: the same, unless being this
   * kind changes it (a rocket's motor burns on). One spec for each, in the same order.
   */
  pieces?(world: W, id: number, specs: readonly FragmentSpec[]): FragmentSpec[];
  /**
   * A cut of `id` that cut nothing off (a graze): the world with it burnt away, or `null` when a
   * graze does nothing to it.
   */
  burns?(world: W, id: number): W | null;
}

/** Something the laser can cut: which it is, and the solid the engine has on screen (`S`). */
export interface SolidOf<S> {
  target: CutTarget;
  solid: S;
}

/** A solid the beam can meet this step, and the thing it is. */
export interface CuttableSolid<S> extends SolidOf<S> {
  thing: CuttableThing;
}

/** Where a ray first meets a solid's surface, in the world. */
export interface SolidHit<S> extends SolidOf<S> {
  distance: number;
  point: Vec3;
}

/** A ray to meet solids with: from `origin` along unit `direction`, from `near` to `far`. */
export interface SolidRay<S> {
  origin: Vec3;
  direction: Vec3;
  near: number;
  far: number;
  solids: readonly SolidOf<S>[];
}

/**
 * A solid cut up: where its frame was and how it was turned, and the pieces in that frame (`P`:
 * what the physics needs of each, `CutPiece`, and whatever the engine draws it with).
 */
export interface Sliced<P extends CutPiece> {
  position: Vec3;
  orientation: Quat;
  /**
   * Every lump the cut left: in front of the plane, on both sides, then behind it. Two at least,
   * and the crumbs among them (`CutPiece.crumb`), which burn away.
   */
  pieces: P[];
}

/**
 * The laser's work on meshes, which only the engine can do: what there is to cut, where a ray
 * meets it (the meshes, not their boxes), the cut itself, and drawing the pieces it leaves.
 * Everything else about the laser is the rules'.
 */
export interface LaserPort<S, P extends CutPiece> {
  /**
   * `target` as something to cut, put `at` its pose (an enemy keeps the turn it is drawn with);
   * `null` when it is not drawn yet, or nothing draws its kind.
   */
  solid(target: CutTarget, at: Pose): S | null;
  /** Where `ray` first meets the surface of one of its solids, or `null`. */
  meet(ray: SolidRay<S>): SolidHit<S> | null;
  /** `hit` as the weapon follows it: in the solid's own frame (`BeamContact`). */
  contact(hit: SolidHit<S>, direction: Vec3): BeamContact;
  /**
   * `solid` cut along `cut`'s plane, as far as the beam went (`facesCut`), or `null` when that is
   * a graze. The solid is left as it was.
   */
  slice(solid: S, cut: Cut): Sliced<P> | null;
  /** Start drawing piece `id` as its body `at` is. What it is drawn with is the engine's from here on. */
  addPiece(id: number, piece: P, at: FragmentSpec): void;
}

/** The kind of the pieces a cut leaves. */
export const PIECE_KIND = 'fragment';

/** A piece as a thing to cut: `was`, how it lay as the step began, if it was there then. */
export function pieceThing(body: Fragment, was?: Fragment): CuttableThing {
  const now: Pose = { position: body.position, orientation: body.orientation };

  return {
    id: body.id,
    now,
    was: was ? { position: was.position, orientation: was.orientation } : now,
    motion: { velocity: body.velocity, spin: body.spin, cuts: body.shape.cuts },
    reach: body.radius,
  };
}

/**
 * The pieces of earlier cuts, as a kind: those not on their way out. Cut, one is replaced by its
 * pieces; grazed, one too small to cut (under `scrapVolume`) burns away, or it would shield what
 * is behind it.
 */
function piecesCuttable<W extends CutWorld>(): Cuttable<W> {
  return {
    kind: PIECE_KIND,
    things({ fragments, before }) {
      const was = new Map(before.fragments.bodies.map((body) => [body.id, body]));

      return fragments.bodies.filter(lasting).map((body) => pieceThing(body, was.get(body.id)));
    },
    cut: (world, id) => ({ ...world, fragments: removeFragment(world.fragments, id) }),
    burns(world, id) {
      const scrap = world.fragments.bodies.find((body) => body.id === id);

      return scrap && scrap.shape.volume < FRAGMENTS.scrapVolume
        ? { ...world, fragments: burnFragment(world.fragments, id) }
        : null;
    },
  };
}

/** `kinds` and the pieces: everything there is to cut. */
function withPieces<W extends CutWorld>(kinds: readonly Cuttable<W>[]): Cuttable<W>[] {
  return [...kinds, piecesCuttable<W>()];
}

/** How far anything of `thing` moved this step: its origin, and the most a turn carried it. */
export function travelOf({ now, was, reach }: CuttableThing): number {
  return (
    length(sub(now.position, was.position)) + angleBetween(was.orientation, now.orientation) * reach
  );
}

export interface SolidsOfParams<W extends CutWorld, S, P extends CutPiece> {
  /** The kinds of thing there are to cut, besides the pieces (always cut). */
  kinds: readonly Cuttable<W>[];
  port: LaserPort<S, P>;
  dt: number;
}

/** Everything the laser can cut in `world`, each put where it is now: the kinds', then the pieces. */
export function solidsOf<W extends CutWorld, S, P extends CutPiece>(
  world: W,
  { kinds, port, dt }: SolidsOfParams<W, S, P>,
): CuttableSolid<S>[] {
  const solids: CuttableSolid<S>[] = [];

  for (const cuttable of withPieces(kinds)) {
    for (const thing of cuttable.things(world, dt)) {
      const target: CutTarget = { kind: cuttable.kind, id: thing.id };
      const solid = port.solid(target, thing.now);

      if (solid) {
        solids.push({ target, solid, thing });
      }
    }
  }

  return solids;
}

/** A ray: from `origin` along unit `direction`. */
interface Ray {
  origin: Vec3;
  direction: Vec3;
}

/**
 * `ray`, cast `t` of the way through the step, as it meets `thing` where it is now: in the
 * thing's own frame, the ray is where it was against the thing at that moment.
 */
function rayFor(ray: Ray, { was, now }: CuttableThing, t: number): Ray {
  const position = lerp(was.position, now.position, t);
  const orientation = turnBetween(was.orientation, now.orientation, t);

  return {
    origin: add(
      now.position,
      rotate(now.orientation, unrotate(orientation, sub(ray.origin, position))),
    ),
    direction: rotate(now.orientation, unrotate(orientation, ray.direction)),
  };
}

/** Where a pass of the beam met a solid, and the beam's direction as that solid now stands. */
interface BeamMeeting<S> {
  hit: SolidHit<S>;
  direction: Vec3;
}

interface MeetBeamParams<S, P extends CutPiece> {
  port: LaserPort<S, P>;
  beam: Beam;
  solids: readonly CuttableSolid<S>[];
  /** How far behind its origin the ray starts: inside whoever holds the weapon. */
  back: number;
  /** How far through the step the beam is: 1 at its end. */
  t: number;
}

/**
 * Where a pass of the beam first meets something to cut. The ray starts behind the beam's
 * origin, so a solid right against the muzzle is met from outside, not from within; the distance
 * given back is from the beam's own origin. What stands still (or the step's last pass, `t` = 1)
 * is met in one ray; each thing that moved is met in a ray of its own (`rayFor`).
 */
function meetBeam<S, P extends CutPiece>({
  port,
  beam,
  solids,
  back,
  t,
}: MeetBeamParams<S, P>): BeamMeeting<S> | null {
  const ray: Ray = { origin: beamEnd(beam, -back), direction: beam.direction };
  const far = beam.length + back;
  const moving = t < 1 ? solids.filter(({ thing }) => travelOf(thing) > 0) : [];
  const still = moving.length > 0 ? solids.filter((solid) => !moving.includes(solid)) : solids;
  let nearest: BeamMeeting<S> | null = null;

  if (still.length > 0 || moving.length === 0) {
    const hit = port.meet({ ...ray, near: 0, far, solids: still });
    nearest = hit && { hit, direction: ray.direction };
  }

  for (const solid of moving) {
    const shifted = rayFor(ray, solid.thing, t);
    const hit = port.meet({ ...shifted, near: 0, far, solids: [solid] });

    if (hit && (!nearest || hit.distance < nearest.hit.distance)) {
      nearest = { hit, direction: shifted.direction };
    }
  }

  return (
    nearest && {
      hit: { ...nearest.hit, distance: Math.max(0, nearest.hit.distance - back) },
      direction: nearest.direction,
    }
  );
}

/** A cut made: where, in the world, and what it cut. */
export interface CutMade {
  at: Vec3;
  target: CutTarget;
}

interface MakeCutParams<W extends CutWorld, S, P extends CutPiece> {
  port: LaserPort<S, P>;
  /** Every kind, the pieces included. */
  kinds: readonly Cuttable<W>[];
  cut: Cut;
  /** What the beam can meet so far this step. */
  solids: readonly CuttableSolid<S>[];
}

/** The world after a cut, what the rest of the step's beam can meet, and the cut, if made. */
interface CutResult<W, S> {
  world: W;
  solids: readonly CuttableSolid<S>[];
  made: CutMade | null;
}

/**
 * Make a cut: slice the solid's meshes along the plane, put a body under each piece, and let its
 * kind say what being cut does to it. The solids come back up to date, so the rest of the step's
 * beams meet the pieces, not what they were cut from. A graze cuts nothing, and does to the thing
 * what its kind says (`burns`).
 */
function makeCut<W extends CutWorld, S, P extends CutPiece>(
  world: W,
  { port, kinds, cut, solids }: MakeCutParams<W, S, P>,
): CutResult<W, S> {
  const index = solids.findIndex(({ target }) => sameTarget(target, cut.target));
  const cuttable = kinds.find(({ kind }) => kind === cut.target.kind);

  if (index === -1 || !cuttable) {
    return { world, solids, made: null };
  }

  const { solid, thing } = solids[index];
  const others = solids.filter((_, each) => each !== index);
  const sliced = port.slice(solid, cut);

  if (!sliced) {
    const burnt = cuttable.burns?.(world, thing.id);

    return burnt ? { world: burnt, solids: others, made: null } : { world, solids, made: null };
  }

  const bodies = bodiesAfterCut(
    { position: sliced.position, orientation: sliced.orientation, ...thing.motion },
    cut,
    sliced.pieces,
  );
  const specs = cuttable.pieces?.(world, thing.id, bodies) ?? bodies;
  const after = cuttable.cut(world, thing.id);
  const added = addFragments(after.fragments, specs);
  const fragments = added.state;

  added.ids.forEach((id, piece) => {
    port.addPiece(id, sliced.pieces[piece], specs[piece]);
    const body = fragments.bodies.find((candidate) => candidate.id === id);
    // A piece already going (a crumb, or one past the limit) is cut no more.
    const pieceSolid = body && lasting(body) && port.solid({ kind: PIECE_KIND, id }, body);

    if (body && pieceSolid) {
      others.push({ target: { kind: PIECE_KIND, id }, solid: pieceSolid, thing: pieceThing(body) });
    }
  });

  return {
    world: { ...after, fragments },
    solids: others,
    made: { at: add(sliced.position, rotate(sliced.orientation, cut.point)), target: cut.target },
  };
}

export interface SweepLaserParams<W extends CutWorld, S, P extends CutPiece> {
  port: LaserPort<S, P>;
  /** The kinds of thing there are to cut, besides the pieces (always cut). */
  kinds: readonly Cuttable<W>[];
  /** What the beam can meet, as `solidsOf` gave them. */
  solids: readonly CuttableSolid<S>[];
  /** The beam now (`null`: off, or pointing nowhere), and as the last step left it. */
  beam: Beam | null;
  from: Beam | null;
  /** What the beam was cutting into as the step began. */
  stroke: Stroke | null;
  /** Cuts made in earlier steps that wait their turn (`LaserWeapon.queued`): none by default. */
  queued?: readonly Cut[];
  /** The most cuts made in the step: the rest wait for the next steps. */
  cutsAStep?: number;
  level: Colliders;
  /** How far behind its origin the beam's ray starts: inside whoever holds the weapon. */
  back: number;
  dt: number;
}

/** The world after the beam's step, the stroke as it stands, and the cuts made, in order. */
export interface LaserSweep<W> {
  world: W;
  stroke: Stroke | null;
  /** How far down the beam its last pass met a solid, or `null` for none. */
  landed: number | null;
  cuts: CutMade[];
  /** Cuts that wait for a later step, the first first. */
  queued: Cut[];
}

/**
 * The beam's step across what there is to cut: its passes, spread over the step for its swing
 * and for how far what it meets moved (`sweepBeams`), each meeting every thing where it was at
 * that moment; the stroke followed across what it meets (`traceStroke`); and each cut made at
 * once (`makeCut`), so the rest of the passes meet the pieces. A beam that is off lets go of
 * what it was cutting into.
 *
 * A step makes `cutsAStep` cuts at most, so one never costs more than a frame can carry (phase 6
 * of the slicer's plan): those waiting from earlier steps first, then the step's own; the rest
 * wait (`queued`), each in the frame of what it cuts, so it is made where the beam drew it however
 * that has moved since. One whose thing is gone (an enemy cut or shot down meanwhile, a piece cut
 * again) is dropped.
 */
export function sweepLaser<W extends CutWorld, S, P extends CutPiece>(
  world: W,
  params: SweepLaserParams<W, S, P>,
): LaserSweep<W> {
  const { port, beam, from, level, back, dt, cutsAStep = PIECE_BUDGET.cutsAStep } = params;
  const kinds = withPieces(params.kinds);
  const travel = Math.max(0, ...params.solids.map(({ thing }) => travelOf(thing)));
  const passes: (Beam | null)[] = beam ? sweepBeams({ from, to: beam, level, travel }) : [null];
  let { solids, stroke } = params;
  let after = world;
  let landed: number | null = null;
  const cuts: CutMade[] = [];
  const queued: Cut[] = [];
  let tried = 0;

  const cutOrWait = (cut: Cut) => {
    if (!solids.some(({ target }) => sameTarget(target, cut.target))) {
      return;
    }
    if (tried >= cutsAStep) {
      queued.push(cut);
      return;
    }

    tried += 1;
    const cutting = makeCut(after, { port, kinds, cut, solids });
    after = cutting.world;
    solids = cutting.solids;
    if (cutting.made) {
      cuts.push(cutting.made);
    }
  };

  for (const cut of params.queued ?? []) {
    cutOrWait(cut);
  }

  for (const [index, pass] of passes.entries()) {
    const met =
      pass && meetBeam({ port, beam: pass, solids, back, t: (index + 1) / passes.length });
    landed = met ? met.hit.distance : null;
    const traced = traceStroke(
      stroke,
      met && port.contact(met.hit, met.direction),
      dt / passes.length,
    );
    stroke = traced.stroke;

    if (traced.cut) {
      cutOrWait(traced.cut);
    }
  }

  return { world: after, stroke, landed, cuts, queued };
}
