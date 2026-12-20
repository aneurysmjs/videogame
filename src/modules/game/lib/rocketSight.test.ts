import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import { STEP } from '@/modules/game/lib/clock';
import type { Burst } from '@/modules/game/lib/explosions';
import { TEST_ROCKETS } from '@/modules/game/lib/fixtures';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import {
  fireRocket,
  NO_ROCKETS,
  type RocketDefinition,
  type Rockets,
  stepRockets,
} from '@/modules/game/lib/rockets';
import {
  averageSpeed,
  flightTime,
  predictFlight,
  SIGHT,
  sightedTarget,
} from '@/modules/game/lib/rocketSight';
import { length, sub, unit } from '@/modules/game/lib/vec3';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** The test launcher's rocket: 18 m/s out of the tube, 0.14 m wide, its motor lit 0.2 s out. */
const ROCKET_OF: RocketDefinition = {
  weapon: 'launcher',
  speed: 18,
  reach: 0.4,
  radius: 0.07,
  launcher: TEST_ROCKETS,
};
/** The same rocket in no air, under no gravity, its motor never lit: it flies straight on. */
const COASTING: RocketDefinition = {
  ...ROCKET_OF,
  launcher: { ...TEST_ROCKETS, thrust: 0, dragCoefficient: 0, gravityScale: 0 },
};
/** The launcher's rocket with its motor never lit. */
const UNLIT: RocketDefinition = { ...ROCKET_OF, launcher: { ...TEST_ROCKETS, thrust: 0 } };
const AHEAD = vec(1, 0, 0);

/**
 * How high `path` is where it comes `x` metres along +x (between the two steps either side), or
 * where it ended, short of it (fallen past the map).
 */
function heightAtX(path: readonly Vec3[], x: number): number {
  const after = path.findIndex((point) => point.x >= x);
  if (after < 1) {
    return path.at(-1)!.y;
  }
  const [a, b] = [path[after - 1], path[after]];

  return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
}

describe('predictFlight', () => {
  it('flies a rocket with nothing on it straight on at its speed, a step at a time, out to its range', () => {
    const path = predictFlight(COASTING, { from: vec(0, 1, 0), direction: AHEAD });

    expect(path[0]).toEqual(vec(18 * STEP, 1, 0));
    expect(path[59].x).toBeCloseTo(18, 9);
    // Out to its range, and not a step further.
    expect(path.at(-1)!.x).toBeGreaterThanOrEqual(TEST_ROCKETS.range);
    expect(path.at(-2)!.x).toBeLessThan(TEST_ROCKETS.range);
  });

  it('pushes it on once its motor lights, and lets it fall as gravity pulls it', () => {
    const coasted = predictFlight(COASTING, { from: vec(0, 10, 0), direction: AHEAD });
    const flown = predictFlight(ROCKET_OF, { from: vec(0, 10, 0), direction: AHEAD });

    expect(flown[59].x).toBeGreaterThan(coasted[59].x + 10);
    expect(flown[59].y).toBeLessThan(10 - 1);
  });

  it('stops a flight that never gets to its range, once it has fallen past the map', () => {
    const dropped = { ...COASTING, speed: 1, launcher: { ...COASTING.launcher, gravityScale: 1 } };
    const path = predictFlight(dropped, { from: vec(0, 1, 0), direction: AHEAD });

    expect(path.length).toBeLessThan(SIGHT.longest / STEP);
    expect(path.at(-1)!.y).toBeLessThan(-5);
  });

  describe('against the physics engine’s world', () => {
    let rapier: RapierModule;

    beforeAll(async () => {
      rapier = await loadPhysics();
    });

    it('is the flight the world flies it, to the millimetre over a second', () => {
      const world = createPhysicsWorld(rapier, { level: { halfExtent: 200, blocks: [] } });
      onTestFinished(() => world.dispose());
      const from = vec(0, 20, 0);
      const direction = unit(vec(1, 0.1, 0.2))!;
      const predicted = predictFlight(ROCKET_OF, { from, direction });
      let rockets: Rockets = fireRocket(NO_ROCKETS, {
        shot: { origin: from, target: vec(direction.x, from.y + direction.y, direction.z) },
        rocket: ROCKET_OF,
        by: 7,
      });
      let furthest = 0;
      for (let n = 0; n < 60; n++) {
        rockets = stepRockets(rockets, {
          port: world,
          dt: STEP,
          movers: [],
          definitions: { launcher: ROCKET_OF },
        }).state;
        furthest = Math.max(furthest, length(sub(rockets.flying[0].position, predicted[n])));
      }

      // Over 30 m and more, as it goes from 18 to 70 m/s.
      expect(length(sub(rockets.flying[0].position, from))).toBeGreaterThan(30);
      expect(furthest).toBeLessThan(0.005);
    });
  });
});

