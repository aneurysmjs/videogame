import { describe, expect, it } from 'vitest';
import { PIECE_BUDGET } from '@/modules/game/lib/budgets';
import {
  addFragments,
  bodiesAfterCut,
  burnFragment,
  type CutPiece,
  type CutSolid,
  fadeOf,
  type Fragment,
  type Fragments,
  FRAGMENTS,
  type FragmentSpec,
  type HalfSpace,
  heftOf,
  type Knock,
  NO_FRAGMENTS,
  removeFragment,
  shoveFragments,
  type SolidShape,
  stepFragments,
} from '@/modules/game/lib/fragments';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import { add, dot, type Quat, rotate, sub, UNTURNED, ZERO } from '@/modules/game/lib/vec3';

const DT = 1 / 60;
const open: Colliders = { halfExtent: 30, blocks: [] };

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A box-shaped solid about its own middle: its corners, and the middle of each face. */
function boxShape(width: number, height: number, depth: number): SolidShape {
  const [x, y, z] = [width / 2, height / 2, depth / 2];
  const points: number[] = [];

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        points.push(sx * x, sy * y, sz * z);
      }
    }
  }

  return { points, min: vec(-x, -y, -z), max: vec(x, y, z), volume: width * height * depth };
}

function piece(at: Vec3, shape: SolidShape, more: Partial<FragmentSpec> = {}): FragmentSpec {
  return {
    position: at,
    orientation: UNTURNED,
    velocity: ZERO,
    spin: ZERO,
    shape: { ...shape, cuts: [] },
    ...more,
  };
}

function withPieces(...specs: FragmentSpec[]): Fragments {
  return addFragments(NO_FRAGMENTS, specs).state;
}

function run(state: Fragments, seconds: number, level: Colliders = open): Fragments {
  let next = state;

  for (let i = 0; i < Math.round(seconds / DT); i++) {
    next = stepFragments(next, level, DT).fragments;
  }

  return next;
}

/** Where the piece's surface points are in the world. */
function worldPoints(fragment: Fragment): Vec3[] {
  const { points } = fragment.shape;
  const found: Vec3[] = [];

  for (let i = 0; i < points.length; i += 3) {
    found.push(
      add(
        fragment.position,
        rotate(fragment.orientation, vec(points[i], points[i + 1], points[i + 2])),
      ),
    );
  }

  return found;
}

const lowest = (fragment: Fragment) => Math.min(...worldPoints(fragment).map((p) => p.y));

/** Turned by `angle` about an axis. */
function turned(axis: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2);

  return { x: axis.x * s, y: axis.y * s, z: axis.z * s, w: Math.cos(angle / 2) };
}

/**
 * A unit cube standing on the floor, cut through its middle by a plane tilted `slant` radians
 * from level: the two pieces, as the cut leaves them, at rest.
 */
function cutCube(slant: number): FragmentSpec[] {
  const normal = vec(Math.sin(slant), Math.cos(slant), 0);
  const middle = vec(0, 0.5, 0);
  const corners: Vec3[] = [];

  for (const x of [-0.5, 0.5]) {
    for (const y of [0, 1]) {
      for (const z of [-0.5, 0.5]) {
        corners.push(vec(x, y, z));
      }
    }
  }

  const height = (p: Vec3) => dot(normal, sub(p, middle));
  // Where the plane crosses the cube's edges: corners that differ along one axis only.
  const crossings: Vec3[] = [];
  for (const a of corners) {
    for (const b of corners) {
      const apart = Number(a.x !== b.x) + Number(a.y !== b.y) + Number(a.z !== b.z);
      if (apart === 1 && height(a) < 0 && height(b) > 0) {
        const t = height(a) / (height(a) - height(b));
        crossings.push(add(a, sub(b, a), t));
      }
    }
  }

  return ([1, -1] as const).map((side) => {
    const own = [...corners.filter((corner) => height(corner) * side > 0), ...crossings];
    const center = own.reduce((sum, p) => add(sum, p, 1 / own.length), ZERO);
    const local = own.map((p) => sub(p, center));
    const face: HalfSpace = {
      normal: vec(-side * normal.x, -side * normal.y, 0),
      offset: -side * dot(normal, sub(middle, center)),
    };

    return {
      position: center,
      orientation: UNTURNED,
      velocity: ZERO,
      spin: ZERO,
      shape: {
        points: local.flatMap((p) => [p.x, p.y, p.z]),
        min: vec(
          Math.min(...local.map((p) => p.x)),
          Math.min(...local.map((p) => p.y)),
          Math.min(...local.map((p) => p.z)),
        ),
        max: vec(
          Math.max(...local.map((p) => p.x)),
          Math.max(...local.map((p) => p.y)),
          Math.max(...local.map((p) => p.z)),
        ),
        volume: 0.5,
        cuts: [face],
      },
    };
  });
}

