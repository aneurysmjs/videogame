import { describe, expect, it } from 'vitest';
import type { Target } from '@/modules/game/lib/enemies';
import { TEST_ROCKETS } from '@/modules/game/lib/fixtures';
import type { FragmentSpec } from '@/modules/game/lib/fragments';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import {
  fireRocket,
  motorBurns,
  NO_ROCKETS,
  ROCKET,
  type RocketDefinition,
  type Rockets,
  stepRockets,
} from '@/modules/game/lib/rockets';
import { UNTURNED, ZERO } from '@/modules/game/lib/vec3';

const DT = 1 / 60;
const SPEED = 18;
const OPEN: Colliders = { halfExtent: 60, blocks: [] };
/** The test launcher's rocket: 18 m/s, 0.8 m long. */
const ROCKET_OF: RocketDefinition = {
  weapon: 'launcher',
  speed: SPEED,
  reach: 0.4,
  launcher: TEST_ROCKETS,
};
const DEFINITIONS = { launcher: ROCKET_OF };

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A box `size` across, its middle at `middle`. */
function boxAt(middle: Vec3, size = 1): Box {
  const half = size / 2;

  return {
    min: vec(middle.x - half, middle.y - half, middle.z - half),
    max: vec(middle.x + half, middle.y + half, middle.z + half),
  };
}

/** Someone to hit: a box 1 m across, its middle at `middle`. */
function targetAt(id: number, middle: Vec3): Target {
  return { id, ...boxAt(middle) };
}

/** One rocket fired along +x from (0, 1, 0), by enemy 7. */
function fired(): Rockets {
  return fireRocket(NO_ROCKETS, {
    shot: { origin: vec(0, 1, 0), target: vec(10, 1, 0) },
    rocket: ROCKET_OF,
    by: 7,
  });
}

interface FlyParams {
  level?: Colliders;
  targets?: readonly Target[];
  steps: number;
}

/** The rockets flown `steps` steps, and every burst on the way. */
function fly(state: Rockets, { level = OPEN, targets = [], steps }: FlyParams) {
  let rockets = state;
  const bursts = [];

  for (let step = 0; step < steps; step++) {
    const flown = stepRockets(rockets, { level, dt: DT, targets, definitions: DEFINITIONS });
    rockets = flown.state;
    bursts.push(...flown.bursts);
  }

  return { rockets, bursts };
}

describe('fireRocket', () => {
  it('sends a rocket from the muzzle toward the target, as its definition says', () => {
    const [rocket] = fired().flying;

    expect(rocket.position).toEqual(vec(0, 1, 0));
    expect(rocket.velocity).toEqual(vec(SPEED, 0, 0));
    expect(rocket).toMatchObject({ id: 1, flown: 0, weapon: 'launcher', by: 7, reach: 0.4 });
  });

  it('gives the next one the next id', () => {
    const twice = fireRocket(fired(), {
      shot: { origin: vec(0, 1, 0), target: vec(0, 1, 10) },
      rocket: ROCKET_OF,
      by: 3,
    });

    expect(twice.flying.map(({ id, by }) => [id, by])).toEqual([
      [1, 7],
      [2, 3],
    ]);
    expect(twice.nextId).toBe(3);
  });

  it('sends none at the point it leaves from', () => {
    const shot = { origin: vec(1, 1, 1), target: vec(1, 1, 1) };

    expect(fireRocket(NO_ROCKETS, { shot, rocket: ROCKET_OF, by: 7 })).toBe(NO_ROCKETS);
  });
});