describe('sightedTarget', () => {
  /** The rocket's path from `origin` with its tube pointed at `aim`. */
  const pathOf = (origin: Vec3, aim: Vec3) =>
    predictFlight(ROCKET_OF, { from: origin, direction: unit(sub(aim, origin))! });

  it('points the tube over a point level with it, so the rocket comes down through it', () => {
    const origin = vec(0, 1.5, 0);
    const target = vec(30, 1.5, 0);
    const aim = sightedTarget(ROCKET_OF, { origin, target });

    expect(aim.x).toBe(target.x);
    expect(aim.z).toBe(target.z);
    // It falls metres on the way: the tube is pointed as far over it.
    expect(aim.y).toBeGreaterThan(target.y + 1);
    expect(heightAtX(pathOf(origin, aim), target.x)).toBeCloseTo(target.y, 1);
    // Pointed straight at it, the rocket passes well under it.
    expect(heightAtX(pathOf(origin, target), target.x)).toBeLessThan(target.y - 1);
  });

  it('allows for the drop whichever way the point is: down on the floor, up on a roof, across', () => {
    const origin = vec(2, 1.5, -3);

    for (const target of [vec(14, 0, -3), vec(-8, 6, 17), vec(20, 3, 20)]) {
      const aim = sightedTarget(ROCKET_OF, { origin, target });
      // Along the way to it, over the floor.
      const flat = Math.hypot(target.x - origin.x, target.z - origin.z);
      const way = vec((target.x - origin.x) / flat, 0, (target.z - origin.z) / flat);
      const along = pathOf(origin, aim).map((point) =>
        vec((point.x - origin.x) * way.x + (point.z - origin.z) * way.z, point.y, 0),
      );

      expect(heightAtX(along, flat)).toBeCloseTo(target.y, 1);
    }
  });

  it('points straight at a point right under or over the tube', () => {
    const origin = vec(0, 1.5, 0);
    const under = vec(0.2, 0, 0.1);

    expect(sightedTarget(ROCKET_OF, { origin, target: under })).toBe(under);
  });

  it('allows for the drop as far as its range, past it: it bursts there on the line to the point', () => {
    const origin = vec(0, 1.5, 0);
    const target = vec(200, 1.5, 0);
    const aim = sightedTarget(ROCKET_OF, { origin, target });
    const path = pathOf(origin, aim);
    const end = path.at(-1)!;

    expect(aim.y).toBeGreaterThan(target.y);
    expect(end.x).toBeLessThan(target.x);
    expect(end.y).toBeCloseTo(target.y, 1);
  });

  it('aims a rocket that does not fall straight at the point', () => {
    const origin = vec(0, 1.5, 0);
    const target = vec(30, 4, 5);

    expect(sightedTarget(COASTING, { origin, target })).toEqual(target);
  });

  describe('in the physics engine’s world', () => {
    let rapier: RapierModule;

    beforeAll(async () => {
      rapier = await loadPhysics();
    });

    it('sends a rocket to burst on a wall 30 m off at the height aimed at, not on the floor before it', () => {
      const level: Colliders = {
        halfExtent: 60,
        blocks: [{ min: vec(30, 0, -5), max: vec(31, 6, 5) }],
      };
      const world = createPhysicsWorld(rapier, { level });
      onTestFinished(() => world.dispose());
      const origin = vec(0, 1.5, 0);
      const target = vec(30, 1.5, 0);
      /** Where each burst of a rocket fired from `origin` toward `aim` went off. */
      const burstOf = (aim: Vec3) => {
        let rockets = fireRocket(NO_ROCKETS, {
          shot: { origin, target: aim },
          rocket: ROCKET_OF,
          by: 7,
        });
        const bursts: Burst[] = [];
        for (let n = 0; n < 120 && rockets.flying.length > 0; n++) {
          const flown = stepRockets(rockets, {
            port: world,
            dt: STEP,
            movers: [],
            definitions: { launcher: ROCKET_OF },
          });
          rockets = flown.state;
          bursts.push(...flown.bursts);
        }

        return bursts;
      };

      const [sighted] = burstOf(sightedTarget(ROCKET_OF, { origin, target }));
      const [straight] = burstOf(target);

      // On the wall's face, a little under the point: put back off it along its way, down.
      expect(sighted.at.x).toBeGreaterThan(29.5);
      expect(sighted.at.y).toBeCloseTo(target.y, 0);
      // Aimed straight at it, it comes down on the floor before the wall.
      expect(straight.at.x).toBeLessThan(29);
      expect(straight.at.y).toBeLessThan(0.5);
    });
  });
});

describe('flightTime', () => {
  it('is the distance over its speed for a rocket with nothing on it', () => {
    expect(flightTime(COASTING, 9)).toBeCloseTo(0.5, 9);
  });

  it('is shorter once its motor lights, and as long as its range takes past it', () => {
    const coasting = flightTime(COASTING, 40);
    const flown = flightTime(ROCKET_OF, 40);

    expect(flown).toBeLessThan(coasting - 0.5);
    // Coasting out of the tube, as fast as one that never lights.
    expect(flightTime(ROCKET_OF, 3)).toBeCloseTo(flightTime(UNLIT, 3), 9);
    expect(flightTime(ROCKET_OF, 500)).toBe(flightTime(ROCKET_OF, 1000));
    expect(flightTime(ROCKET_OF, 500)).toBeGreaterThan(
      flightTime(ROCKET_OF, TEST_ROCKETS.range - 1),
    );
  });
});

describe('averageSpeed', () => {
  it('is how fast it goes on average that far: its tube speed out of the tube, more further out', () => {
    // A little under it: the air drags on it.
    expect(averageSpeed(ROCKET_OF, 3)).toBeLessThan(18);
    expect(averageSpeed(ROCKET_OF, 3)).toBeGreaterThan(17.9);
    expect(averageSpeed(ROCKET_OF, 40)).toBeGreaterThan(30);
    expect(averageSpeed(ROCKET_OF, 40)).toBeCloseTo(40 / flightTime(ROCKET_OF, 40), 9);
  });
});