describe('stepFragments', () => {
  it('lets a piece fall', () => {
    const [body] = run(withPieces(piece(vec(0, 5, 0), boxShape(1, 1, 1))), 0.2).bodies;

    expect(body.velocity.y).toBeCloseTo(-FRAGMENTS.gravity * 0.2, 1);
    expect(body.position.y).toBeLessThan(5);
    expect(body.position.x).toBe(0);
  });

  it('lands a piece on the floor, where it comes to rest and falls asleep', () => {
    const [body] = run(withPieces(piece(vec(0, 2, 0), boxShape(1, 0.6, 0.8))), 3).bodies;

    expect(body.asleep).toBe(true);
    expect(lowest(body)).toBeCloseTo(0, 1);
    expect(body.position.y).toBeCloseTo(0.3, 1);
    expect(body.velocity).toEqual(ZERO);
  });

  it('never bounces a piece higher than it fell from', () => {
    let state = withPieces(piece(vec(0, 2, 0), boxShape(0.6, 0.6, 0.6)));
    let landed = false;
    let highestSince = 0;

    for (let i = 0; i < 240; i++) {
      state = stepFragments(state, open, DT).fragments;
      const [body] = state.bodies;
      landed ||= lowest(body) < 0.02;
      if (landed) {
        highestSince = Math.max(highestSince, body.position.y);
      }
    }

    expect(landed).toBe(true);
    expect(highestSince).toBeLessThan(1);
  });

  it('tips a piece that lands on a corner over onto a face', () => {
    const tilted = piece(vec(0, 2, 0), boxShape(0.8, 0.5, 0.6), {
      orientation: turned(vec(Math.SQRT1_2, 0, Math.SQRT1_2), 0.7),
      spin: vec(1, 0, 2),
    });
    const [body] = run(withPieces(tilted), 6).bodies;
    const onTheFloor = worldPoints(body).filter((p) => Math.abs(p.y) < 0.03);

    expect(body.asleep).toBe(true);
    // A whole face down, not balanced on an edge.
    expect(onTheFloor.length).toBeGreaterThanOrEqual(4);
  });

  it('lands a piece on top of a block', () => {
    const level: Colliders = {
      halfExtent: 30,
      blocks: [{ min: vec(-2, 0, -2), max: vec(2, 1, 2) }],
    };
    const [body] = run(withPieces(piece(vec(0, 3, 0), boxShape(0.6, 0.4, 0.6))), 3, level).bodies;

    expect(body.asleep).toBe(true);
    expect(lowest(body)).toBeCloseTo(1, 1);
  });

  it('stops a piece at the side of a block', () => {
    const level: Colliders = {
      halfExtent: 30,
      blocks: [{ min: vec(3, 0, -3), max: vec(5, 4, 3) }],
    };
    const thrown = piece(vec(0, 0.4, 0), boxShape(0.6, 0.6, 0.6), { velocity: vec(10, 2, 0) });
    let state = withPieces(thrown);

    for (let i = 0; i < 180; i++) {
      state = stepFragments(state, level, DT).fragments;
      const furthest = Math.max(...worldPoints(state.bodies[0]).map((p) => p.x));
      expect(furthest).toBeLessThan(3.15);
    }
  });

  it('lets a piece born faster than the usual cap keep its speed (F8)', () => {
    const fast = piece(vec(0, 20, 0), boxShape(0.3, 0.3, 1.2), { velocity: vec(0, 0, 40) });
    const [body] = run(withPieces(fast), 0.25).bodies;

    expect(FRAGMENTS.maxSpeed).toBeLessThan(40);
    expect(body.velocity.z).toBeCloseTo(40, 0);
    expect(body.position.z).toBeCloseTo(10, 0);
  });

  it('stops a small, fast piece at a thin block, wherever a step finds it (F8)', () => {
    const level: Colliders = {
      halfExtent: 30,
      blocks: [{ min: vec(4, 0, -3), max: vec(4.1, 4, 3) }],
    };
    const through: number[] = [];

    for (let k = 0; k < 20; k++) {
      const start = (k / 20) * 30 * DT;
      const thrown = piece(vec(start, 1, 0), boxShape(0.1, 0.1, 0.1), { velocity: vec(30, 0, 0) });
      const [body] = run(withPieces(thrown), 0.5, level).bodies;

      if (body.position.x > 4) {
        through.push(start);
      }
    }

    expect(through).toEqual([]);
  });

  it('pushes a piece with a thrust on along its own line while it burns, then lets it fly', () => {
    // Turned a quarter about y: its own +z is the world's +x.
    const quarter = turned(vec(0, 1, 0), Math.PI / 2);
    const thrust = { along: vec(0, 0, 1), acceleration: 16, for: 0.5 };
    const motor = withPieces(
      piece(vec(0, 20, 0), boxShape(0.2, 0.2, 0.4), { orientation: quarter, thrust }),
    );
    // Falling, and under the top speed all the while.
    const [burnt] = run(motor, 0.55).bodies;
    const [later] = run(motor, 0.65).bodies;

    // Pushed from still to 16 × 0.5 along +x (to a step's push), then no more.
    expect(burnt.velocity.x).toBeCloseTo(8, 0);
    expect(burnt.velocity.z).toBeCloseTo(0, 6);
    expect(later.velocity.x).toBeCloseTo(burnt.velocity.x, 9);
  });

  it('keeps pieces on the map', () => {
    const level: Colliders = { halfExtent: 4, blocks: [] };
    const thrown = piece(vec(0, 0.5, 0), boxShape(0.5, 0.5, 0.5), { velocity: vec(15, 3, -12) });
    const [body] = run(withPieces(thrown), 4, level).bodies;

    expect(Math.abs(body.position.x)).toBeLessThan(4);
    expect(Math.abs(body.position.z)).toBeLessThan(4);
  });

  it('leaves the top of a level cut sitting on the half under it', () => {
    const rested = run(withPieces(...cutCube(0)), 3);
    const [top, bottom] = rested.bodies;

    expect(top.asleep && bottom.asleep).toBe(true);
    expect(top.position.y).toBeCloseTo(0.75, 1);
    expect(bottom.position.y).toBeCloseTo(0.25, 1);
  });

  it('slides the top of a slanted cut off the half under it', () => {
    const [top] = run(withPieces(...cutCube(0.5)), 3).bodies;

    // It went down the slope (the normal leans toward +x, so the slope runs down toward -x…
    // whichever way, it is no longer on top) and ended up on the floor.
    expect(Math.abs(top.position.x)).toBeGreaterThan(0.3);
    expect(top.position.y).toBeLessThan(0.6);
  });

  it('wakes a sleeping piece when what it lay on is taken away', () => {
    const rested = run(withPieces(...cutCube(0)), 3);
    const [top, bottom] = rested.bodies;
    const fallen = run(removeFragment(rested, bottom.id), 2);

    expect(top.asleep).toBe(true);
    expect(fallen.bodies).toHaveLength(1);
    expect(fallen.bodies[0].position.y).toBeCloseTo(0.25, 1);
  });

  it('wakes a sleeping piece that is hit hard', () => {
    const rested = run(withPieces(piece(vec(0, 0.3, 0), boxShape(0.6, 0.6, 0.6))), 2);
    expect(rested.bodies[0].asleep).toBe(true);

    const thrown = piece(vec(-2, 0.35, 0), boxShape(0.6, 0.6, 0.6), { velocity: vec(8, 0, 0) });
    const struck = run(addFragments(rested, [thrown]).state, 0.6);

    expect(struck.bodies[0].position.x).toBeGreaterThan(0.05);
  });

  it('takes a piece away at the end of its life, shrinking it first', () => {
    const [fresh] = withPieces(piece(vec(0, 0.3, 0), boxShape(0.5, 0.5, 0.5))).bodies;
    const old = run({ bodies: [fresh], nextId: 2 }, FRAGMENTS.lifetime - FRAGMENTS.fadeTime / 2);

    expect(fadeOf(fresh)).toBe(1);
    expect(fadeOf(old.bodies[0])).toBeCloseTo(0.5, 1);
    expect(run(old, FRAGMENTS.fadeTime).bodies).toHaveLength(0);
  });

  it('returns the same state when there are no pieces, and never changes what it is given', () => {
    expect(stepFragments(NO_FRAGMENTS, open, DT).fragments).toBe(NO_FRAGMENTS);

    const state = withPieces(piece(vec(0, 2, 0), boxShape(1, 1, 1)));
    const before = structuredClone(state);
    stepFragments(state, open, DT);

    expect(state).toEqual(before);
  });
});

