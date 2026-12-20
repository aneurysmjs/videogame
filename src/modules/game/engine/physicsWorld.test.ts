import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import type {
  BallSpec,
  BodiesStep,
  BodyState,
  Membership,
  RodSpec,
} from '@/modules/game/lib/bodies';
import { PHYSICS } from '@/modules/game/lib/bodies';
import { type Colliders, type Vec3 } from '@/modules/game/lib/level';
import { facingAlong, length, rotate } from '@/modules/game/lib/vec3';

/** A point: `x` and `z` on the floor, `y` up. */
const at = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });

/**
 * The physics engine's world, run for real: Rapier's WebAssembly runs in Node as in a browser,
 * so these steps are the ones a game takes.
 */

/** An open floor 40 m across, a block 1 m high at x 4 to 6, and a wall 10 cm thin at x −12. */
const LEVEL: Colliders = {
  halfExtent: 20,
  blocks: [
    { min: { x: 4, y: 0, z: -1 }, max: { x: 6, y: 1, z: 1 } },
    { min: { x: -12.1, y: 0, z: -5 }, max: { x: -12, y: 6, z: 5 } },
  ],
};

const MEETS_LEVEL: Membership = { is: ['projectiles'], meets: ['level'] };

/** A grenade's size, at rest at the spawn. */
const BALL: BallSpec = {
  id: 1,
  position: { x: 0, y: 2, z: 0 },
  velocity: { x: 0, y: 0, z: 0 },
  radius: 0.1,
  mass: 0.25,
  restitution: 0,
  friction: 0.5,
  angularDamping: 0,
  rollingDrag: 0,
  gravityScale: 1,
  membership: MEETS_LEVEL,
  ccd: true,
};

let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

/** A world on `level`, freed when the test ends. */
function worldOn(level: Colliders = LEVEL): PhysicsWorld {
  const world = createPhysicsWorld(rapier, { level });
  onTestFinished(() => world.dispose());

  return world;
}

/** `steps` steps of `world`, each as it was told. */
function run(world: PhysicsWorld, steps: number): BodiesStep[] {
  return Array.from({ length: steps }, () => world.step());
}

/** Body `id` as `step` left it. */
function bodyIn(step: BodiesStep, id = 1): BodyState {
  const body = step.bodies.find((each) => each.id === id);
  if (!body) {
    throw new Error(`No body ${id} in the step.`);
  }

  return body;
}

function speedOf({ x, y, z }: Vec3): number {
  return Math.hypot(x, y, z);
}

describe('loadPhysics', () => {
  it('loads and starts Rapier once a page', async () => {
    expect(loadPhysics()).toBe(loadPhysics());
    expect(await loadPhysics()).toBe(rapier);
  });
});