describe('stepRockets', () => {
  it('flies straight on at its speed, counting the metres', () => {
    const { rockets, bursts } = fly(fired(), { steps: 30 });
    const [rocket] = rockets.flying;

    expect(bursts).toEqual([]);
    expect(rocket.position.x).toBeCloseTo(SPEED * 0.5, 9);
    expect(rocket.flown).toBeCloseTo(SPEED * 0.5, 9);
  });

  it('bursts against a block, put back off it along its way', () => {
    const wall = { min: vec(5, 0, -2), max: vec(5.5, 3, 2) };
    const { rockets, bursts } = fly(fired(), { level: { ...OPEN, blocks: [wall] }, steps: 30 });

    expect(rockets.flying).toEqual([]);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].at.x).toBeCloseTo(5 - ROCKET.standOff, 9);
    expect(bursts[0]).toMatchObject({ weapon: 'launcher', by: 7, struck: null });
  });

  it('bursts as its nose meets a block: no part of it is ever drawn in the block', () => {
    const wall = { min: vec(5, 0, -2), max: vec(5.5, 3, 2) };
    let rockets = fired();
    let furthest = 0;

    for (let step = 0; step < 30 && rockets.flying.length > 0; step++) {
      for (const rocket of rockets.flying) {
        furthest = Math.max(furthest, rocket.position.x + rocket.reach);
      }
      rockets = stepRockets(rockets, {
        level: { ...OPEN, blocks: [wall] },
        dt: DT,
        targets: [],
        definitions: DEFINITIONS,
      }).state;
    }

    expect(rockets.flying).toEqual([]);
    expect(furthest).toBeLessThanOrEqual(5);
    expect(furthest).toBeGreaterThan(5 - SPEED * DT);
  });

  it('bursts on the floor', () => {
    const down = fireRocket(NO_ROCKETS, {
      shot: { origin: vec(0, 1, 0), target: vec(2, 0, 0) },
      rocket: ROCKET_OF,
      by: 7,
    });
    const { bursts } = fly(down, { steps: 20 });

    expect(bursts).toHaveLength(1);
    expect(bursts[0].at.x).toBeCloseTo(2 - ROCKET.standOff * (2 / Math.hypot(2, 1)), 6);
  });

  it('bursts on its own where its range runs out, not a step later', () => {
    const steps = Math.ceil(TEST_ROCKETS.range / SPEED / DT) + 2;
    const { bursts } = fly(fired(), { steps });

    expect(bursts).toHaveLength(1);
    expect(bursts[0].at.x).toBeCloseTo(TEST_ROCKETS.range, 6);
    expect(bursts[0].struck).toBeNull();
  });

  it('hits whoever is in its way square, but never the one who fired it', () => {
    const shooter = targetAt(7, vec(2, 1, 0));
    const victim = targetAt(3, vec(6, 1, 0));
    const { bursts } = fly(fired(), { targets: [shooter, victim], steps: 30 });

    expect(bursts).toHaveLength(1);
    expect(bursts[0].struck).toBe(3);
    expect(bursts[0].at.x).toBeCloseTo(5.5 - ROCKET.standOff, 9);
  });

  it('says which ended, and none bursts twice', () => {
    const wall = { min: vec(5, 0, -2), max: vec(5.5, 3, 2) };
    const level = { ...OPEN, blocks: [wall] };
    let rockets = fired();
    const ended: number[] = [];
    const bursts = [];
    for (let step = 0; step < 60; step++) {
      const flown = stepRockets(rockets, { level, dt: DT, targets: [], definitions: DEFINITIONS });
      rockets = flown.state;
      ended.push(...flown.ended);
      bursts.push(...flown.bursts);
    }

    expect(ended).toEqual([1]);
    expect(bursts).toHaveLength(1);
  });

  it('bursts once, at the nearest of all it meets in one step: whatever is in what order', () => {
    // So fast that one step sweeps it 10 m: past everything at once.
    const fast: RocketDefinition = { ...ROCKET_OF, weapon: 'fast', speed: 600 };
    const wall = (x: number) => ({ min: vec(x, 0, -2), max: vec(x + 0.5, 3, 2) });
    /** One step of a fast rocket along +x from (0, 1, 0), among `blocks` and `targets`. */
    const oneStep = (blocks: Box[], targets: Target[]) =>
      stepRockets(
        fireRocket(NO_ROCKETS, {
          shot: { origin: vec(0, 1, 0), target: vec(10, 1, 0) },
          rocket: fast,
          by: 7,
        }),
        { level: { ...OPEN, blocks }, dt: DT, targets, definitions: { fast } },
      );

    // Someone before a wall, a wall before someone, and the nearer of two, the further listed first.
    const before = oneStep([wall(6)], [targetAt(3, vec(4, 1, 0))]);
    const behind = oneStep([wall(3)], [targetAt(3, vec(6, 1, 0))]);
    const nearer = oneStep([], [targetAt(4, vec(7, 1, 0)), targetAt(3, vec(4, 1, 0))]);

    for (const flown of [before, behind, nearer]) {
      expect(flown.bursts).toHaveLength(1);
      expect(flown.ended).toEqual([1]);
      expect(flown.state.flying).toEqual([]);
    }
    expect(before.bursts[0]).toMatchObject({ struck: 3, at: { x: 3.5 - ROCKET.standOff } });
    expect(behind.bursts[0]).toMatchObject({ struck: null, at: { x: 3 - ROCKET.standOff } });
    expect(nearer.bursts[0]).toMatchObject({ struck: 3, at: { x: 3.5 - ROCKET.standOff } });
  });

  it('flies on over the edge of the map, and bursts where its range runs out beyond it', () => {
    const small: Colliders = { halfExtent: 5, blocks: [] };
    const steps = Math.ceil(TEST_ROCKETS.range / SPEED / DT) + 2;
    let rockets = fired();
    let beyond = 0;
    const bursts = [];

    for (let step = 0; step < steps; step++) {
      const flown = stepRockets(rockets, {
        level: small,
        dt: DT,
        targets: [],
        definitions: DEFINITIONS,
      });
      rockets = flown.state;
      bursts.push(...flown.bursts);
      beyond = Math.max(beyond, ...rockets.flying.map(({ position }) => position.x));
    }

    // The edge bounds the people; a rocket goes as far as its range, nothing at the edge to meet.
    expect(beyond).toBeGreaterThan(small.halfExtent + 10);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].at.x).toBeCloseTo(TEST_ROCKETS.range, 6);
    expect(bursts[0].struck).toBeNull();
  });

  it('loses one whose weapon fires no rockets, and nothing bursts', () => {
    const flown = stepRockets(fired(), { level: OPEN, dt: DT, targets: [], definitions: {} });

    expect(flown.state.flying).toEqual([]);
    expect(flown.bursts).toEqual([]);
    expect(flown.ended).toEqual([1]);
  });
});

describe('motorBurns', () => {
  /** A piece at `x` along the way it flew (+x). */
  const piece = (x: number, burning = false): FragmentSpec => ({
    position: vec(x, 1, 0),
    orientation: UNTURNED,
    velocity: vec(SPEED, 0, 0),
    spin: ZERO,
    shape: { points: [], min: ZERO, max: ZERO, volume: 0.01, cuts: [] },
    ...(burning ? { burning } : {}),
  });

  it('gives the piece furthest back its motor, pushing along its own line', () => {
    const specs = motorBurns([piece(3), piece(2.5), piece(2.4, true)], vec(1, 0, 0));

    expect(specs[0].thrust).toBeUndefined();
    expect(specs[1].thrust).toEqual({
      along: vec(0, 0, 1),
      acceleration: ROCKET.thrust,
      for: ROCKET.burn,
    });
    // A crumb behind it burns away: it has no motor.
    expect(specs[2].thrust).toBeUndefined();
  });

  it('leaves the pieces as they are when the cut left one to speak of', () => {
    const specs = [piece(3), piece(2.4, true)];

    expect(motorBurns(specs, vec(1, 0, 0))).toEqual(specs);
  });
});