describe('heftOf and shoveFragments', () => {
  /** Two 20 cm boxes, 8 L each, asleep: one at (1, 1, 0), one at (0, 1, -3). */
  function sleepingPair() {
    const state = withPieces(
      piece(vec(1, 1, 0), boxShape(0.2, 0.2, 0.2)),
      piece(vec(0, 1, -3), boxShape(0.2, 0.2, 0.2)),
    );

    return { ...state, bodies: state.bodies.map((body) => ({ ...body, asleep: true })) };
  }

  it('weighs a piece as a body would: its volume at `FRAGMENTS.density`', () => {
    const [first] = sleepingPair().bodies;
    const heft = heftOf(first);

    expect(heft).toMatchObject({ id: first.id, at: vec(1, 1, 0) });
    expect(heft.mass).toBeCloseTo(0.008 * FRAGMENTS.density, 9);
  });

  it('adds each impulse over the piece’s weight to its velocity, and wakes it', () => {
    const state = sleepingPair();
    const [first, second] = state.bodies;
    const [pushed, left] = shoveFragments(state, [{ id: first.id, impulse: vec(16, 0, 8) }]).bodies;

    // 8 L: 8 kg.
    expect(pushed.velocity.x).toBeCloseTo(2, 9);
    expect(pushed.velocity.y).toBe(0);
    expect(pushed.velocity.z).toBeCloseTo(1, 9);
    expect(pushed.asleep).toBe(false);
    expect(left).toBe(second);
  });

  it('returns the same state for no pushes', () => {
    const state = sleepingPair();

    expect(shoveFragments(state, [])).toBe(state);
  });
});

