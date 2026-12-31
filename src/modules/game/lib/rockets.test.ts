import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import type { BodiesPort, Mover } from '@/modules/game/lib/bodies';
import type { Burst } from '@/modules/game/lib/explosions';
import { TEST_ARMED_ROCKETS, TEST_ROCKETS } from '@/modules/game/lib/fixtures';
import type { FragmentSpec } from '@/modules/game/lib/fragments';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import {
  finsHold,
  fireRocket,
  motorBurning,
  motorBurns,
  NO_ROCKETS,
  ROCKET,
  ROCKET_MEMBERSHIP,
  type Rocket,
  type RocketDefinition,
  type RocketDefinitions,
  rocketImpulse,
  type Rockets,
  rodOf,
  sendRockets,
  stepRockets,
} from '@/modules/game/lib/rockets';
import { playerId } from '@/modules/game/lib/seats';
import { dot, facingAlong, length, rotate, scale, UNTURNED, ZERO } from '@/modules/game/lib/vec3';

const DT = 1 / 60;
const SPEED = 18;
const AHEAD: Vec3 = { x: 0, y: 0, z: 1 };
/** An open floor 120 m across. */
const OPEN: Colliders = { halfExtent: 60, blocks: [] };
/** The test launcher's rocket: 18 m/s out of the tube, 0.8 m long, 0.14 m wide. */
const ROCKET_OF: RocketDefinition = {
  weapon: 'launcher',
  speed: SPEED,
  reach: 0.4,
  radius: 0.07,
  launcher: TEST_ROCKETS,
};
/** The same rocket in no air, under no gravity, its motor never lit: it flies straight on. */
const COASTING: RocketDefinition = {
  ...ROCKET_OF,
  launcher: { ...TEST_ROCKETS, thrust: 0, dragCoefficient: 0, gravityScale: 0 },
};

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** A box `size` across, its middle at `middle`. */
function boxAt(middle: Vec3, size = 1): Box {
  const half = size / 2;

  return {
    min: vec(middle.x - half, middle.y - half, middle.z - half),
    max: vec(middle.x + half, middle.y + half, middle.z + half),
  };
}

/** An enemy to hit: a box 1 m across, its middle at `middle`. */
function enemyAt(id: number, middle: Vec3): Mover {
  return { id, box: boxAt(middle), layer: 'enemies' };
}

/** A wall 0.5 m thick across the way along +x, its near face at `x`. */
function wallAt(x: number): Box {
  return { min: vec(x, 0, -2), max: vec(x + 0.5, 3, 2) };
}

interface FiredParams {
  rocket?: RocketDefinition;
  from?: Vec3;
  toward?: Vec3;
}

/** One rocket fired by enemy 7, from (0, 1, 0) along +x unless given. */
function fired({ rocket = ROCKET_OF, from = vec(0, 1, 0), toward }: FiredParams = {}): Rockets {
  return fireRocket(NO_ROCKETS, {
    shot: { origin: from, target: toward ?? vec(from.x + 10, from.y, from.z) },
    rocket,
    by: 7,
  });
}

/** A rocket as it flies, with `changes`: the launcher's, along +x at 20 m/s, its motor burning. */
function flying(changes: Partial<Rocket> = {}): Rocket {
  return {
    id: 1,
    weapon: 'launcher',
    by: 7,
    phase: 'active',
    position: vec(0, 1, 0),
    velocity: vec(20, 0, 0),
    orientation: facingAlong(vec(1, 0, 0)),
    spin: ZERO,
    flown: 5,
    age: 0.5,
    burning: true,
    reach: 0.4,
    dud: null,
    ...changes,
  };
}

/** How hard the air drags on the launcher's rocket: newtons at 1 m/s (½ ρ C π r²). */
const DRAG = 0.5 * ROCKET.airDensity * TEST_ROCKETS.dragCoefficient * Math.PI * 0.07 ** 2;

