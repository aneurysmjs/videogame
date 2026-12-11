import { describe, expect, it } from 'vitest';
import {
  createDrones,
  DRONE,
  DRONE_ROUTES,
  droneShotLifetime,
  type Drone,
  type DroneOwner,
  type DroneTuning,
  resizeDrones,
  routeOf,
  stepDrones,
} from '@/modules/game/lib/drones';
import { enemyBox, type Target } from '@/modules/game/lib/enemies';
import { TEST_TUNING } from '@/modules/game/lib/fixtures';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { playerBox } from '@/modules/game/lib/physics';
import { EMPTY_FLIGHT, launch, type Shot, stepFlight } from '@/modules/game/lib/shooting';

const DT = 1 / 60;
const DRONES = TEST_TUNING.drones;
const SECOND = 60;
const open: Colliders = { halfExtent: 30, blocks: [] };

function at(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

function owner(x = 0, z = 0, alive = true): DroneOwner {
  return { position: at(x, z), facing: 0, alive };
}

function enemyAt(id: number, x: number, z: number): Target {
  return { id, ...enemyBox(at(x, z)) };
}

function centerOf(box: Box): Vec3 {
  return {
    x: (box.min.x + box.max.x) / 2,
    y: (box.min.y + box.max.y) / 2,
    z: (box.min.z + box.max.z) / 2,
  };
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

/** How far a point is from a box (0 inside it). */
function gapTo(point: Vec3, box: Box): number {
  return Math.hypot(
    Math.max(box.min.x - point.x, 0, point.x - box.max.x),
    Math.max(box.min.y - point.y, 0, point.y - box.max.y),
    Math.max(box.min.z - point.z, 0, point.z - box.max.z),
  );
}

/** Step the drones `steps` times, keeping every state along the way and when each shot left. */
function run(
  drones: Drone[],
  {
    steps,
    who = owner(),
    targets = [],
    level = open,
    tuning = DRONES,
  }: {
    steps: number;
    who?: DroneOwner | ((step: number) => DroneOwner);
    targets?: readonly Target[];
    level?: Colliders;
    tuning?: DroneTuning;
  },
) {
  let next = drones;
  const history: Drone[][] = [];
  const shots: { step: number; shot: Shot }[] = [];

  for (let step = 0; step < steps; step++) {
    const result = stepDrones(next, {
      owner: typeof who === 'function' ? who(step) : who,
      targets,
      level,
      dt: DT,
      tuning,
    });
    next = result.drones;
    history.push(next);
    shots.push(...result.shots.map((shot) => ({ step, shot })));
  }

  return { drones: next, history, shots };
}

describe('createDrones', () => {
  it('gives the owner four drones, one per route, spread round them', () => {
    const drones = createDrones(at(3, -2), 0, DRONES);

    expect(drones.map((drone) => drone.id)).toEqual([0, 1, 2, 3]);
    expect(new Set(drones.map((drone) => drone.angle)).size).toBe(4);

    for (const drone of drones) {
      const route = DRONE_ROUTES[drone.id];

      expect(Math.hypot(drone.position.x - 3, drone.position.z + 2)).toBeCloseTo(route.radius);
      expect(drone).toMatchObject({ target: null, sinceShot: Infinity });
    }
  });
});

describe('flying round the owner', () => {
  it('keeps each drone on its own lap round an owner standing still', () => {
    const { history } = run(createDrones(at(0, 0), 0, DRONES), { steps: 20 * SECOND });

    for (const drones of history) {
      for (const drone of drones) {
        const route = DRONE_ROUTES[drone.id];
        const out = Math.hypot(drone.position.x, drone.position.z);

        expect(out).toBeGreaterThan(route.radius * 0.9);
        expect(out).toBeLessThan(route.radius * 1.01);
        expect(drone.position.y).toBeGreaterThan(route.height - route.rise - 0.01);
        expect(drone.position.y).toBeLessThan(route.height + route.rise + 0.01);
      }
    }
  });

  it('flies each drone its own way: two one way round, two the other, none at the same pace', () => {
    const start = createDrones(at(0, 0), 0, DRONES);
    const { drones } = run(start, { steps: SECOND / 2 });
    const turned = drones.map((drone, i) => {
      const before = Math.atan2(start[i].position.x, start[i].position.z);
      const after = Math.atan2(drone.position.x, drone.position.z);

      return Math.atan2(Math.sin(after - before), Math.cos(after - before));
    });

    expect(turned.map(Math.sign)).toEqual([1, -1, 1, -1]);
    expect(new Set(turned.map((angle) => Math.abs(angle).toFixed(2))).size).toBe(4);
  });

  it('never lets two drones touch', () => {
    const { history } = run(createDrones(at(0, 0), 0, DRONES), { steps: 60 * SECOND });

    for (const drones of history) {
      for (const [i, a] of drones.entries()) {
        for (const b of drones.slice(i + 1)) {
          expect(distance(a.position, b.position)).toBeGreaterThan(DRONE.radius * 2);
        }
      }
    }
  });

  it('keeps up with an owner running at full speed', () => {
    const running = (step: number) => owner(-20 + step * TEST_TUNING.character.speed * DT, 0);
    const { history } = run(createDrones(at(-20, 0), 0, DRONES), {
      steps: 6 * SECOND,
      who: running,
    });

    for (const [step, drones] of history.entries()) {
      const feet = running(step).position;

      for (const drone of drones) {
        const route = DRONE_ROUTES[drone.id];
        const out = Math.hypot(drone.position.x - feet.x, drone.position.z - feet.z);

        // Trailing a little, never left behind.
        expect(out).toBeLessThan(route.radius + 1);
      }
    }
  });

  it('follows the owner up when they jump or climb', () => {
    const up: DroneOwner = { position: { x: 0, y: 4, z: 0 }, facing: 0, alive: true };
    const { drones } = run(createDrones(at(0, 0), 0, DRONES), { steps: 2 * SECOND, who: up });

    for (const drone of drones) {
      const route = DRONE_ROUTES[drone.id];

      expect(drone.position.y).toBeGreaterThan(4 + route.height - route.rise - 0.05);
    }
  });

  it('does not change the drones it was given', () => {
    const drones = createDrones(at(0, 0), 0, DRONES);
    const before = structuredClone(drones);

    stepDrones(drones, {
      owner: owner(2, 2),
      targets: [enemyAt(0, 0, -5)],
      level: open,
      dt: DT,
      tuning: DRONES,
    });

    expect(drones).toEqual(before);
  });
});

describe('near blocks', () => {
  // A tall wall right beside the owner, who stands touching it.
  const wall: Box = { min: { x: 1, y: 0, z: -10 }, max: { x: 2, y: 6, z: 10 } };
  const walled: Colliders = { halfExtent: 30, blocks: [wall] };
  const beside = owner(0.6, 0);

  it('tucks in rather than fly through a wall beside the owner', () => {
    const { history } = run(createDrones(beside.position, 0, DRONES), {
      steps: 20 * SECOND,
      who: beside,
      targets: [],
      level: walled,
    });

    for (const drones of history.slice(SECOND)) {
      for (const drone of drones) {
        expect(drone.position.x).toBeLessThan(wall.min.x - DRONE.radius);
      }
    }
  });

  it('still flies its whole lap on the open side', () => {
    const { history } = run(createDrones(beside.position, 0, DRONES), {
      steps: 20 * SECOND,
      who: beside,
      targets: [],
      level: walled,
    });
    const furthest = Math.min(...history.flat().map((drone) => drone.position.x));

    expect(furthest).toBeLessThan(beside.position.x - 2.3);
  });

  it('stays clear of the owner’s body when tucked in', () => {
    const { history } = run(createDrones(beside.position, 0, DRONES), {
      steps: 20 * SECOND,
      who: beside,
      targets: [],
      level: walled,
    });

    for (const drones of history.slice(SECOND)) {
      for (const drone of drones) {
        // Close in over the head, or out round the body: never inside it.
        expect(gapTo(drone.position, playerBox(beside.position))).toBeGreaterThan(DRONE.radius);
      }
    }
  });
});

describe('shooting', () => {
  it('shoots an enemy that comes close, from the drone toward the enemy’s middle', () => {
    const enemy = enemyAt(7, 0, -6);
    const { drones, shots } = run(createDrones(at(0, 0), 0, DRONES), {
      steps: 1,
      who: owner(),
      targets: [enemy],
    });

    expect(shots).toHaveLength(1);
    expect(shots[0].shot.target).toEqual(centerOf(enemy));

    const shooter = drones.find((drone) => drone.sinceShot === 0);

    expect(shooter).toMatchObject({ target: 7 });
    expect(shots[0].shot.origin).toEqual(shooter?.position);
  });

  it('leaves an enemy out of range alone', () => {
    const { drones, shots } = run(createDrones(at(0, 0), 0, DRONES), {
      steps: 5 * SECOND,
      who: owner(),
      targets: [enemyAt(0, 0, -20)],
    });

    expect(shots).toHaveLength(0);
    expect(drones.every((drone) => drone.target === null)).toBe(true);
  });

  it('does not shoot through a block', () => {
    const walled: Colliders = {
      halfExtent: 30,
      blocks: [{ min: { x: -20, y: 0, z: -5 }, max: { x: 20, y: 10, z: -4 } }],
    };
    const { shots } = run(createDrones(at(0, 0), 0, DRONES), {
      steps: 5 * SECOND,
      who: owner(),
      targets: [enemyAt(0, 0, -8)],
      level: walled,
    });

    expect(shots).toHaveLength(0);
  });

  it('takes turns: one shot at a time, a volley gap apart', () => {
    const { shots } = run(createDrones(at(0, 0), 0, DRONES), {
      steps: 6 * SECOND,
      who: owner(),
      targets: [enemyAt(0, 0, -6)],
    });
    const gaps = shots.slice(1).map(({ step }, i) => (step - shots[i].step) * DT);

    // Six seconds of everyone in reach: a shot every volley gap, give or take one.
    expect(shots.length).toBeGreaterThanOrEqual(Math.floor(6 / DRONES.volleyGap) - 1);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(DRONES.volleyGap - DT / 2);
    expect(Math.max(...gaps)).toBeLessThan(DRONES.volleyGap + 3 * DT);
  });

  it('makes each drone wait out its own fire interval', () => {
    const { history, shots } = run(createDrones(at(0, 0), 0, DRONES), {
      steps: 6 * SECOND,
      who: owner(),
      targets: [enemyAt(0, 0, -6)],
    });
    const firedAt = new Map<number, number[]>();

    for (const [step, drones] of history.entries()) {
      for (const drone of drones) {
        if (drone.sinceShot === 0) {
          firedAt.set(drone.id, [...(firedAt.get(drone.id) ?? []), step]);
        }
      }
    }

    expect([...firedAt.keys()].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    expect([...firedAt.values()].flat()).toHaveLength(shots.length);

    for (const steps of firedAt.values()) {
      for (const [i, step] of steps.slice(1).entries()) {
        expect((step - steps[i]) * DT).toBeGreaterThanOrEqual(DRONES.fireInterval - DT / 2);
      }
    }
  });

  it('picks the nearest enemy in reach', () => {
    const near = enemyAt(1, 0, -5);
    const far = enemyAt(2, 0, 9);
    const { shots } = run(createDrones(at(0, 0), 0, DRONES), {
      steps: 4 * SECOND,
      who: owner(),
      targets: [far, near],
    });

    expect(shots.length).toBeGreaterThan(0);

    for (const { shot } of shots) {
      const toNear = distance(shot.origin, centerOf(near));
      const toFar = distance(shot.origin, centerOf(far));

      expect(shot.target).toEqual(toNear <= toFar ? centerOf(near) : centerOf(far));
    }
  });

  it('lands its shot on the enemy it aimed at, even at the edge of its range', () => {
    const enemy = enemyAt(4, 0, -(DRONE_ROUTES[0].radius + DRONES.range - 1));
    const { shots } = run(createDrones(at(0, 0), 0, DRONES), {
      steps: 30 * SECOND,
      who: owner(),
      targets: [enemy],
    });

    expect(shots.length).toBeGreaterThan(0);

    let flight = launch(EMPTY_FLIGHT, shots[0].shot, DRONE.shotSpeed).state;
    const hits: number[] = [];

    for (let step = 0; step < SECOND; step++) {
      const flown = stepFlight(flight, {
        level: open,
        dt: DT,
        targets: [enemy],
        lifetime: droneShotLifetime(DRONES),
      });
      flight = flown.state;
      hits.push(...flown.hits);
    }

    expect(hits).toEqual([4]);
  });

  it('turns to face its target, and looks where the owner looks without one', () => {
    const looking: DroneOwner = { position: at(0, 0), facing: 1.2, alive: true };
    const idle = run(createDrones(at(0, 0), 0, DRONES), { steps: 1, who: looking });

    expect(idle.drones.every((drone) => drone.facing === 1.2)).toBe(true);

    // Off along -z, in reach of all four: every drone looks (about) that way, whatever the
    // owner faces.
    const engaged = run(createDrones(at(0, 0), 0, DRONES), {
      steps: 1,
      who: looking,
      targets: [enemyAt(0, 0, -6)],
    });

    for (const drone of engaged.drones) {
      expect(drone.target).toBe(0);
      expect(Math.abs(Math.abs(drone.facing) - Math.PI)).toBeLessThan(0.5);
    }
  });
});

describe('an owner who is down', () => {
  const down = owner(0, 0, false);

  it('holds fire', () => {
    const { drones, shots } = run(createDrones(at(0, 0), 0, DRONES), {
      steps: 5 * SECOND,
      who: down,
      targets: [enemyAt(0, 0, -5)],
    });

    expect(shots).toHaveLength(0);
    expect(drones.every((drone) => drone.target === null)).toBe(true);
  });

  it('stops circling and sinks to wait beside the body', () => {
    const start = createDrones(at(0, 0), 0, DRONES);
    const { drones } = run(start, { steps: 3 * SECOND, who: down });

    for (const [i, drone] of drones.entries()) {
      expect(drone.angle).toBe(start[i].angle);
      expect(drone.position.y).toBeCloseTo(DRONE.restHeight, 1);
      expect(Math.hypot(drone.position.x, drone.position.z)).toBeCloseTo(
        DRONE_ROUTES[drone.id].radius,
        1,
      );
    }
  });
});

describe('tuning', () => {
  const tuned = (changes: Partial<DroneTuning>): DroneTuning => ({ ...DRONES, ...changes });

  function closestPair(drones: readonly Drone[]): number {
    let closest = Infinity;
    for (const [i, a] of drones.entries()) {
      for (const b of drones.slice(i + 1)) {
        closest = Math.min(closest, distance(a.position, b.position));
      }
    }
    return closest;
  }

  it('starts with as many drones as the tuning asks', () => {
    expect(createDrones(at(0, 0), 0, tuned({ count: 0 }))).toEqual([]);
    expect(createDrones(at(0, 0), 0, tuned({ count: 9 })).map((drone) => drone.id)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8,
    ]);
  });

  it('never lets two drones touch, even twelve of them sharing the four routes', () => {
    for (const count of [5, 8, 12]) {
      const tuning = tuned({ count });
      const { history } = run(createDrones(at(0, 0), 0, tuning), {
        steps: 20 * SECOND,
        who: owner(),
        targets: [],
        level: open,
        tuning,
      });

      for (const drones of history) {
        expect(closestPair(drones), `${count} drones`).toBeGreaterThan(DRONE.radius * 2);
      }
    }
  });

  it('spreads the drones on one route evenly round it', () => {
    const drones = createDrones(at(0, 0), 0, tuned({ count: 12 }));
    // Route 0 flies drones 0, 4 and 8: a third of a lap apart.
    const angles = [0, 4, 8].map((id) => drones[id].angle);
    const gap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

    expect(gap(angles[0], angles[1])).toBeCloseTo((Math.PI * 2) / 3);
    expect(gap(angles[1], angles[2])).toBeCloseTo((Math.PI * 2) / 3);
    expect(routeOf(8)).toBe(DRONE_ROUTES[0]);
  });

  it('circles faster or slower with the orbit speed, and holds still at 0', () => {
    const turned = (orbitSpeed: number) => {
      const tuning = tuned({ orbitSpeed });
      const start = createDrones(at(0, 0), 0, tuning);
      const { drones } = run(start, {
        steps: SECOND / 4,
        who: owner(),
        targets: [],
        level: open,
        tuning,
      });
      return Math.abs(drones[0].angle - start[0].angle);
    };

    expect(turned(0)).toBe(0);
    expect(turned(2)).toBeCloseTo(turned(1) * 2);
  });

  it('flies further out with a bigger orbit', () => {
    const tuning = tuned({ orbitSize: 1.6 });
    const { drones } = run(createDrones(at(0, 0), 0, tuning), {
      steps: 3 * SECOND,
      who: owner(),
      targets: [],
      level: open,
      tuning,
    });

    for (const drone of drones) {
      expect(Math.hypot(drone.position.x, drone.position.z)).toBeCloseTo(
        routeOf(drone.id).radius * 1.6,
        1,
      );
    }
  });

  it('reaches as far as its range', () => {
    const enemy = [enemyAt(0, 0, -16)];

    expect(
      run(createDrones(at(0, 0), 0, DRONES), { steps: 5 * SECOND, who: owner(), targets: enemy })
        .shots,
    ).toHaveLength(0);

    const far = tuned({ range: 20 });
    const { shots } = run(createDrones(at(0, 0), 0, far), {
      steps: 5 * SECOND,
      who: owner(),
      targets: enemy,
      level: open,
      tuning: far,
    });

    expect(shots.length).toBeGreaterThan(0);
  });

  it('flies a shot all the way to an enemy at the longest range there is', () => {
    const far = tuned({ range: 25 });
    const enemy = enemyAt(1, 0, -(DRONE_ROUTES[0].radius + 24));
    const { shots } = run(createDrones(at(0, 0), 0, far), {
      steps: 30 * SECOND,
      who: owner(),
      targets: [enemy],
      level: open,
      tuning: far,
    });

    expect(shots.length).toBeGreaterThan(0);

    let flight = launch(EMPTY_FLIGHT, shots[0].shot, DRONE.shotSpeed).state;
    const hits: number[] = [];
    for (let step = 0; step < SECOND; step++) {
      const flown = stepFlight(flight, {
        level: open,
        dt: DT,
        targets: [enemy],
        lifetime: droneShotLifetime(far),
      });
      flight = flown.state;
      hits.push(...flown.hits);
    }

    expect(hits).toEqual([1]);
  });

  it('fires together, not in turns, with no gap between turns', () => {
    const tuning = tuned({ volleyGap: 0 });
    const { shots } = run(createDrones(at(0, 0), 0, tuning), {
      steps: 1,
      who: owner(),
      targets: [enemyAt(0, 0, -6)],
      level: open,
      tuning,
    });

    expect(shots).toHaveLength(4);
  });

  it('goes by a new fire interval at once, not after the old one runs out', () => {
    const slow = tuned({ fireInterval: 6, volleyGap: 0 });
    const fast = tuned({ fireInterval: 0.5, volleyGap: 0 });
    const enemy = [enemyAt(0, 0, -6)];
    const fired = run(createDrones(at(0, 0), 0, slow), {
      steps: 1,
      who: owner(),
      targets: enemy,
      level: open,
      tuning: slow,
    });

    expect(fired.shots).toHaveLength(4);
    // Half a second later, under the fast tuning, they are ready again.
    expect(
      run(fired.drones, {
        steps: SECOND / 2 + 1,
        who: owner(),
        targets: enemy,
        level: open,
        tuning: fast,
      }).shots.length,
    ).toBe(4);
  });
});

describe('resizeDrones', () => {
  const flying = () =>
    run(createDrones(at(0, 0), 0, DRONES), {
      steps: SECOND,
      who: owner(),
      targets: [enemyAt(0, 0, -6)],
    }).drones;

  it('returns the same squad when the count is already right', () => {
    const drones = flying();

    expect(resizeDrones(drones, 4, owner())).toBe(drones);
  });

  it('adds new drones over the owner’s head, ready to fire, and keeps the others as they were', () => {
    const drones = flying();
    const grown = resizeDrones(drones, 6, owner(3, 1));

    expect(grown.map((drone) => drone.id)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const drone of grown.slice(0, 4)) {
      expect(drone.position).toEqual(drones[drone.id].position);
      expect(drone.sinceShot).toBe(drones[drone.id].sinceShot);
    }
    for (const drone of grown.slice(4)) {
      expect(drone.position).toEqual({ x: 3, y: DRONE.overhead, z: 1 });
      expect(drone).toMatchObject({ target: null, sinceShot: Infinity });
    }
  });

  it('spreads a route’s drones evenly again when one joins it', () => {
    const drones = flying();
    const grown = resizeDrones(drones, 5, owner());
    // Drone 4 shares route 0 with drone 0: half a lap round from it.
    const gap = Math.atan2(
      Math.sin(grown[4].angle - grown[0].angle),
      Math.cos(grown[4].angle - grown[0].angle),
    );

    expect(grown[0].angle).toBe(drones[0].angle);
    expect(Math.abs(gap)).toBeCloseTo(Math.PI);
  });

  it('drops the last drones when the squad shrinks', () => {
    const shrunk = resizeDrones(flying(), 2, owner());

    expect(shrunk.map((drone) => drone.id)).toEqual([0, 1]);
    expect(resizeDrones(shrunk, 0, owner())).toEqual([]);
  });

  it('does not change the squad it was given', () => {
    const drones = flying();
    const before = structuredClone(drones);

    resizeDrones(drones, 7, owner());
    resizeDrones(drones, 1, owner());

    expect(drones).toEqual(before);
  });
});