describe('addFragments', () => {
  it('gives each piece an id, in order', () => {
    const first = addFragments(NO_FRAGMENTS, [piece(ZERO, boxShape(1, 1, 1))]);
    const second = addFragments(first.state, [
      piece(ZERO, boxShape(1, 1, 1)),
      piece(ZERO, boxShape(1, 1, 1)),
    ]);

    expect(first.ids).toEqual([1]);
    expect(second.ids).toEqual([2, 3]);
    expect(second.state.bodies.map((body) => body.id)).toEqual([1, 2, 3]);
  });

  it('starts fading the oldest pieces once there are too many', () => {
    const many = Array.from({ length: FRAGMENTS.limit }, (_, index) =>
      piece(vec(index * 2 - 30, 0.25, 0), boxShape(0.5, 0.5, 0.5)),
    );
    const full = run(withPieces(...many), 1);
    const over = addFragments(full, [
      piece(vec(0, 0.25, 5), boxShape(0.5, 0.5, 0.5)),
      piece(vec(0, 0.25, 8), boxShape(0.5, 0.5, 0.5)),
    ]).state;

    expect(over.bodies.filter((body) => fadeOf(body) < 1 || body.age >= 9)).toHaveLength(2);
    expect(run(over, FRAGMENTS.fadeTime + DT).bodies).toHaveLength(FRAGMENTS.limit);
  });

  /** Pieces not yet going. */
  const lasting = (state: Fragments) =>
    state.bodies.filter((body) => body.age < FRAGMENTS.lifetime - FRAGMENTS.fadeTime);

  it('holds the limit whatever a cut leaves: the oldest go, then its own smallest', () => {
    const near = FRAGMENTS.limit - 3;
    const many = Array.from({ length: near }, (_, index) =>
      piece(vec(index * 2 - 30, 0.25, 0), boxShape(0.5, 0.5, 0.5)),
    );
    const full = run(withPieces(...many), 1);
    // Six pieces from one cut, with room for three: the three oldest go.
    const cut = Array.from({ length: 6 }, (_, index) =>
      piece(vec(index, 0.25, 5), boxShape(0.5, 0.5, 0.5)),
    );
    const after = addFragments(full, cut).state;

    expect(lasting(after)).toHaveLength(FRAGMENTS.limit);
    expect(lasting(after).filter((body) => body.age === 0)).toHaveLength(6);

    // More than the limit from one cut: its smallest go at once.
    const sizes = Array.from({ length: FRAGMENTS.limit + 4 }, (_, index) =>
      piece(vec(index - 20, 0.25, 5), boxShape(0.2 + index * 0.01, 0.2, 0.2)),
    );
    const flood = addFragments(NO_FRAGMENTS, sizes).state;
    expect(lasting(flood)).toHaveLength(FRAGMENTS.limit);
    expect(flood.bodies.slice(0, 4).every((body) => body.age > 0)).toBe(true);
    expect(flood.bodies.slice(4).every((body) => body.age === 0)).toBe(true);
  });

  it('holds the triangles pieces hold, as it holds their count: the oldest go, then the smallest', () => {
    // Ten pieces of a tenth of what pieces may hold each: full.
    const tenth = PIECE_BUDGET.triangles / 10;
    const many = Array.from({ length: 10 }, (_, index) =>
      piece(vec(index * 2 - 10, 0.25, 0), boxShape(0.5, 0.5, 0.5), { triangles: tenth }),
    );
    const full = run(withPieces(...many), 1);
    // One of a tenth and a half: the two oldest go to make room.
    const after = addFragments(full, [
      piece(vec(0, 0.25, 5), boxShape(0.5, 0.5, 0.5), { triangles: tenth * 1.5 }),
    ]).state;
    const held = (state: Fragments) =>
      lasting(state).reduce((sum, body) => sum + (body.triangles ?? 0), 0);

    expect(lasting(after)).toHaveLength(9);
    expect(held(after)).toBeLessThanOrEqual(PIECE_BUDGET.triangles);
    expect(after.bodies.slice(0, 2).map(fadeOf)).toEqual([1, 1]);
    expect(lasting(after).map((body) => body.id)).not.toContain(after.bodies[1].id);

    // A cut that alone holds more than that: its smallest go at once.
    const sizes = [0.3, 0.2, 0.4].map((width, index) =>
      piece(vec(index, 0.25, 5), boxShape(width, 0.2, 0.2), { triangles: tenth * 4 }),
    );
    const flood = addFragments(NO_FRAGMENTS, sizes).state;
    expect(lasting(flood).map((body) => body.shape.volume)).toEqual([
      0.3 * 0.2 * 0.2,
      0.4 * 0.2 * 0.2,
    ]);
  });

  it('burns a crumb away as it comes, and does not count it against the limit', () => {
    const many = Array.from({ length: FRAGMENTS.limit }, (_, index) =>
      piece(vec(index * 2 - 30, 0.25, 0), boxShape(0.5, 0.5, 0.5)),
    );
    const full = run(withPieces(...many), 1);
    const crumb = { ...piece(vec(0, 0.25, 5), boxShape(0.1, 0.1, 0.1)), burning: true };
    const after = addFragments(full, [crumb]);
    const [born] = after.state.bodies.slice(-1);

    expect(born.id).toBe(after.ids[0]);
    expect(born).not.toHaveProperty('burning');
    expect(lasting(after.state)).toHaveLength(FRAGMENTS.limit);
    expect(run(after.state, FRAGMENTS.fadeTime + DT).bodies.map((body) => body.id)).not.toContain(
      born.id,
    );
  });
});

