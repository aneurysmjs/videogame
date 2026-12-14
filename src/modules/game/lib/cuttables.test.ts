import { describe, expect, it } from 'vitest';
import {
  type Cuttable,
  type CuttableThing,
  type CutMade,
  type CutWorld,
  type CutWorldBefore,
  type LaserSweep,
  PIECE_KIND,
  solidsOf,
  sweepLaser,
  travelOf,
} from '@/modules/game/lib/cuttables';
import { TEST_MISSILE } from '@/modules/game/lib/fixtures';
import { FRAGMENTS, NO_FRAGMENTS, stepFragments } from '@/modules/game/lib/fragments';
import type { Beam, Stroke } from '@/modules/game/lib/laser';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import { type BoxLaserPort, createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import { add, type Quat, UNTURNED, ZERO } from '@/modules/game/lib/vec3';

const DT = 1 / 60;
const OPEN: Colliders = { halfExtent: 30, blocks: [] };

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A missile in flight: a kind of thing to cut that only this test knows. */
interface Missile {
  id: number;
  position: Vec3;
  velocity: Vec3;
}

interface MissileBefore extends CutWorldBefore {
  missiles: readonly Missile[];
}

/** The world a missile is cut in: the missiles, and the pieces. */
interface MissileWorld extends CutWorld {
  missiles: readonly Missile[];
  before: MissileBefore;
}

const { length, width, speed } = TEST_MISSILE;

/** The missile as a box about its middle, its length along z. */
const MISSILE_BOX = {
  min: vec(-width / 2, -width / 2, -length / 2),
  max: vec(width / 2, width / 2, length / 2),
};

/**
 * Missiles as a kind of thing to cut, written as a launcher's would be: where each is and was,
 * and, cut, it is gone (its pieces fly on). Nothing in the laser's code names it.
 */
const MISSILES: Cuttable<MissileWorld> = {
  kind: 'missile',
  things: ({ missiles, before }) =>
    missiles.map((missile) => {
      const was = before.missiles.find(({ id }) => id === missile.id) ?? missile;

      return {
        id: missile.id,
        now: { position: missile.position, orientation: UNTURNED },
        was: { position: was.position, orientation: UNTURNED },
        motion: { velocity: missile.velocity, spin: ZERO, cuts: [] },
        reach: length / 2,
      };
    }),
  cut: (world, id) => ({ ...world, missiles: world.missiles.filter((each) => each.id !== id) }),
};

/** A beam held still across the missile's way, a little above its middle, from the side. */
const STILL_BEAM: Beam = {
  origin: vec(-3, 1.03, 0),
  direction: vec(1, 0, 0),
  length: 6,
  blocked: false,
};

/** How a missile's flight through the beam went. */
interface Flight {
  cuts: CutMade[];
  world: MissileWorld;
  port: BoxLaserPort;
}

interface FlyParams {
  /** Where its middle starts. */
  from: Vec3;
  steps: number;
}

/**
 * Fly one missile along +z through the still beam, a step at a time as the game would: the
 * missile and the pieces move, then the laser gathers what it can cut and sweeps across it.
 */
function fly({ from, steps }: FlyParams): Flight {
  const port = createBoxLaserPort({ boxes: { missile: MISSILE_BOX } });
  const missile: Missile = { id: 1, position: from, velocity: vec(0, 0, speed) };
  let world: MissileWorld = {
    missiles: [missile],
    fragments: NO_FRAGMENTS,
    before: { missiles: [missile], fragments: NO_FRAGMENTS },
  };
  let stroke: Stroke | null = null;
  const cuts: CutMade[] = [];

  for (let step = 0; step < steps; step++) {
    const before: MissileBefore = { missiles: world.missiles, fragments: world.fragments };
    world = {
      missiles: world.missiles.map((each) => ({
        ...each,
        position: add(each.position, each.velocity, DT),
      })),
      fragments: stepFragments(world.fragments, OPEN, DT).fragments,
      before,
    };
    const solids = solidsOf(world, { kinds: [MISSILES], port, dt: DT });
    const swept: LaserSweep<MissileWorld> = sweepLaser(world, {
      port,
      kinds: [MISSILES],
      solids,
      beam: STILL_BEAM,
      from: STILL_BEAM,
      stroke,
      level: OPEN,
      back: 0,
      dt: DT,
    });
    world = swept.world;
    stroke = swept.stroke;
    cuts.push(...swept.cuts);
  }

  return { cuts, world, port };
}

/** A missile's middle, `offset` of one step's flight short of 2 m before the beam. */
function startAt(offset: number): Vec3 {
  return vec(0, 1, -2 - offset * speed * DT);
}

/** A thing about its frame's origin, as a kind gives it. */
function thing(now: Vec3, was: Vec3, turned: Quat = UNTURNED): CuttableThing {
  return {
    id: 1,
    now: { position: now, orientation: turned },
    was: { position: was, orientation: UNTURNED },
    motion: { velocity: ZERO, spin: ZERO, cuts: [] },
    reach: 0.5,
  };
}

describe('a missile flown through a still beam (F7, F8)', () => {
  it('is cut, lengthwise, whatever part of a step it crosses the beam in', () => {
    const missed: number[] = [];

    for (let k = 0; k < 100; k++) {
      const { cuts, world, port } = fly({ from: startAt(k / 100), steps: 10 });
      const lengthwise = port.added.every(
        ({ piece }) => piece.shape.max.z - piece.shape.min.z > length - 1e-9,
      );

      if (
        cuts.length !== 1 ||
        world.missiles.length > 0 ||
        port.added.length !== 2 ||
        !lengthwise
      ) {
        missed.push(k);
      }
    }

    expect(speed * DT).toBeGreaterThan(width * 3);
    expect(missed).toEqual([]);
  });

  it('leaves halves that keep its velocity, give or take the cut’s push, through the air', () => {
    const push = FRAGMENTS.partSpeed + FRAGMENTS.sweepSpeed + FRAGMENTS.shoveSpeed;

    for (const offset of [0, 0.37, 0.81]) {
      // Cut in the fourth step or so, then six more in the air, before they reach the floor.
      const { cuts, world } = fly({ from: startAt(offset), steps: 10 });

      expect(cuts).toEqual([{ at: expect.any(Object), target: { kind: 'missile', id: 1 } }]);
      expect(world.fragments.bodies).toHaveLength(2);
      for (const body of world.fragments.bodies) {
        expect(Math.abs(body.velocity.z - speed)).toBeLessThanOrEqual(push);
        expect(Math.hypot(body.velocity.x, body.velocity.z)).toBeGreaterThan(FRAGMENTS.maxSpeed);
      }
    }
  });
});

describe('solidsOf', () => {
  it('gathers each kind’s things, then the pieces, leaving out what the port does not draw', () => {
    const port = createBoxLaserPort({ boxes: { missile: MISSILE_BOX } });
    const missiles: Missile[] = [
      { id: 4, position: vec(0, 1, 0), velocity: ZERO },
      { id: 7, position: vec(2, 1, 0), velocity: ZERO },
    ];
    const world: MissileWorld = {
      missiles,
      fragments: NO_FRAGMENTS,
      before: { missiles, fragments: NO_FRAGMENTS },
    };
    const undrawn: Cuttable<MissileWorld> = { ...MISSILES, kind: 'drawn by nothing' };

    const solids = solidsOf(world, { kinds: [MISSILES, undrawn], port, dt: DT });

    expect(solids.map(({ target }) => target)).toEqual([
      { kind: 'missile', id: 4 },
      { kind: 'missile', id: 7 },
    ]);
    expect(solids[1].solid.position).toEqual(vec(2, 1, 0));
    expect(PIECE_KIND).not.toBe('missile');
  });
});

describe('travelOf', () => {
  it('is nothing for a thing that stood still', () => {
    expect(travelOf(thing(vec(1, 2, 3), vec(1, 2, 3)))).toBe(0);
  });

  it('is how far it went, and how far a turn carried its far end', () => {
    const quarter: Quat = { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 };

    expect(travelOf(thing(vec(3, 0, 4), ZERO))).toBeCloseTo(5);
    expect(travelOf(thing(ZERO, ZERO, quarter))).toBeCloseTo((Math.PI / 2) * 0.5);
  });
});

describe('sweepLaser', () => {
  it('casts a still beam more often across a step, the further what it meets went', () => {
    const meets = (velocity: Vec3) => {
      const port = createBoxLaserPort({ boxes: { missile: MISSILE_BOX } });
      const missile: Missile = { id: 1, position: vec(0, 1, -3), velocity };
      const world: MissileWorld = {
        missiles: [{ ...missile, position: add(missile.position, velocity, DT) }],
        fragments: NO_FRAGMENTS,
        before: { missiles: [missile], fragments: NO_FRAGMENTS },
      };
      const solids = solidsOf(world, { kinds: [MISSILES], port, dt: DT });
      sweepLaser(world, {
        port,
        kinds: [MISSILES],
        solids,
        beam: STILL_BEAM,
        from: STILL_BEAM,
        stroke: null,
        level: OPEN,
        back: 0,
        dt: DT,
      });

      return port.calls.filter(({ kind }) => kind === 'meet').length;
    };

    expect(meets(ZERO)).toBe(1);
    // 40 m/s is 0.67 m a step: a pass every 0.15 m of it.
    expect(meets(vec(0, 0, speed))).toBe(5);
  });
});

describe('sweepLaser, a step at a time (phase 6)', () => {
  /** Three missiles side by side in front of the beam and off to its right, still, along z. */
  const ROW: Missile[] = [0.7, 1.4, 2.1].map((x, index) => ({
    id: index + 1,
    position: vec(x, 1, 3),
    velocity: ZERO,
  }));
  const beamTo = (x: number): Beam => {
    const direction = vec(x, 0, 3);
    const size = Math.hypot(direction.x, direction.z);

    return {
      origin: vec(0, 1.03, 0),
      direction: vec(direction.x / size, 0, direction.z / size),
      length: 6,
      blocked: false,
    };
  };

  interface SweptStep {
    swept: LaserSweep<MissileWorld>;
    world: MissileWorld;
  }

  interface SweepStepParams {
    port: BoxLaserPort;
    beam: Beam | null;
    from: Beam | null;
    queued: LaserSweep<MissileWorld>['queued'];
  }

  function sweepStep(world: MissileWorld, { port, beam, from, queued }: SweepStepParams) {
    const solids = solidsOf(world, { kinds: [MISSILES], port, dt: DT });
    const swept = sweepLaser(world, {
      port,
      kinds: [MISSILES],
      solids,
      beam,
      from,
      stroke: null,
      queued,
      cutsAStep: 1,
      level: OPEN,
      back: 0,
      dt: DT,
    });

    return { swept, world: { ...swept.world, before: swept.world } } satisfies SweptStep;
  }

  it('makes one cut a step, and the rest in the steps after, in turn', () => {
    const port = createBoxLaserPort({ boxes: { missile: MISSILE_BOX } });
    let world: MissileWorld = {
      missiles: ROW,
      fragments: NO_FRAGMENTS,
      before: { missiles: ROW, fragments: NO_FRAGMENTS },
    };
    // One swing across all three in a step.
    let { swept, world: after } = sweepStep(world, {
      port,
      beam: beamTo(2.8),
      from: beamTo(0.2),
      queued: [],
    });
    const cutsEachStep = [swept.cuts.map(({ target }) => target.id)];
    const waiting = [swept.queued.length];

    // Then the beam is off, and what waits is made a step at a time.
    for (let step = 0; step < 3; step++) {
      world = after;
      ({ swept, world: after } = sweepStep(world, {
        port,
        beam: null,
        from: null,
        queued: swept.queued,
      }));
      cutsEachStep.push(swept.cuts.map(({ target }) => target.id));
      waiting.push(swept.queued.length);
    }

    expect(cutsEachStep).toEqual([[1], [2], [3], []]);
    expect(waiting).toEqual([2, 1, 0, 0]);
    expect(after.missiles).toEqual([]);
    expect(after.fragments.bodies).toHaveLength(6);
  });

  it('drops a cut that waited for something gone meanwhile', () => {
    const port = createBoxLaserPort({ boxes: { missile: MISSILE_BOX } });
    const world: MissileWorld = {
      missiles: ROW,
      fragments: NO_FRAGMENTS,
      before: { missiles: ROW, fragments: NO_FRAGMENTS },
    };
    const first = sweepStep(world, { port, beam: beamTo(2.8), from: beamTo(0.2), queued: [] });
    // The second missile is gone before its turn (shot down, say).
    const without = first.world.missiles.filter(({ id }) => id !== 2);
    const next = sweepStep(
      { ...first.world, missiles: without, before: { ...first.world.before, missiles: without } },
      { port, beam: null, from: null, queued: first.swept.queued },
    );

    expect(first.swept.queued.map(({ target }) => target.id)).toEqual([2, 3]);
    expect(next.swept.cuts.map(({ target }) => target.id)).toEqual([3]);
    expect(next.swept.queued).toEqual([]);
  });
});
