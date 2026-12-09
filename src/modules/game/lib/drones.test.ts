import { describe, expect, it } from 'vitest';
import {
  createDrones,
  DRONE,
  DRONE_ROUTES,
  type Drone,
  type DroneOwner,
  stepDrones,
} from '@/modules/game/lib/drones';
import { enemyBox, type Target } from '@/modules/game/lib/enemies';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import { MOVEMENT, playerBox } from '@/modules/game/lib/physics';
import { EMPTY_FLIGHT, launch, type Shot, stepFlight } from '@/modules/game/lib/shooting';

const DT = 1 / 60;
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
  steps: number,
  who: DroneOwner | ((step: number) => DroneOwner) = owner(),
  targets: readonly Target[] = [],
  level: Colliders = open,
) {
  let next = drones;
  const history: Drone[][] = [];
  const shots: { step: number; shot: Shot }[] = [];

  for (let step = 0; step < steps; step++) {
    const result = stepDrones(
      next,
      typeof who === 'function' ? who(step) : who,
      targets,
      level,
      DT,
    );
    next = result.drones;
    history.push(next);
    shots.push(...result.shots.map((shot) => ({ step, shot })));
  }

  return { drones: next, history, shots };
}

describe('createDrones', () => {
  it('gives the owner four drones, one per route, spread round them', () => {
    const drones = createDrones(at(3, -2));

    expect(drones.map((drone) => drone.id)).toEqual([0, 1, 2, 3]);
    expect(new Set(drones.map((drone) => drone.angle)).size).toBe(4);

    for (const drone of drones) {
      const route = DRONE_ROUTES[drone.id];

      expect(Math.hypot(drone.position.x - 3, drone.position.z + 2)).toBeCloseTo(route.radius);
      expect(drone).toMatchObject({ target: null, cooldown: 0 });
    }
  });
});

describe('flying round the owner', () => {
  it('keeps each drone on its own lap round an owner standing still', () => {
    const { history } = run(createDrones(at(0, 0)), 20 * SECOND);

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
    const start = createDrones(at(0, 0));
    const { drones } = run(start, SECOND / 2);
    const turned = drones.map((drone, i) => {
      const before = Math.atan2(start[i].position.x, start[i].position.z);
      const after = Math.atan2(drone.position.x, drone.position.z);

      return Math.atan2(Math.sin(after - before), Math.cos(after - before));
    });

    expect(turned.map(Math.sign)).toEqual([1, -1, 1, -1]);
    expect(new Set(turned.map((angle) => Math.abs(angle).toFixed(2))).size).toBe(4);
  });

  it('never lets two drones touch', () => {
    const { history } = run(createDrones(at(0, 0)), 60 * SECOND);

    for (const drones of history) {
      for (const [i, a] of drones.entries()) {
        for (const b of drones.slice(i + 1)) {
          expect(distance(a.position, b.position)).toBeGreaterThan(DRONE.radius * 2);
        }
      }
    }
  });

  it('keeps up with an owner running at full speed', () => {
    const running = (step: number) => owner(-20 + step * MOVEMENT.speed * DT, 0);
    const { history } = run(createDrones(at(-20, 0)), 6 * SECOND, running);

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
    const { drones } = run(createDrones(at(0, 0)), 2 * SECOND, up);

    for (const drone of drones) {
      const route = DRONE_ROUTES[drone.id];

      expect(drone.position.y).toBeGreaterThan(4 + route.height - route.rise - 0.05);
    }
  });

  it('does not change the drones it was given', () => {
    const drones = createDrones(at(0, 0));
    const before = structuredClone(drones);

    stepDrones(drones, owner(2, 2), [enemyAt(0, 0, -5)], open, DT);

    expect(drones).toEqual(before);
  });
});