describe('burnFragment', () => {
  it('shrinks the piece away at once, and leaves the others be', () => {
    const state = run(
      withPieces(
        piece(vec(0, 0.25, 0), boxShape(0.5, 0.5, 0.5)),
        piece(vec(5, 0.25, 0), boxShape(0.5, 0.5, 0.5)),
      ),
      1,
    );
    const [scrap, other] = state.bodies;
    const burning = burnFragment(state, scrap.id);

    expect(fadeOf(burning.bodies[0])).toBeLessThanOrEqual(1);
    expect(burning.bodies[1]).toBe(other);
    expect(run(burning, FRAGMENTS.fadeTime + DT).bodies.map((body) => body.id)).toEqual([other.id]);
  });

  it('changes nothing for a piece already going, or one that is not there', () => {
    const state = withPieces(piece(vec(0, 0.25, 0), boxShape(0.5, 0.5, 0.5)));
    const burning = burnFragment(state, state.bodies[0].id);

    expect(burnFragment(burning, state.bodies[0].id)).toBe(burning);
    expect(burnFragment(state, 99)).toBe(state);
  });
});

describe('bodiesAfterCut', () => {
  const solid: CutSolid = {
    position: vec(10, 0, 5),
    orientation: UNTURNED,
    velocity: vec(3, 0, 0),
    spin: ZERO,
    cuts: [],
  };
  const level = {
    point: vec(0, 0.5, 0),
    normal: vec(0, 1, 0),
    direction: vec(0, 0, -1),
    sweep: vec(1, 0, 0),
  };
  const halves: CutPiece[] = [
    { side: 1, center: vec(0, 0.75, 0), shape: boxShape(1, 0.5, 1) },
    { side: -1, center: vec(0, 0.25, 0), shape: boxShape(1, 0.5, 1) },
  ];

  it('puts each piece where it was in the solid', () => {
    const [top, bottom] = bodiesAfterCut(solid, level, halves);

    expect(top.position).toEqual(vec(10, 0.75, 5));
    expect(bottom.position).toEqual(vec(10, 0.25, 5));
  });

  it('keeps the solid’s motion, and parts the pieces along the cut’s normal', () => {
    const [top, bottom] = bodiesAfterCut(solid, level, halves);

    expect(top.velocity.y).toBeCloseTo(FRAGMENTS.partSpeed);
    expect(bottom.velocity.y).toBeCloseTo(-FRAGMENTS.partSpeed);
    // Carried along with the solid and the beam's sweep, and shoved down the beam.
    expect(top.velocity.x).toBeCloseTo(3 + FRAGMENTS.sweepSpeed);
    expect(top.velocity.z).toBeCloseTo(-FRAGMENTS.shoveSpeed);
  });

  it('gives a part of a spinning solid the speed it had there', () => {
    const spinning: CutSolid = { ...solid, velocity: ZERO, spin: vec(0, 0, 2) };
    const still = { ...level, sweep: ZERO, direction: ZERO };
    const [top] = bodiesAfterCut(spinning, still, halves);

    // Spinning about z, a point 0.75 up moves toward -x at 1.5.
    expect(top.velocity.x).toBeCloseTo(-1.5);
  });

  it('gives each piece the cut as a flat face, about its own middle', () => {
    const [top, bottom] = bodiesAfterCut(solid, level, halves);

    // The top's lowest point is its cut face: 0.25 below its middle.
    expect(top.shape.cuts).toEqual([{ normal: vec(-0, -1, -0), offset: 0.25 }]);
    expect(bottom.shape.cuts).toEqual([{ normal: vec(0, 1, 0), offset: 0.25 }]);
  });

  it('carries the solid’s earlier cuts over to its pieces', () => {
    const earlier: HalfSpace = { normal: vec(1, 0, 0), offset: 0.2 };
    const [top] = bodiesAfterCut({ ...solid, cuts: [earlier] }, level, [
      { ...halves[0], center: vec(0.1, 0.75, 0) },
    ]);

    expect(top.shape.cuts[0].normal).toEqual(vec(1, 0, 0));
    expect(top.shape.cuts[0].offset).toBeCloseTo(0.1);
    expect(top.shape.cuts).toHaveLength(2);
  });

  it('gives a piece on both sides of the plane no new face and no push apart', () => {
    const both: CutPiece = { side: 0, center: vec(0, 0.5, 0), shape: boxShape(1, 1, 1) };
    const [whole] = bodiesAfterCut(solid, level, [both]);

    expect(whole.shape.cuts).toEqual([]);
    expect(whole.velocity.y).toBeCloseTo(0);
    expect(whole.velocity.x).toBeCloseTo(3 + FRAGMENTS.sweepSpeed);
  });

  it('marks a crumb to burn away', () => {
    const [top, crumb] = bodiesAfterCut(solid, level, [halves[0], { ...halves[1], crumb: true }]);

    expect(top.burning).toBeUndefined();
    expect(crumb.burning).toBe(true);
  });

  it('carries the triangles a piece is drawn with, and leaves the key out when it has none', () => {
    const [counted, uncounted] = bodiesAfterCut(solid, level, [
      { ...halves[0], triangles: 12 },
      halves[1],
    ]);

    expect(counted.triangles).toBe(12);
    // Not `triangles: undefined`, which JSON would drop: the state goes through JSON unchanged.
    expect('triangles' in uncounted).toBe(false);
    expect(JSON.parse(JSON.stringify(uncounted))).toStrictEqual(uncounted);
  });

  it('turns everything with the solid', () => {
    // A quarter turn about y: the solid's x is the world's -z.
    const quarter = turned(vec(0, 1, 0), Math.PI / 2);
    const [top] = bodiesAfterCut({ ...solid, orientation: quarter, velocity: ZERO }, level, [
      { ...halves[0], center: vec(1, 0.75, 0) },
    ]);

    expect(top.position.x).toBeCloseTo(10);
    expect(top.position.z).toBeCloseTo(4);
    expect(top.velocity.z).toBeCloseTo(-FRAGMENTS.sweepSpeed);
  });
});