describe('fireRocket', () => {
  it('sends a rocket from the muzzle toward the target, its nose that way, not yet in the world', () => {
    const [rocket] = fired().flying;

    expect(rocket.position).toEqual(vec(0, 1, 0));
    expect(rocket.velocity).toEqual(vec(SPEED, 0, 0));
    expect(rotate(rocket.orientation, AHEAD).x).toBeCloseTo(1, 9);
    expect(rocket).toMatchObject({
      id: 1,
      phase: 'created',
      flown: 0,
      age: 0,
      weapon: 'launcher',
      by: 7,
      reach: 0.4,
    });
    // It coasts out of the tube: its motor lights a moment later.
    expect(rocket.burning).toBe(false);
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

describe('rodOf', () => {
  it('makes a rocket a rod of its length and width, as heavy as its launcher says, that never meets who fired it', () => {
    const [rocket] = fired().flying;

    expect(rodOf(rocket, ROCKET_OF)).toMatchObject({
      id: -1,
      position: rocket.position,
      velocity: rocket.velocity,
      orientation: rocket.orientation,
      halfLength: 0.4,
      radius: 0.07,
      mass: TEST_ROCKETS.mass,
      gravityScale: TEST_ROCKETS.gravityScale,
      membership: ROCKET_MEMBERSHIP,
      ignores: 7,
      ccd: true,
    });
  });

  it('meets the level and everyone, and not the map’s edge', () => {
    expect(ROCKET_MEMBERSHIP.meets).toEqual(['level', 'player', 'enemies']);
  });
});

describe('motorBurning', () => {
  it('lights the motor once it is out of the tube, and burns it for as long as its launcher says', () => {
    const { motorDelay, motorBurn } = TEST_ROCKETS;

    expect(motorBurning(TEST_ROCKETS, 0)).toBe(false);
    expect(motorBurning(TEST_ROCKETS, motorDelay - 0.01)).toBe(false);
    expect(motorBurning(TEST_ROCKETS, motorDelay)).toBe(true);
    expect(motorBurning(TEST_ROCKETS, motorDelay + motorBurn - 0.01)).toBe(true);
    expect(motorBurning(TEST_ROCKETS, motorDelay + motorBurn)).toBe(false);
  });
});

describe('rocketImpulse', () => {
  it('pushes along its nose while its motor burns, whichever way it is going', () => {
    // Its nose up, going along +x: the motor pushes up, the air back along −x.
    const rocket = flying({ orientation: facingAlong(vec(0, 1, 0)) });
    const impulse = rocketImpulse(rocket, { definition: ROCKET_OF, dt: DT });

    expect(impulse.y).toBeCloseTo(TEST_ROCKETS.thrust * DT, 9);
    expect(impulse.x).toBeCloseTo(-DRAG * 20 * 20 * DT, 9);
  });

  it('drags it back against its going alone once its motor is out, four times as hard at twice the speed', () => {
    const at = (speed: number) =>
      rocketImpulse(flying({ age: 5, velocity: vec(0, 0, -speed) }), {
        definition: ROCKET_OF,
        dt: DT,
      });

    expect(at(20).x).toBeCloseTo(0, 9);
    expect(at(20).y).toBeCloseTo(0, 9);
    expect(at(20).z).toBeCloseTo(DRAG * 400 * DT, 9);
    expect(at(40).z).toBeCloseTo(4 * at(20).z, 9);
  });

  it('gives no push to one in no air with its motor out', () => {
    const rocket = flying({ age: 5 });

    expect(length(rocketImpulse(rocket, { definition: COASTING, dt: DT }))).toBe(0);
  });
});

describe('finsHold', () => {
  it('holds its nose into its flight', () => {
    const way = scale(vec(3, -1, 2), 1 / Math.hypot(3, -1, 2));
    const held = finsHold(flying({ velocity: scale(way, 30) }));

    expect(held).not.toBeNull();
    expect(dot(rotate(held ?? UNTURNED, AHEAD), way)).toBeCloseTo(1, 9);
  });

  it('holds nothing when it barely moves: its nose stays as it was', () => {
    expect(finsHold(flying({ velocity: vec(0, -ROCKET.finSpeed / 2, 0) }))).toBeNull();
  });
});

describe('sendRockets', () => {
  /** What `sendRockets` asks of the world, in order. */
  function sent(rocket: Rocket): string[] {
    const calls: string[] = [];
    const port: BodiesPort = {
      add: () => calls.push('add'),
      addRod: ({ id }) => calls.push(`add rod ${id}`),
      remove: (id) => calls.push(`remove ${id}`),
      orient: (id) => calls.push(`orient ${id}`),
      push: (id, impulse) => calls.push(`push ${id} ${impulse.y > 0 ? 'up' : 'level'}`),
      place: () => calls.push('place'),
      step: () => ({ bodies: [], touches: [] }),
    };
    sendRockets(
      { flying: [rocket], nextId: 2 },
      { port, dt: DT, definitions: { launcher: ROCKET_OF } },
    );

    return calls;
  }

  it('puts a rocket made since the last step into the world, its fins pointing it, and pushes it', () => {
    const [made] = fired().flying;

    expect(sent(made)).toEqual(['add rod -1', 'orient -1', 'push -1 level']);
  });

  it('lets a dud tumble: its fins hold nothing, and its motor pushes it along its nose, wherever that points', () => {
    // Going along +x, its nose turned up as it tumbles.
    const dud = flying({ dud: 0.5, orientation: facingAlong(vec(0, 1, 0)) });

    expect(sent(dud)).toEqual(['push -1 up']);
  });
});

describe('rockets in the physics engine’s world', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  function worldOn(level: Colliders = OPEN): PhysicsWorld {
    const world = createPhysicsWorld(rapier, { level });
    onTestFinished(() => world.dispose());

    return world;
  }

  interface FlyParams {
    level?: Colliders;
    movers?: readonly Mover[];
    definitions?: RocketDefinitions;
    /** Steps at most: fewer when every rocket has ended. */
    steps: number;
  }

  /** The rockets flown `steps` steps in a world of their own, and all that came of it. */
  function fly(state: Rockets, { level, movers = [], definitions, steps }: FlyParams) {
    const world = worldOn(level);
    const kinds = definitions ?? { launcher: ROCKET_OF };
    let rockets = state;
    const bursts: Burst[] = [];
    const ended: number[] = [];
    /** The first rocket after each step, while one flies. */
    const path: Rocket[] = [];
    for (let step = 0; step < steps && rockets.flying.length > 0; step++) {
      const flown = stepRockets(rockets, { port: world, dt: DT, movers, definitions: kinds });
      rockets = flown.state;
      bursts.push(...flown.bursts);
      ended.push(...flown.ended);
      path.push(...rockets.flying.slice(0, 1));
    }

    return { world, rockets, bursts, ended, path };
  }

  interface CoastParams {
    from?: Vec3;
    steps: number;
  }

  /** `rocket` fired along +x and flown `steps` steps, its range out of the way. */
  function coast(rocket: RocketDefinition, { from, steps }: CoastParams) {
    const far = { ...rocket, launcher: { ...rocket.launcher, range: 1000 } };

    return fly(fired({ rocket: far, from }), { definitions: { launcher: far }, steps });
  }

  it('goes into the world as it flies its first step, and flies straight on at its speed with nothing on it', () => {
    const { world, rockets, bursts } = coast(COASTING, { steps: 30 });
    const [rocket] = rockets.flying;

    expect(bursts).toEqual([]);
    expect(world.bodyCount()).toBe(1);
    expect(rocket.phase).toBe('active');
    // The world keeps its numbers in 32 bits.
    expect(rocket.position.x).toBeCloseTo(SPEED * 0.5, 4);
    expect(rocket.position.y).toBeCloseTo(1, 4);
    expect(rocket.flown).toBeCloseTo(SPEED * 0.5, 4);
    expect(rocket.age).toBeCloseTo(0.5, 9);
  });

  it('coasts out of the tube, then its motor takes it faster for as long as it burns, and no faster after', () => {
    const motor = { ...COASTING, launcher: { ...COASTING.launcher, thrust: TEST_ROCKETS.thrust } };
    const { path } = coast(motor, { steps: 90 });
    const speeds = path.map(({ velocity }) => length(velocity));
    const { thrust, mass, motorDelay, motorBurn } = TEST_ROCKETS;
    // A step's push either side of when it lights and when it goes out.
    const aStep = (thrust / mass) * DT;

    // 0.1 s out: as it left the tube, its motor not yet lit.
    expect(speeds[5]).toBeCloseTo(SPEED, 4);
    expect(path[5].burning).toBe(false);
    // Halfway through its burn: faster, and burning.
    expect(path[41].burning).toBe(true);
    expect(speeds[41]).toBeGreaterThan(SPEED + (thrust / mass) * 0.4);
    // Out: all its burn's push, and then no more.
    const burnt = SPEED + (thrust / mass) * motorBurn;
    const out = Math.ceil((motorDelay + motorBurn) / DT) + 2;
    expect(path[out].burning).toBe(false);
    expect(Math.abs(speeds[out] - burnt)).toBeLessThanOrEqual(aStep + 1e-6);
    expect(speeds[89]).toBeCloseTo(speeds[out], 4);
  });

  it('is slowed by the air as a rocket is: less the slower it goes', () => {
    const dragged = { ...COASTING, launcher: { ...COASTING.launcher, dragCoefficient: 0.4 } };
    const { path } = coast(dragged, { steps: 60 });
    const speed = length(path[59].velocity);

    // dv/dt = −(DRAG / m) v²: after a second, v₀ / (1 + DRAG v₀ / m).
    expect(speed).toBeCloseTo(SPEED / (1 + (DRAG * SPEED) / TEST_ROCKETS.mass), 2);
    expect(speed).toBeLessThan(SPEED);
  });

  it('falls as gravity pulls it, its fins holding its nose into its flight', () => {
    const falling = { ...COASTING, launcher: { ...COASTING.launcher, gravityScale: 0.4 } };
    const { path } = coast(falling, { from: vec(0, 5, 0), steps: 30 });
    const rocket = path[29];
    // The world's gravity, 25, at 0.4 of it: 10 m/s².
    const gravity = 10;

    expect(5 - rocket.position.y).toBeCloseTo(0.5 * gravity * 0.5 ** 2, 1);
    expect(rocket.velocity.y).toBeCloseTo(-gravity * 0.5, 4);
    // Its nose is where it went a step ago: the fins point it as each step begins.
    const nose = rotate(rocket.orientation, AHEAD);
    expect(dot(nose, rocket.velocity) / length(rocket.velocity)).toBeGreaterThan(0.9999);
    expect(nose.y).toBeLessThan(-0.2);
  });

  it('flies the launcher’s rocket as tuned: lit, pushed, dragged and falling, out past where it would coast', () => {
    const from = vec(0, 10, 0);
    const { path: tuned } = coast(ROCKET_OF, { from, steps: 60 });
    const { path: coasted } = coast(COASTING, { from, steps: 60 });

    expect(tuned[59].position.x).toBeGreaterThan(coasted[59].position.x + 10);
    expect(tuned[59].position.y).toBeLessThan(from.y - 1);
  });

  it('bursts against a block, put back off it along its way, and no part of it is ever in it', () => {
    const level = { ...OPEN, blocks: [wallAt(5)] };
    const { world, rockets, bursts, path } = fly(fired({ rocket: COASTING }), {
      level,
      definitions: { launcher: COASTING },
      steps: 30,
    });
    const furthest = Math.max(...path.map(({ position, reach }) => position.x + reach));

    expect(rockets.flying).toEqual([]);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].at.x).toBeCloseTo(5 - ROCKET.standOff, 1);
    expect(bursts[0]).toMatchObject({ weapon: 'launcher', by: 7, struck: null });
    expect(furthest).toBeLessThanOrEqual(5 + 0.01);
    expect(world.bodyCount()).toBe(0);
  });

  it('bursts on the floor', () => {
    const down = fired({ rocket: COASTING, toward: vec(2, 0, 0) });
    const { bursts } = fly(down, { definitions: { launcher: COASTING }, steps: 30 });

    expect(bursts).toHaveLength(1);
    expect(bursts[0].struck).toBeNull();
    expect(bursts[0].at.x).toBeGreaterThan(1);
    expect(bursts[0].at.x).toBeLessThan(2);
    // At its nose, just over the floor, put back up along its way.
    expect(bursts[0].at.y).toBeGreaterThan(0);
    expect(bursts[0].at.y).toBeLessThan(0.2);
  });

  it('bursts on its own where its range runs out, not a step later', () => {
    const steps = Math.ceil(TEST_ROCKETS.range / SPEED / DT) + 2;
    const { bursts, ended } = fly(fired({ rocket: COASTING }), {
      definitions: { launcher: COASTING },
      steps,
    });

    expect(bursts).toHaveLength(1);
    expect(bursts[0].at.x).toBeGreaterThanOrEqual(TEST_ROCKETS.range);
    expect(bursts[0].at.x).toBeLessThan(TEST_ROCKETS.range + SPEED * DT);
    expect(bursts[0].struck).toBeNull();
    expect(ended).toEqual([1]);
  });

  it('flies on over the edge of the map, and bursts where its range runs out beyond it', () => {
    const small: Colliders = { halfExtent: 5, blocks: [] };
    const steps = Math.ceil(TEST_ROCKETS.range / SPEED / DT) + 2;
    const { bursts, path } = fly(fired({ rocket: COASTING }), {
      level: small,
      definitions: { launcher: COASTING },
      steps,
    });
    const beyond = Math.max(...path.map(({ position }) => position.x));

    // The edge bounds the people; a rocket goes as far as its range, nothing at the edge to meet.
    expect(beyond).toBeGreaterThan(small.halfExtent + 10);
    expect(bursts).toHaveLength(1);
    expect(bursts[0].at.x).toBeGreaterThanOrEqual(TEST_ROCKETS.range);
    expect(bursts[0].struck).toBeNull();
  });

  it('is gone once it falls past the map, and nothing bursts', () => {
    // Off a map 6 m across, falling at 50 m/s².
    const heavy = { ...COASTING, launcher: { ...COASTING.launcher, gravityScale: 2 } };
    const { bursts, ended, world } = fly(fired({ rocket: heavy, from: vec(2, 1, 0) }), {
      level: { halfExtent: 3, blocks: [] },
      definitions: { launcher: heavy },
      steps: 120,
    });

    expect(bursts).toEqual([]);
    expect(ended).toEqual([1]);
    expect(world.bodyCount()).toBe(0);
  });

  it('hits whoever is in its way square, but never the one who fired it', () => {
    const shooter = enemyAt(7, vec(2, 1, 0));
    const victim = enemyAt(3, vec(6, 1, 0));
    const { bursts } = fly(fired({ rocket: COASTING }), {
      movers: [shooter, victim],
      definitions: { launcher: COASTING },
      steps: 30,
    });

    expect(bursts).toHaveLength(1);
    expect(bursts[0].struck).toBe(3);
    expect(bursts[0].at.x).toBeCloseTo(5.5 - ROCKET.standOff, 1);
  });

  it('hits her, the player, by her own id', () => {
    const her: Mover = { id: playerId(0), box: boxAt(vec(6, 1, 0)), layer: 'player' };
    const { bursts } = fly(fired({ rocket: COASTING }), {
      movers: [her],
      definitions: { launcher: COASTING },
      steps: 30,
    });

    expect(bursts.map(({ struck }) => struck)).toEqual([playerId(0)]);
  });

  it('says which ended, and none bursts twice', () => {
    const { bursts, ended, world } = fly(fired({ rocket: COASTING }), {
      level: { ...OPEN, blocks: [wallAt(5)] },
      definitions: { launcher: COASTING },
      steps: 60,
    });

    expect(ended).toEqual([1]);
    expect(bursts).toHaveLength(1);
    expect(world.bodyCount()).toBe(0);
  });

  it('bursts once, at the first it meets in one step, at its nose, however fast it goes', () => {
    // So fast that one step sweeps it 10 m: past everything at once, but for the world's sweep.
    const fast: RocketDefinition = { ...COASTING, weapon: 'fast', speed: 600 };
    /** A fast rocket along +x from (0, 1, 0), among `blocks` and `movers`. */
    const shoot = (blocks: Box[], movers: Mover[]) =>
      fly(fired({ rocket: fast }), {
        level: { ...OPEN, blocks },
        movers,
        definitions: { fast },
        steps: 3,
      });

    // Someone before a wall, a wall before someone, and the nearer of two, the further listed first.
    const before = shoot([wallAt(6)], [enemyAt(3, vec(4, 1, 0))]);
    const behind = shoot([wallAt(3)], [enemyAt(3, vec(6, 1, 0))]);
    const nearer = shoot([], [enemyAt(4, vec(7, 1, 0)), enemyAt(3, vec(4, 1, 0))]);

    for (const flown of [before, behind, nearer]) {
      expect(flown.bursts).toHaveLength(1);
      expect(flown.ended).toEqual([1]);
      expect(flown.rockets.flying).toEqual([]);
    }
    expect(before.bursts[0].struck).toBe(3);
    expect(before.bursts[0].at.x).toBeCloseTo(3.5 - ROCKET.standOff, 1);
    expect(behind.bursts[0].struck).toBeNull();
    expect(behind.bursts[0].at.x).toBeCloseTo(3 - ROCKET.standOff, 1);
    expect(nearer.bursts[0].struck).toBe(3);
    expect(nearer.bursts[0].at.x).toBeCloseTo(3.5 - ROCKET.standOff, 1);
  });

  describe('with a fuze that arms 5 m out of the tube', () => {
    /** The coasting rocket, its fuze arming as `TEST_ARMED_ROCKETS`'s does. */
    const ARMED: RocketDefinition = {
      ...COASTING,
      launcher: { ...COASTING.launcher, armDistance: TEST_ARMED_ROCKETS.armDistance },
    };

    it('bursts on what it meets once it has armed', () => {
      const { bursts } = fly(fired({ rocket: ARMED }), {
        level: { ...OPEN, blocks: [wallAt(6)] },
        definitions: { launcher: ARMED },
        steps: 60,
      });

      expect(bursts).toHaveLength(1);
      expect(bursts[0].at.x).toBeCloseTo(6 - ROCKET.standOff, 1);
    });

    it('bounces off what it meets before it has armed, a dud: it never bursts, and is gone a few seconds later', () => {
      const { bursts, ended, path, world } = fly(fired({ rocket: ARMED }), {
        level: { ...OPEN, blocks: [wallAt(3)] },
        definitions: { launcher: ARMED },
        steps: 60 * (ROCKET.dudLife + 1),
      });
      const went = path.findIndex(({ dud }) => dud !== null);
      const last = path.at(-1)!;

      expect(bursts).toEqual([]);
      expect(ended).toEqual([1]);
      expect(world.bodyCount()).toBe(0);
      // Its nose at the wall when it went dud, then back off it.
      expect(path[went].position.x + path[went].reach).toBeCloseTo(3, 1);
      expect(path[went + 10].velocity.x).toBeLessThan(0);
      // Its time up, to the step.
      expect(path.length - went).toBe(Math.round(ROCKET.dudLife / DT));
      expect(last.dud).toBeCloseTo(ROCKET.dudLife - DT, 6);
    });

    it('is heard knocking against what it bounces off', () => {
      const world = worldOn({ ...OPEN, blocks: [wallAt(3)] });
      let rockets = fired({ rocket: ARMED });
      const knocks = [];
      for (let n = 0; n < 30; n++) {
        const stepped = stepRockets(rockets, {
          port: world,
          dt: DT,
          movers: [],
          definitions: { launcher: ARMED },
        });
        rockets = stepped.state;
        knocks.push(...stepped.knocks);
      }

      expect(knocks.length).toBeGreaterThan(0);
      expect(knocks[0].speed).toBeGreaterThan(SPEED / 2);
      expect(knocks[0].mass).toBe(TEST_ROCKETS.mass);
    });

    it('hurts whoever it hits before it arms with the blow alone, once, and never bursts', () => {
      const world = worldOn();
      let rockets = fired({ rocket: ARMED });
      const hits = [];
      const bursts = [];
      // Someone 2 m off, and another it may tumble on to.
      const movers = [enemyAt(3, vec(2.5, 1, 0)), enemyAt(4, vec(1.5, 1, 1.2))];
      for (let n = 0; n < 60 * ROCKET.dudLife; n++) {
        const stepped = stepRockets(rockets, {
          port: world,
          dt: DT,
          movers,
          definitions: { launcher: ARMED },
        });
        rockets = stepped.state;
        hits.push(...stepped.hits);
        bursts.push(...stepped.bursts);
      }

      expect(bursts).toEqual([]);
      expect(hits).toHaveLength(1);
      expect(hits[0]).toMatchObject({ weapon: 'launcher', by: 7, struck: 3 });
      expect(hits[0].at.x).toBeCloseTo(2, 0);
    });
  });

  it('loses one whose weapon fires no rockets: it never goes into the world, and nothing bursts', () => {
    const { rockets, bursts, ended, world } = fly(fired(), { definitions: {}, steps: 1 });

    expect(rockets.flying).toEqual([]);
    expect(bursts).toEqual([]);
    expect(ended).toEqual([1]);
    expect(world.bodyCount()).toBe(0);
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