describe('near blocks', () => {
  // A tall wall right beside the owner, who stands touching it.
  const wall: Box = { min: { x: 1, y: 0, z: -10 }, max: { x: 2, y: 6, z: 10 } };
  const walled: Colliders = { halfExtent: 30, blocks: [wall] };
  const beside = owner(0.6, 0);

  it('tucks in rather than fly through a wall beside the owner', () => {
    const { history } = run(createDrones(beside.position), 20 * SECOND, beside, [], walled);

    for (const drones of history.slice(SECOND)) {
      for (const drone of drones) {
        expect(drone.position.x).toBeLessThan(wall.min.x - DRONE.radius);
      }
    }
  });

  it('still flies its whole lap on the open side', () => {
    const { history } = run(createDrones(beside.position), 20 * SECOND, beside, [], walled);
    const furthest = Math.min(...history.flat().map((drone) => drone.position.x));

    expect(furthest).toBeLessThan(beside.position.x - 2.3);
  });

  it('stays clear of the owner’s body when tucked in', () => {
    const { history } = run(createDrones(beside.position), 20 * SECOND, beside, [], walled);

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
    const { drones, shots } = run(createDrones(at(0, 0)), 1, owner(), [enemy]);

    expect(shots).toHaveLength(1);
    expect(shots[0].shot.target).toEqual(centerOf(enemy));

    const shooter = drones.find((drone) => drone.cooldown === DRONE.fireInterval);

    expect(shooter).toMatchObject({ target: 7 });
    expect(shots[0].shot.origin).toEqual(shooter?.position);
  });

  it('leaves an enemy out of range alone', () => {
    const { drones, shots } = run(createDrones(at(0, 0)), 5 * SECOND, owner(), [
      enemyAt(0, 0, -20),
    ]);

    expect(shots).toHaveLength(0);
    expect(drones.every((drone) => drone.target === null)).toBe(true);
  });

  it('does not shoot through a block', () => {
    const walled: Colliders = {
      halfExtent: 30,
      blocks: [{ min: { x: -20, y: 0, z: -5 }, max: { x: 20, y: 10, z: -4 } }],
    };
    const { shots } = run(createDrones(at(0, 0)), 5 * SECOND, owner(), [enemyAt(0, 0, -8)], walled);

    expect(shots).toHaveLength(0);
  });

  it('takes turns: one shot at a time, a volley gap apart', () => {
    const { shots } = run(createDrones(at(0, 0)), 6 * SECOND, owner(), [enemyAt(0, 0, -6)]);
    const gaps = shots.slice(1).map(({ step }, i) => (step - shots[i].step) * DT);

    // Six seconds of everyone in reach: a shot every volley gap, give or take one.
    expect(shots.length).toBeGreaterThanOrEqual(Math.floor(6 / DRONE.volleyGap) - 1);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(DRONE.volleyGap - DT / 2);
    expect(Math.max(...gaps)).toBeLessThan(DRONE.volleyGap + 3 * DT);
  });

  it('makes each drone wait out its own fire interval', () => {
    const { history, shots } = run(createDrones(at(0, 0)), 6 * SECOND, owner(), [
      enemyAt(0, 0, -6),
    ]);
    const firedAt = new Map<number, number[]>();

    for (const [step, drones] of history.entries()) {
      for (const drone of drones) {
        if (drone.cooldown === DRONE.fireInterval) {
          firedAt.set(drone.id, [...(firedAt.get(drone.id) ?? []), step]);
        }
      }
    }

    expect([...firedAt.keys()].sort((a, b) => a - b)).toEqual([0, 1, 2, 3]);
    expect([...firedAt.values()].flat()).toHaveLength(shots.length);

    for (const steps of firedAt.values()) {
      for (const [i, step] of steps.slice(1).entries()) {
        expect((step - steps[i]) * DT).toBeGreaterThanOrEqual(DRONE.fireInterval - DT / 2);
      }
    }
  });

  it('picks the nearest enemy in reach', () => {
    const near = enemyAt(1, 0, -5);
    const far = enemyAt(2, 0, 9);
    const { shots } = run(createDrones(at(0, 0)), 4 * SECOND, owner(), [far, near]);

    expect(shots.length).toBeGreaterThan(0);

    for (const { shot } of shots) {
      const toNear = distance(shot.origin, centerOf(near));
      const toFar = distance(shot.origin, centerOf(far));

      expect(shot.target).toEqual(toNear <= toFar ? centerOf(near) : centerOf(far));
    }
  });

  it('lands its shot on the enemy it aimed at, even at the edge of its range', () => {
    const enemy = enemyAt(4, 0, -(DRONE_ROUTES[0].radius + DRONE.range - 1));
    const { shots } = run(createDrones(at(0, 0)), 30 * SECOND, owner(), [enemy]);

    expect(shots.length).toBeGreaterThan(0);

    let flight = launch(EMPTY_FLIGHT, shots[0].shot, DRONE.shotSpeed).state;
    const hits: number[] = [];

    for (let step = 0; step < SECOND; step++) {
      const flown = stepFlight(flight, open, DT, [enemy], DRONE.shotLifetime);
      flight = flown.state;
      hits.push(...flown.hits);
    }

    expect(hits).toEqual([4]);
  });

  it('turns to face its target, and looks where the owner looks without one', () => {
    const looking: DroneOwner = { position: at(0, 0), facing: 1.2, alive: true };
    const idle = run(createDrones(at(0, 0)), 1, looking);

    expect(idle.drones.every((drone) => drone.facing === 1.2)).toBe(true);

    // Off along -z, in reach of all four: every drone looks (about) that way, whatever the
    // owner faces.
    const engaged = run(createDrones(at(0, 0)), 1, looking, [enemyAt(0, 0, -6)]);

    for (const drone of engaged.drones) {
      expect(drone.target).toBe(0);
      expect(Math.abs(Math.abs(drone.facing) - Math.PI)).toBeLessThan(0.5);
    }
  });
});

describe('an owner who is down', () => {
  const down = owner(0, 0, false);

  it('holds fire', () => {
    const { drones, shots } = run(createDrones(at(0, 0)), 5 * SECOND, down, [enemyAt(0, 0, -5)]);

    expect(shots).toHaveLength(0);
    expect(drones.every((drone) => drone.target === null)).toBe(true);
  });

  it('stops circling and sinks to wait beside the body', () => {
    const start = createDrones(at(0, 0));
    const { drones } = run(start, 3 * SECOND, down);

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