/** The knocks heard in each step, over `seconds`. */
function knocksOver(state: Fragments, seconds: number): Knock[][] {
  let next = state;
  const heard: Knock[][] = [];

  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const stepped = stepFragments(next, open, DT);
    next = stepped.fragments;
    heard.push(stepped.knocks);
  }

  return heard;
}

describe('stepFragments, heard (R6)', () => {
  it('reports a piece landing, as hard as it came down, and nothing while it lies there', () => {
    // Its underside 1.25 m up.
    const box = boxShape(0.5, 0.5, 0.5);
    const steps = knocksOver(withPieces(piece(vec(0, 1.5, 0), box)), 3);
    const heard = steps.flat();
    const [landing] = heard;

    expect(landing.speed).toBeGreaterThan(Math.sqrt(2 * FRAGMENTS.gravity * 1.25) - 0.5);
    expect(landing.speed).toBeLessThan(Math.sqrt(2 * FRAGMENTS.gravity * 1.25) + 0.5);
    // Where it came into the floor: within a step's fall of it.
    expect(Math.abs(landing.at.y)).toBeLessThan(landing.speed * DT);
    expect(landing.mass).toBeCloseTo(box.volume);
    // One a step at most, a softer bounce after it, and then silence as it rests.
    expect(steps.every((knocks) => knocks.length <= 1)).toBe(true);
    expect(heard.length).toBeLessThanOrEqual(2);
    expect(heard.at(-1)!.speed).toBeLessThanOrEqual(landing.speed);
    expect(steps.slice(-90).flat()).toEqual([]);
  });

  it('reports nothing for a piece set down gently', () => {
    // Its underside 2 cm up: it lands at under `knockSpeed`.
    const steps = knocksOver(withPieces(piece(vec(0, 0.27, 0), boxShape(0.5, 0.5, 0.5))), 1);

    expect(steps.flat()).toEqual([]);
  });

  it('reports two pieces knocking together once, not once each', () => {
    // High over the floor, 20 cm apart, coming together at 6 m/s: the smaller one's corners
    // into the larger one's face.
    const state = withPieces(
      piece(vec(-0.3, 3, 0), boxShape(0.5, 0.5, 0.5), { velocity: vec(3, 0, 0) }),
      piece(vec(0.3, 3, 0), boxShape(0.3, 0.2, 0.3), { velocity: vec(-3, 0, 0) }),
    );
    const steps = knocksOver(state, 0.25);
    const heard = steps.flat();

    expect(heard).toHaveLength(1);
    expect(heard[0].speed).toBeGreaterThan(5);
    expect(Math.abs(heard[0].at.x)).toBeLessThan(0.15);
    // The lighter of the two.
    expect(heard[0].mass).toBeCloseTo(0.3 * 0.2 * 0.3);
  });
});