describe('createPhysicsWorld', () => {
  it('pulls a body down as gravity does, along the ballistic curve', () => {
    const world = worldOn();
    world.add({ ...BALL, position: { x: 0, y: 10, z: 0 }, velocity: { x: 3, y: 0, z: 0 } });

    const steps = run(world, 30);
    const t = 30 * PHYSICS.timestep;
    const { position, velocity } = bodyIn(steps[29]);

    // Across: no drag, so exactly its speed times the time (to 32-bit floats).
    expect(position.x).toBeCloseTo(3 * t, 4);
    expect(velocity.y).toBeCloseTo(-PHYSICS.gravity * t, 3);
    // Down: the curve, within what one step's integration can be off by (g · dt · t).
    const curve = 10 - 0.5 * PHYSICS.gravity * t * t;
    expect(Math.abs(position.y - curve)).toBeLessThan(PHYSICS.gravity * PHYSICS.timestep * t);
  });

  it('pulls a body as much as its gravity scale says', () => {
    const world = worldOn();
    world.add({ ...BALL, position: { x: 0, y: 10, z: 0 }, gravityScale: 0.5 });

    const [last] = run(world, 30).slice(-1);

    expect(bodyIn(last).velocity.y).toBeCloseTo(-0.5 * PHYSICS.gravity * 30 * PHYSICS.timestep, 3);
  });

  it('brings a dropped body to rest on the floor, then to sleep', () => {
    const world = worldOn();
    world.add(BALL);

    const steps = run(world, 300);
    const settled = bodyIn(steps[119]);
    const last = bodyIn(steps[299]);

    expect(settled.position.y).toBeCloseTo(BALL.radius, 2);
    expect(speedOf(settled.velocity)).toBeLessThan(0.05);
    expect(last.asleep).toBe(true);
  });

  it('lands a body on a block, not through it', () => {
    const world = worldOn();
    world.add({ ...BALL, position: { x: 5, y: 3, z: 0 } });

    const [last] = run(world, 120).slice(-1);

    expect(bodyIn(last).position.y).toBeCloseTo(1 + BALL.radius, 2);
  });

  it('tells a body coming against the floor once, with how hard it came in', () => {
    const world = worldOn();
    world.add({ ...BALL, position: { x: 0, y: 5, z: 0 } });

    const touches = run(world, 90).flatMap((step) => step.touches);
    // It fell 4.9 m before touching.
    const landing = Math.sqrt(2 * PHYSICS.gravity * (5 - BALL.radius));

    expect(touches).toHaveLength(1);
    const [touch] = touches;
    expect(touch.id).toBe(1);
    expect(touch.touched).toEqual({ kind: 'level' });
    expect(touch.normal.y).toBeCloseTo(-1, 3);
    expect(touch.speed).toBeGreaterThan(landing * 0.9);
    expect(touch.speed).toBeLessThan(landing * 1.1);
    expect(touch.at.y).toBeCloseTo(0, 1);
  });

  it('bounces a body back as much as its restitution says', () => {
    const world = worldOn();
    world.add({ ...BALL, position: { x: 0, y: 5, z: 0 }, restitution: 0.5 });

    const steps = run(world, 150);
    const first = steps.findIndex((step) => step.touches.length > 0);
    const peak = Math.max(...steps.slice(first).map((step) => bodyIn(step).position.y));
    // Half the speed back up: a quarter of the height it fell.
    const expected = BALL.radius + 0.25 * (5 - BALL.radius);

    expect(first).toBeGreaterThan(0);
    expect(peak).toBeGreaterThan(expected * 0.85);
    expect(peak).toBeLessThan(expected * 1.15);
  });

  it('stops a fast body at a thin wall, however far a step takes it', () => {
    const world = worldOn();
    // 120 m/s is 2 m a step, against a wall 10 cm thin.
    world.add({ ...BALL, position: { x: 0, y: 3, z: 0 }, velocity: { x: -120, y: 0, z: 0 } });

    const steps = run(world, 30);
    const touch = steps.flatMap((step) => step.touches)[0];

    for (const step of steps) {
      expect(bodyIn(step).position.x).toBeGreaterThan(-12);
    }
    expect(touch.touched).toEqual({ kind: 'level' });
    expect(touch.normal.x).toBeCloseTo(-1, 3);
    expect(touch.speed).toBeCloseTo(120, 0);
  });

  it('holds a body that meets the edge inside the map, and lets one that meets the level alone over it', () => {
    const world = worldOn();
    const fast = { position: { x: 15, y: 0.5, z: 0 }, velocity: { x: 40, y: 2, z: 0 } };
    world.add({
      ...BALL,
      ...fast,
      id: 1,
      membership: { is: ['projectiles'], meets: ['level', 'edge'] },
    });
    world.add({ ...BALL, ...fast, id: 2, position: { x: 15, y: 0.5, z: 3 } });

    const steps = run(world, 120);
    for (const step of steps) {
      expect(bodyIn(step, 1).position.x).toBeLessThanOrEqual(LEVEL.halfExtent);
    }
    expect(bodyIn(steps.at(-1)!, 2).position.x).toBeGreaterThan(
      LEVEL.halfExtent + PHYSICS.edgeThickness,
    );
  });

  it('lets a body meet only what its membership says', () => {
    const world = worldOn();
    // A ghost meets nothing, and falls through the floor.
    world.add({ ...BALL, id: 1, membership: { is: ['projectiles'], meets: [] } });
    // Two balls meeting the level only fall through each other, onto it.
    world.add({ ...BALL, id: 2, position: { x: 8, y: 0.1, z: 0 } });
    world.add({ ...BALL, id: 3, position: { x: 8, y: 2, z: 0 } });
    // Two meeting each other too stack.
    const meetsBoth: Membership = { is: ['projectiles'], meets: ['level', 'projectiles'] };
    world.add({ ...BALL, id: 4, position: { x: -8, y: 0.1, z: 0 }, membership: meetsBoth });
    world.add({ ...BALL, id: 5, position: { x: -8, y: 2, z: 0 }, membership: meetsBoth });

    const steps = run(world, 90);
    const [last] = steps.slice(-1);
    const touches = steps.flatMap((step) => step.touches);

    expect(bodyIn(last, 1).position.y).toBeLessThan(-1);
    expect(bodyIn(last, 3).position.y).toBeCloseTo(BALL.radius, 1);
    expect(bodyIn(last, 5).position.y).toBeGreaterThan(3 * BALL.radius - 0.02);
    expect(touches).toContainEqual(
      expect.objectContaining({ id: 5, touched: { kind: 'body', id: 4 } }),
    );
    expect(touches).not.toContainEqual(
      expect.objectContaining({ id: 3, touched: { kind: 'body', id: 2 } }),
    );
  });

  it('takes a body out, and then tells nothing of it', () => {
    const world = worldOn();
    world.add(BALL);
    world.add({ ...BALL, id: 2, position: { x: 3, y: 2, z: 0 } });

    world.remove(1);
    world.remove(1);
    const step = world.step();

    expect(world.bodyCount()).toBe(1);
    expect(step.bodies.map(({ id }) => id)).toEqual([2]);
    // Its id is free again.
    world.add(BALL);
    expect(world.bodyCount()).toBe(2);
  });

  it('refuses a second body with an id already in it', () => {
    const world = worldOn();
    world.add(BALL);

    expect(() => world.add(BALL)).toThrow(/already/);
  });

  it('replays the same: the same bodies and steps give the same world', () => {
    function script(): BodiesStep[] {
      const world = worldOn();
      const steps: BodiesStep[] = [];
      for (let n = 0; n < 240; n++) {
        if (n % 20 === 0 && n < 200) {
          world.add({
            ...BALL,
            id: n,
            position: { x: -6 + n / 20, y: 1 + (n % 3), z: 0 },
            velocity: { x: 9 * Math.sin(n), y: 6, z: 7 * Math.cos(n) },
            restitution: 0.3,
            membership: { is: ['projectiles'], meets: ['level', 'projectiles'] },
          });
        }
        if (n === 150) {
          world.remove(60);
        }
        steps.push(world.step());
      }

      return steps;
    }

    expect(script()).toEqual(script());
  });

  it('drags a body only from its first touch on: its flight is a true arc', () => {
    const world = worldOn();
    world.add({
      ...BALL,
      position: { x: 0, y: 3, z: 0 },
      velocity: { x: 0, y: 0, z: 6 },
      rollingDrag: 5,
      friction: 0,
    });
    const steps = run(world, 120);
    const landed = steps.findIndex((step) => step.touches.length > 0);

    // Not slowed in the air at all…
    expect(bodyIn(steps[landed - 1]).velocity.z).toBe(6);
    // …and slowed on the floor, with no grip to do it, by 1 / (1 + 5 × the step) each step: Rapier's
    // damping.
    const later = bodyIn(steps[landed + 60]).velocity.z;
    expect(later).toBeCloseTo(6 / (1 + 5 * PHYSICS.timestep) ** 60, 4);
  });

  it('pushes a body by an impulse over its mass, waking it, and ignores one not there', () => {
    const world = worldOn();
    world.add({ ...BALL, id: 2, position: { x: -6, y: BALL.radius, z: 0 } });
    // The second comes to rest on the floor, and sleeps; the first is put high in the air.
    const [settled] = run(world, 240).slice(-1);
    expect(bodyIn(settled, 2).asleep).toBe(true);
    world.add({ ...BALL, position: { x: 0, y: 10, z: 0 } });

    world.push(1, { x: 1, y: 0, z: -0.5 });
    world.push(2, { x: 0, y: 2, z: 0 });
    world.push(99, { x: 5, y: 0, z: 0 });
    const pushed = world.step();
    const flying = bodyIn(pushed, 1);
    const woken = bodyIn(pushed, 2);

    // A quarter of a kilogram: four times the impulse, in metres a second.
    expect(flying.velocity.x).toBeCloseTo(4, 4);
    expect(flying.velocity.z).toBeCloseTo(-2, 4);
    expect(woken.asleep).toBe(false);
    expect(woken.velocity.y).toBeCloseTo(8 - PHYSICS.gravity * PHYSICS.timestep, 3);
    expect(pushed.bodies).toHaveLength(2);
  });

  it('stops a body at a mover in its way, and says which mover it met', () => {
    const world = worldOn();
    // An enemy's box, 2 m tall, across the way of a ball thrown along +x.
    world.place([{ id: 7, box: { min: at(2, -1), max: at(2.6, 1, 2) }, layer: 'enemies' }]);
    world.add({
      ...BALL,
      position: { x: 0, y: 1, z: 0 },
      velocity: { x: 12, y: 0, z: 0 },
      membership: { is: ['projectiles'], meets: ['level', 'enemies'] },
    });

    const steps = run(world, 30);
    const [touch] = steps.flatMap((step) => step.touches);

    expect(touch).toMatchObject({ id: 1, touched: { kind: 'mover', id: 7 } });
    expect(touch.normal.x).toBeCloseTo(1, 3);
    expect(touch.speed).toBeGreaterThan(11);
    // It never went into the box.
    expect(Math.max(...steps.map((step) => bodyIn(step).position.x))).toBeLessThan(
      2 - BALL.radius + 0.01,
    );
  });

  it('lets a body pass a mover it does not meet: her box, for her own grenade', () => {
    const world = worldOn();
    world.place([{ id: -1, box: { min: at(2, -1), max: at(2.6, 1, 2) }, layer: 'player' }]);
    world.add({
      ...BALL,
      position: { x: 0, y: 1, z: 0 },
      velocity: { x: 12, y: 0, z: 0 },
      membership: { is: ['projectiles'], meets: ['level', 'enemies'] },
    });

    const steps = run(world, 30);

    expect(
      steps.flatMap((step) => step.touches).filter(({ touched }) => touched.kind === 'mover'),
    ).toEqual([]);
    expect(bodyIn(steps[29]).position.x).toBeGreaterThan(3);
  });

  /** A rocket's size, flying along +x at 1 m up, its nose first: no gravity on it. */
  const ROD: RodSpec = {
    ...BALL,
    id: -1,
    position: { x: 0, y: 1, z: 0 },
    velocity: { x: 12, y: 0, z: 0 },
    gravityScale: 0,
    membership: { is: ['projectiles'], meets: ['level', 'player', 'enemies'] },
    halfLength: 0.5,
    orientation: facingAlong({ x: 1, y: 0, z: 0 }),
    ignores: null,
  };

  it('holds a rod as long as it is, along its nose: it stops with its nose at what it meets', () => {
    const world = worldOn();
    // An enemy's box across its way, its near face at x 2.
    world.place([{ id: 7, box: { min: at(2, -1), max: at(2.6, 1, 2) }, layer: 'enemies' }]);
    world.addRod(ROD);

    const steps = run(world, 30);
    const [touch] = steps.flatMap((step) => step.touches);

    expect(touch).toMatchObject({ id: -1, touched: { kind: 'mover', id: 7 } });
    expect(touch.normal.x).toBeCloseTo(1, 3);
    // Its middle never came nearer than half its length to the face.
    expect(Math.max(...steps.map((step) => bodyIn(step, -1).position.x))).toBeLessThan(
      2 - ROD.halfLength + 0.01,
    );
  });

  it('never lets a rod touch the mover it ignores, its shooter, but lets it touch the others on their side', () => {
    const world = worldOn();
    // Its shooter's box round where it starts, and an ally of theirs further on.
    world.place([
      { id: 3, box: { min: at(-0.4, -0.4), max: at(0.4, 0.4, 1.8) }, layer: 'enemies' },
      { id: 4, box: { min: at(4, -1), max: at(4.6, 1, 2) }, layer: 'enemies' },
    ]);
    world.addRod({ ...ROD, ignores: 3 });

    const touched = run(world, 30)
      .flatMap((step) => step.touches)
      .map(({ touched }) => touched);

    const movers = touched.flatMap((each) => (each.kind === 'mover' ? [each.id] : []));
    // Its ally, once or more as it settles against it; its shooter, never.
    expect(movers).toContain(4);
    expect(movers).not.toContain(3);
  });

  it('holds a body pointing where it is told, its spin stopped, and ignores an id not there', () => {
    const world = worldOn();
    world.addRod({ ...ROD, position: { x: 0, y: 3, z: 0 } });
    world.push(-1, { x: 0, y: 0, z: 0 });
    const up = facingAlong({ x: 0, y: 1, z: 0 });
    world.orient(-1, up);
    world.orient(99, up);

    const body = bodyIn(world.step(), -1);

    expect(rotate(body.orientation, { x: 0, y: 0, z: 1 }).y).toBeCloseTo(1, 5);
    expect(length(body.spin)).toBe(0);
  });

  it('moves a mover where it is placed, a jump of more than a metre at once', () => {
    const world = worldOn();
    const box = (x: number) => ({ min: at(x - 0.3, -0.3), max: at(x + 0.3, 0.3, 1) });
    world.place([{ id: 3, box: box(0), layer: 'enemies' }]);
    run(world, 2);
    // Walked a little, then sent across the map (a respawn): either way, a ball dropped over
    // where it is now lands on it, and one dropped over where it was falls to the floor.
    world.place([{ id: 3, box: box(0.1), layer: 'enemies' }]);
    run(world, 2);
    world.place([{ id: 3, box: box(-9), layer: 'enemies' }]);
    const meets: Membership = { is: ['projectiles'], meets: ['level', 'enemies'] };
    world.add({ ...BALL, id: 1, position: { x: -9, y: 2, z: 0 }, membership: meets });
    world.add({ ...BALL, id: 2, position: { x: 0.1, y: 2, z: 0 }, membership: meets });

    const [last] = run(world, 90).slice(-1);

    expect(bodyIn(last, 1).position.y).toBeCloseTo(1 + BALL.radius, 1);
    expect(bodyIn(last, 2).position.y).toBeCloseTo(BALL.radius, 1);
  });

  it('takes out a mover no longer given, and one whose box changed is built again', () => {
    const world = worldOn();
    const meets: Membership = { is: ['projectiles'], meets: ['level', 'enemies'] };
    world.place([
      { id: 1, box: { min: at(-0.3, -0.3), max: at(0.3, 0.3, 1) }, layer: 'enemies' },
      { id: 2, box: { min: at(-5.3, -0.3), max: at(-4.7, 0.3, 1) }, layer: 'enemies' },
    ]);
    world.step();
    // 1 is gone (down), 2 is ducking: half as tall.
    world.place([
      { id: 2, box: { min: at(-5.3, -0.3), max: at(-4.7, 0.3, 0.5) }, layer: 'enemies' },
    ]);
    world.add({ ...BALL, id: 1, position: { x: 0, y: 2, z: 0 }, membership: meets });
    world.add({ ...BALL, id: 2, position: { x: -5, y: 2, z: 0 }, membership: meets });

    const [last] = run(world, 90).slice(-1);

    expect(bodyIn(last, 1).position.y).toBeCloseTo(BALL.radius, 1);
    expect(bodyIn(last, 2).position.y).toBeCloseTo(0.5 + BALL.radius, 1);
  });

  it('draws its colliders as Rapier holds them, and draws no more once a body is taken out', () => {
    const world = worldOn();
    const level = world.debugLines();

    for (let id = 1; id <= 30; id += 1) {
      world.add({ ...BALL, id, position: at(id - 15, 0, 2) });
    }
    world.step();
    const full = world.debugLines();
    for (let id = 1; id <= 30; id += 1) {
      world.remove(id);
    }
    world.step();
    const empty = world.debugLines();

    expect(level.vertices.length).toBeGreaterThan(0);
    // Two points a segment, three numbers a point and four a colour.
    expect(level.vertices.length % 6).toBe(0);
    expect(level.colors.length / 4).toBe(level.vertices.length / 3);
    expect(full.vertices.length).toBeGreaterThan(level.vertices.length);
    // Nothing left of what was taken out: no collider stays in the world.
    expect(empty.vertices.length).toBe(level.vertices.length);
  });

  it('tells whoever watches each step as it was told, and stops when asked', () => {
    const world = worldOn();
    world.add(BALL);
    const heard: BodiesStep[] = [];
    const stop = world.watch((step) => heard.push(step));

    const told = run(world, 3);
    stop();
    world.step();

    expect(heard).toEqual(told);
    expect(heard).toHaveLength(3);
  });

  it('is freed once disposed, and refuses to be used after', () => {
    const world = createPhysicsWorld(rapier, { level: LEVEL });
    world.add(BALL);

    world.dispose();
    world.dispose();

    expect(() => world.step()).toThrow(/disposed/);
    expect(() => world.add(BALL)).toThrow(/disposed/);
    expect(() => world.place([])).toThrow(/disposed/);
    expect(() => world.push(1, { x: 0, y: 1, z: 0 })).toThrow(/disposed/);
    expect(() => world.debugLines()).toThrow(/disposed/);
  });
});