describe('a piece turning as its mesh says (R8)', () => {
  /**
   * A rod 2 m long and 0.2 m thick lying across its own frame, along (1, 1, 0): its corners, the
   * box round them, and its moment of inertia as its mesh has it (a box's, turned 45°).
   */
  function diagonalRod(): SolidShape {
    const along = vec(Math.SQRT1_2, Math.SQRT1_2, 0);
    const across = vec(-Math.SQRT1_2, Math.SQRT1_2, 0);
    const points: number[] = [];
    for (const a of [-1, 1]) {
      for (const b of [-0.1, 0.1]) {
        for (const c of [-0.1, 0.1]) {
          points.push(a * along.x + b * across.x, a * along.y + b * across.y, c);
        }
      }
    }
    const volume = 2 * 0.2 * 0.2;
    const long = (volume * (0.04 + 0.04)) / 12;
    const cross = (volume * (4 + 0.04)) / 12;
    const reach = Math.SQRT1_2 + 0.1 * Math.SQRT1_2;

    return {
      points,
      min: vec(-reach, -reach, -0.1),
      max: vec(reach, reach, 0.1),
      volume,
      inertia: {
        xx: (long + cross) / 2,
        yy: (long + cross) / 2,
        zz: cross,
        xy: (long - cross) / 2,
        yz: 0,
        zx: 0,
      },
    };
  }

  it('spins a long piece about its own length, not about the axis it was twisted round', () => {
    // Pushed up at the end of its frame's z: a twist about x, half along the rod, half across it.
    const solid: CutSolid = {
      position: ZERO,
      orientation: UNTURNED,
      velocity: ZERO,
      spin: ZERO,
      cuts: [],
    };
    const cut = { point: vec(0, 0, 1), normal: vec(0, 1, 0), direction: ZERO, sweep: ZERO };
    const [rod] = bodiesAfterCut(solid, cut, [{ side: 1, center: ZERO, shape: diagonalRod() }]);
    const spin = rod.spin;
    const length = Math.hypot(spin.x, spin.y, spin.z);
    const alongRod = Math.abs(spin.x + spin.y) / Math.SQRT2 / length;

    // As easily turned as it is about its length, it spins about it: within 10° of it. A box
    // the size of the box round it would spin about x, 45° off.
    expect(alongRod).toBeGreaterThan(Math.cos((10 * Math.PI) / 180));
  });

  it('turns no piece more readily than one `MIN_THICKNESS` thick would', () => {
    // A needle: its mesh says it all but does not resist turning about its length.
    const needle: SolidShape = {
      ...boxShape(1, 0.001, 0.001),
      inertia: { xx: 1e-12, yy: 1e-4, zz: 1e-4, xy: 0, yz: 0, zx: 0 },
    };
    const added = addFragments(NO_FRAGMENTS, [piece(ZERO, needle)]).state.bodies[0];
    const box = addFragments(NO_FRAGMENTS, [piece(ZERO, boxShape(1, 0.001, 0.001))]).state
      .bodies[0];

    expect(added.invInertia.xx).toBeLessThanOrEqual(box.invInertia.xx * 1.01);
    expect(Number.isFinite(added.invInertia.xx)).toBe(true);
  });
});
