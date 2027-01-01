import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import {
  type BallSpec,
  type BodiesPort,
  type BodyState,
  interactionGroups,
  interacts,
  LEVEL_MEMBERSHIP,
  type Membership,
  type Mover,
  PHYSICS,
  type Touch,
} from '@/modules/game/lib/bodies';
import { STEP } from '@/modules/game/lib/clock';
import type { Burst } from '@/modules/game/lib/explosions';
import { TEST_GRENADE_LAUNCHER, TEST_GRENADES, TEST_WIELDERS } from '@/modules/game/lib/fixtures';
import {
  arcAhead,
  burstsOn,
  type Detonation,
  flyGrenades,
  GRENADE,
  type GrenadeDefinition,
  type GrenadeDefinitions,
  type GrenadeKnock,
  type Grenades,
  type GrenadeTuning,
  grenadeMembership,
  launchGrenade,
  lobShot,
  lobVelocity,
  NO_GRENADES,
} from '@/modules/game/lib/grenades';
import type { Colliders, Vec3 } from '@/modules/game/lib/level';
import { playerId } from '@/modules/game/lib/seats';
import { dot, length, sub, UNTURNED, unit, ZERO } from '@/modules/game/lib/vec3';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

const WEAPON = TEST_GRENADE_LAUNCHER.id;

/** What the test launcher fires, as its fixture is. */
const THE_GRENADE: GrenadeDefinition = {
  weapon: WEAPON,
  speed: TEST_GRENADE_LAUNCHER.tuning.speed,
  grenade: TEST_GRENADES,
};

/** The test launcher's grenades, set to go off as `detonation` says. */
const tunedAs = (
  detonation: Detonation,
  more: Partial<GrenadeTuning> = {},
): GrenadeDefinitions => ({
  [WEAPON]: { ...THE_GRENADE, grenade: { ...TEST_GRENADES, detonation, ...more } },
});

/** Where a grenade sent from `from` at `velocity` is after `t` seconds, under `gravity`. */
interface FlightParams {
  /** Seconds since it left. */
  t: number;
  gravity: number;
}

function flight(from: Vec3, velocity: Vec3, { t, gravity }: FlightParams): Vec3 {
  return {
    x: from.x + velocity.x * t,
    y: from.y + velocity.y * t - (gravity * t * t) / 2,
    z: from.z + velocity.z * t,
  };
}

/** Where a grenade sent at `velocity` from `from` comes back down through `to`'s height. */
interface LandingParams {
  /** The point whose height it comes back down through. */
  to: Vec3;
  gravity: number;
}

function landing(from: Vec3, velocity: Vec3, { to, gravity }: LandingParams): Vec3 {
  const across = Math.hypot(to.x - from.x, to.z - from.z);
  const flat = Math.hypot(velocity.x, velocity.z);

  return flight(from, velocity, { t: across / flat, gravity });
}

describe('lobVelocity', () => {
  const from = vec(0, 1.5, 0);
  const gravity = PHYSICS.gravity;

  it('lands it on the point, at the speed it is given, on the low arc of the two', () => {
    for (const to of [vec(10, 0, -6), vec(-4, 0, 3), vec(2, 3, 20), vec(0.5, 0, -1)]) {
      const velocity = lobVelocity({ from, to, speed: 25, gravity });
      const down = landing(from, velocity, { to, gravity });

      expect(length(velocity)).toBeCloseTo(25, 9);
      expect(down.x).toBeCloseTo(to.x, 9);
      expect(down.y).toBeCloseTo(to.y, 9);
      expect(down.z).toBeCloseTo(to.z, 9);
      // The low arc: under 45°, whichever way it goes.
      expect(velocity.y).toBeLessThan(Math.hypot(velocity.x, velocity.z));
    }
  });

  it('sends one out of reach at 45°, toward it: its longest, and it falls short', () => {
    const to = vec(60, 0, 0);
    const velocity = lobVelocity({ from, to, speed: 25, gravity });
    const down = landing(from, velocity, { to: { ...to, x: 1 }, gravity });

    expect(velocity.y).toBeCloseTo(velocity.x, 9);
    expect(velocity.z).toBeCloseTo(0, 9);
    // Back at the floor some 26 m out, not 60.
    expect(flight(from, velocity, { t: 2.2, gravity }).y).toBeLessThan(0);
    expect(down.x).toBeLessThan(60);
  });

  it('sends one straight at a point straight over or under it, and with no gravity', () => {
    expect(lobVelocity({ from, to: vec(0, 9, 0), speed: 20, gravity })).toEqual(vec(0, 20, 0));
    expect(lobVelocity({ from, to: vec(3, 1.5, 4), speed: 10, gravity: 0 })).toEqual(vec(6, 0, 8));
  });
});

describe('lobShot', () => {
  const { hold } = TEST_WIELDERS.player;
  const feet = vec(0, 0, 6);
  const target = vec(-6, 0, -4);

  it('sends it from her weapon’s muzzle, pointed up the arc that lands it on the crosshair', () => {
    const shot = lobShot({ feet, target, hold, speed: 25, gravity: PHYSICS.gravity });
    const barrel = unit(sub(shot.aim, shot.origin))!;
    const way = unit(shot.velocity)!;

    expect(length(shot.velocity)).toBeCloseTo(25, 9);
    const down = landing(shot.origin, shot.velocity, { to: target, gravity: PHYSICS.gravity });
    expect(down.x).toBeCloseTo(target.x, 9);
    expect(down.z).toBeCloseTo(target.z, 9);
    // The barrel is along the way it leaves, within a degree or two.
    expect(Math.acos(Math.min(1, dot(barrel, way)))).toBeLessThan(0.05);
    // Up: an arc, not a shot at the floor.
    expect(shot.velocity.y).toBeGreaterThan(0);
    // From about where she holds it.
    expect(shot.origin.y - feet.y).toBeGreaterThan(hold.height);
  });
});

describe('arcAhead', () => {
  const gravity = PHYSICS.gravity;
  /** A wall across the way along x, from 1 to 1.6 m. */
  const wall = { min: vec(1, 0, -3), max: vec(1.6, 2.6, 3) };

  it('follows the arc its weight gives it, and stops on the floor', () => {
    const from = vec(0, 1, 0);
    const velocity = vec(4, 5, 0);
    const points = arcAhead({ from, velocity, gravity, blocks: [], seconds: 1.5 });
    const t = 3 / GRENADE.arcSteps;

    expect(points[3].x).toBeCloseTo(velocity.x * t, 9);
    expect(points[3].y).toBeCloseTo(from.y + velocity.y * t - (gravity * t * t) / 2, 9);
    // It lands, and goes no further.
    expect(points.at(-1)?.y).toBeCloseTo(0, 9);
    expect(points.slice(0, -1).every(({ y }) => y > 0)).toBe(true);
  });

  it('ends on a block in its way', () => {
    const velocity = vec(10, 2, 0);
    const points = arcAhead({
      from: vec(-2, 1.5, 0),
      velocity,
      gravity,
      blocks: [wall],
      seconds: 1.5,
    });

    expect(points.length).toBeGreaterThan(1);
    expect(points.at(-1)!.x).toBeCloseTo(wall.min.x, 9);
  });

  it('goes no further than its seconds', () => {
    const points = arcAhead({
      from: vec(0, 1, 0),
      velocity: vec(0, 20, 0),
      gravity,
      blocks: [],
      seconds: 0.5,
    });

    expect(points).toHaveLength(1 + 0.5 * GRENADE.arcSteps);
  });
});

describe('launchGrenade', () => {
  it('makes a grenade not yet in the world, and the next one another', () => {
    const launched = (state: Grenades) =>
      launchGrenade(state, {
        from: vec(0, 1.5, 0),
        velocity: vec(0, 0, -10),
        grenade: THE_GRENADE,
        by: playerId(0),
      });
    const twice = launched(launched(NO_GRENADES));

    expect(twice.flying.map(({ id, phase }) => [id, phase])).toEqual([
      [1, 'created'],
      [2, 'created'],
    ]);
    expect(twice.nextId).toBe(3);
    expect(twice.flying[0]).toMatchObject({ fuse: 3, spin: ZERO, asleep: false });
  });
});

describe('grenadeMembership', () => {
  const mover = (layer: 'player' | 'enemies'): number =>
    interactionGroups({ is: [layer], meets: ['projectiles'] } satisfies Membership);

  it('meets the level and the other side, never its own side nor another grenade', () => {
    const hers = interactionGroups(grenadeMembership(playerId(0)));
    const theirs = interactionGroups(grenadeMembership(4));

    expect(interacts(hers, interactionGroups(LEVEL_MEMBERSHIP))).toBe(true);
    expect(interacts(hers, mover('enemies'))).toBe(true);
    expect(interacts(hers, mover('player'))).toBe(false);
    expect(interacts(hers, hers)).toBe(false);
    expect(interacts(theirs, mover('player'))).toBe(true);
    expect(interacts(theirs, mover('enemies'))).toBe(false);
  });

  it("takes any player's grenade for a player's, whatever her seat", () => {
    expect(grenadeMembership(playerId(1))).toEqual(grenadeMembership(playerId(0)));
  });
});

describe('burstsOn', () => {
  it('bursts on anything, on someone only, or on nothing, as it is set', () => {
    const level = { kind: 'level' } as const;
    const someone = { kind: 'mover', id: 3 } as const;
    const grenade = { kind: 'body', id: 9 } as const;

    expect([level, someone, grenade].map((touched) => burstsOn('impact', touched))).toEqual([
      true,
      true,
      true,
    ]);
    expect([level, someone, grenade].map((touched) => burstsOn('bounce', touched))).toEqual([
      false,
      true,
      false,
    ]);
    expect([level, someone, grenade].map((touched) => burstsOn('timed', touched))).toEqual([
      false,
      false,
      false,
    ]);
  });
});

/** A world that is not one: each body stays where it was put, unless told otherwise. */
interface FakeWorld {
  port: BodiesPort;
  /** What it was asked, in order. */
  calls: string[];
  /** What the next step says was touched. */
  touch(touches: Touch[]): void;
  /** Where the next steps have body `id`. */
  put(id: number, position: Vec3): void;
  /** Have the next steps lose body `id`, as if the world had never had it. */
  lose(id: number): void;
}

function fakeWorld(): FakeWorld {
  const held = new Map<number, BallSpec>();
  const positions = new Map<number, Vec3>();
  const lost = new Set<number>();
  const calls: string[] = [];
  let next: Touch[] = [];

  const stateOf = (spec: BallSpec): BodyState => ({
    id: spec.id,
    position: positions.get(spec.id) ?? spec.position,
    velocity: spec.velocity,
    orientation: UNTURNED,
    spin: ZERO,
    asleep: false,
  });

  return {
    calls,
    touch: (touches) => {
      next = touches;
    },
    put: (id, position) => {
      positions.set(id, position);
    },
    lose: (id) => {
      lost.add(id);
    },
    port: {
      add(spec) {
        calls.push(`add ${spec.id}`);
        held.set(spec.id, spec);
      },
      remove(id) {
        calls.push(`remove ${id}`);
        held.delete(id);
      },
      push(id) {
        calls.push(`push ${id}`);
      },
      addRod(spec) {
        calls.push(`add rod ${spec.id}`);
        held.set(spec.id, spec);
      },
      orient(id) {
        calls.push(`orient ${id}`);
      },
      place(movers) {
        calls.push(`place ${movers.map(({ id }) => id).join(',')}`);
      },
      step() {
        calls.push('step');
        const touches = next;
        next = [];

        return {
          bodies: [...held.values()].filter(({ id }) => !lost.has(id)).map(stateOf),
          touches,
        };
      },
    },
  };
}

/** One grenade of the test launcher's, just fired from (0, 1.5, 0) along −z. */
const ONE = launchGrenade(NO_GRENADES, {
  from: vec(0, 1.5, 0),
  velocity: vec(0, 4, -12),
  grenade: THE_GRENADE,
  by: playerId(0),
});

const SOMEONE: Mover = {
  id: 3,
  box: { min: vec(-0.3, 0, -6.3), max: vec(0.3, 1.8, -5.7) },
  layer: 'enemies',
};

/** A touch of grenade 1's, against `touched`, coming in at `speed`. */
const touching = (touched: Touch['touched'], speed = 8): Touch => ({
  id: 1,
  touched,
  at: vec(0, 0, -6),
  normal: vec(0, -1, 0),
  speed,
});

describe('flyGrenades', () => {
  it('puts a grenade in once, places the movers, then steps the world once', () => {
    const world = fakeWorld();
    const tunings = tunedAs('impact');
    const first = flyGrenades(ONE, {
      port: world.port,
      dt: STEP,
      definitions: tunings,
      movers: [SOMEONE],
    });
    flyGrenades(first.state, { port: world.port, dt: STEP, definitions: tunings, movers: [] });

    expect(world.calls).toEqual(['add 1', 'place 3', 'step', 'place ', 'step']);
    expect(first.state.flying.map(({ phase }) => phase)).toEqual(['active']);
    expect(first.state.flying[0].fuse).toBeCloseTo(TEST_GRENADES.fuse - STEP, 9);
  });

  it('keeps each grenade where the world left it', () => {
    const world = fakeWorld();
    world.put(1, vec(0, 1.6, -0.2));
    const { state } = flyGrenades(ONE, {
      port: world.port,
      dt: STEP,
      definitions: tunedAs('impact'),
      movers: [],
    });

    expect(state.flying[0].position).toEqual(vec(0, 1.6, -0.2));
  });

  /** One step of grenade 1 on `world`, set to `detonation`, touching `touches`. */
  function stepOne(world: FakeWorld, detonation: Detonation, touches: Touch[]) {
    const first = flyGrenades(ONE, {
      port: world.port,
      dt: STEP,
      definitions: tunedAs(detonation),
      movers: [SOMEONE],
    });
    world.touch(touches);

    return flyGrenades(first.state, {
      port: world.port,
      dt: STEP,
      definitions: tunedAs(detonation),
      movers: [SOMEONE],
    });
  }

  it('bursts one set to `impact` on the first thing it touches, once, and takes it out', () => {
    const world = fakeWorld();
    world.put(1, vec(0, 0.12, -6));
    // Two touches in one step: one burst, on someone square though the floor was listed first.
    const stepped = stepOne(world, 'impact', [
      touching({ kind: 'level' }),
      touching({ kind: 'mover', id: 3 }),
    ]);
    const after = flyGrenades(stepped.state, {
      port: world.port,
      dt: STEP,
      definitions: tunedAs('impact'),
      movers: [],
    });

    expect(stepped.bursts).toEqual<Burst[]>([
      { id: 1, at: vec(0, 0.12, -6), weapon: WEAPON, by: playerId(0), struck: 3 },
    ]);
    expect(stepped.state.flying).toEqual([]);
    expect(world.calls.filter((call) => call.startsWith('remove'))).toEqual(['remove 1']);
    expect(after.bursts).toEqual([]);
  });

  it('says whom it struck when what it burst on was someone', () => {
    const { bursts } = stepOne(fakeWorld(), 'impact', [touching({ kind: 'mover', id: 3 })]);

    expect(bursts.map(({ struck }) => struck)).toEqual([3]);
  });

  it('strikes someone it touched in the step whichever touch the world listed first', () => {
    const struck = (touches: Touch[]) =>
      stepOne(fakeWorld(), 'impact', touches).bursts.map((burst) => burst.struck);
    const floor = touching({ kind: 'level' });
    const someone = touching({ kind: 'mover', id: 3 });

    expect(struck([floor, someone])).toEqual([3]);
    expect(struck([someone, floor])).toEqual([3]);
    // The floor alone: nobody struck.
    expect(struck([floor])).toEqual([null]);
  });

  it('bounces one set to `bounce` off the level, heard, and bursts it on someone', () => {
    const off = stepOne(fakeWorld(), 'bounce', [touching({ kind: 'level' })]);
    const on = stepOne(fakeWorld(), 'bounce', [touching({ kind: 'mover', id: 3 })]);

    expect(off.bursts).toEqual([]);
    expect(off.state.flying).toHaveLength(1);
    expect(off.knocks).toEqual<GrenadeKnock[]>([
      { at: vec(0, 0, -6), speed: 8, mass: TEST_GRENADES.mass },
    ]);
    expect(on.bursts.map(({ struck }) => struck)).toEqual([3]);
  });

  it('hears no knock softer than `knockSpeed`', () => {
    const { knocks } = stepOne(fakeWorld(), 'timed', [
      touching({ kind: 'level' }, GRENADE.knockSpeed / 2),
    ]);

    expect(knocks).toEqual([]);
  });

  it('bursts one set to `timed` on nothing it touches, and as its fuse runs out, on the step', () => {
    const world = fakeWorld();
    const tunings = tunedAs('timed', { fuse: 0.05 });
    const short = { ...ONE, flying: [{ ...ONE.flying[0], fuse: 0.05 }] };
    let state: Grenades = short;
    const burstAt: number[] = [];
    for (let n = 1; n <= 6; n++) {
      world.touch([touching({ kind: 'mover', id: 3 })]);
      const stepped = flyGrenades(state, {
        port: world.port,
        dt: STEP,
        definitions: tunings,
        movers: [],
      });
      state = stepped.state;
      if (stepped.bursts.length > 0) {
        burstAt.push(n);
      }
    }

    // 0.05 s is three steps of 1/60.
    expect(burstAt).toEqual([3]);
  });

  it('bursts any grenade as its fuse runs out, touching nothing', () => {
    const world = fakeWorld();
    const short = { ...ONE, flying: [{ ...ONE.flying[0], fuse: STEP }] };
    const { bursts } = flyGrenades(short, {
      port: world.port,
      dt: STEP,
      definitions: tunedAs('impact'),
      movers: [],
    });

    expect(bursts).toHaveLength(1);
  });

  it('loses one under the floor, or one whose weapon is gone, and nothing bursts', () => {
    const under = fakeWorld();
    under.put(1, vec(0, GRENADE.lost - 1, 0));
    const fallen = flyGrenades(ONE, {
      port: under.port,
      dt: STEP,
      definitions: tunedAs('impact'),
      movers: [],
    });
    const unarmed = fakeWorld();
    const orphan = flyGrenades(ONE, { port: unarmed.port, dt: STEP, definitions: {}, movers: [] });

    expect(fallen.state.flying).toEqual([]);
    expect(fallen.bursts).toEqual([]);
    expect(under.calls).toContain('remove 1');
    expect(orphan.state.flying).toEqual([]);
    expect(orphan.bursts).toEqual([]);
    // Never put in.
    expect(unarmed.calls).not.toContain('add 1');
  });

  it('drops one the world no longer has', () => {
    const world = fakeWorld();
    world.lose(1);
    const { state, bursts } = flyGrenades(ONE, {
      port: world.port,
      dt: STEP,
      definitions: tunedAs('impact'),
      movers: [],
    });

    expect(state.flying).toEqual([]);
    expect(bursts).toEqual([]);
  });
});

describe('grenades in the physics engine’s world', () => {
  let rapier: RapierModule;

  beforeAll(async () => {
    rapier = await loadPhysics();
  });

  /** An open floor 60 m across, and a wall 2 m high at z −12, from x −4 to 4. */
  const LEVEL: Colliders = {
    halfExtent: 30,
    blocks: [{ min: vec(-4, 0, -12.3), max: vec(4, 2, -12) }],
  };

  function worldOn(level: Colliders = LEVEL): PhysicsWorld {
    const world = createPhysicsWorld(rapier, { level });
    onTestFinished(() => world.dispose());

    return world;
  }

  interface ThrowParams {
    to: Vec3;
    tunings?: GrenadeDefinitions;
    movers?: readonly Mover[];
    /** Steps at most. */
    steps?: number;
    /** Where: `LEVEL` unless given. */
    level?: Colliders;
  }

  /** A grenade lobbed from (0, 1.5, 4) to land on `to`, flown until it bursts. */
  function lob({ to, tunings = tunedAs('impact'), movers = [], steps = 400, level }: ThrowParams) {
    const world = worldOn(level);
    const from = vec(0, 1.5, 4);
    let state = launchGrenade(NO_GRENADES, {
      from,
      velocity: lobVelocity({ from, to, speed: 25, gravity: PHYSICS.gravity }),
      grenade: tunings[WEAPON],
      by: playerId(0),
    });
    const bursts: Burst[] = [];
    const knocks: GrenadeKnock[] = [];
    const path: Vec3[] = [];
    let burstStep = -1;
    for (let n = 0; n < steps && state.flying.length > 0; n++) {
      const stepped = flyGrenades(state, { port: world, dt: STEP, definitions: tunings, movers });
      state = stepped.state;
      bursts.push(...stepped.bursts);
      knocks.push(...stepped.knocks);
      path.push(...state.flying.map(({ position }) => position));
      if (stepped.bursts.length > 0) {
        burstStep = n;
      }
    }

    return { world, bursts, knocks, path, burstStep, state };
  }

  it('lands one lobbed at a point near it, bursts it there once, and takes it out', () => {
    for (const to of [vec(8, 0, -4), vec(-5, 0, 0), vec(0, 0, 20)]) {
      const { world, bursts, state } = lob({ to });
      const [burst] = bursts;

      expect(bursts).toHaveLength(1);
      expect(Math.hypot(burst.at.x - to.x, burst.at.z - to.z)).toBeLessThan(0.5);
      expect(burst.at.y).toBeCloseTo(TEST_GRENADES.radius, 1);
      expect(burst.struck).toBeNull();
      expect(state.flying).toEqual([]);
      expect(world.bodyCount()).toBe(0);
    }
  });

  it('bursts one lobbed past the edge of the map against it, inside the map, once', () => {
    // Out to 20 m along +x, on a map whose edge is 12 m out.
    const small: Colliders = { halfExtent: 12, blocks: [] };
    const { world, bursts, path, state } = lob({ to: vec(20, 0, 4), level: small });
    const [burst] = bursts;

    expect(bursts).toHaveLength(1);
    expect(burst.struck).toBeNull();
    // Against the wall at the edge, in the air: not on the floor past it.
    expect(burst.at.x).toBeLessThanOrEqual(small.halfExtent);
    expect(burst.at.x).toBeGreaterThan(small.halfExtent - 2 * TEST_GRENADES.radius);
    expect(burst.at.y).toBeGreaterThan(1);
    expect(path.every(({ x }) => x <= small.halfExtent)).toBe(true);
    expect(state.flying).toEqual([]);
    expect(world.bodyCount()).toBe(0);
  });

  it('bursts on someone in its way, saying whom', () => {
    // Someone halfway, in the arc's way at head height as it comes down.
    const someone: Mover = {
      id: 5,
      box: { min: vec(-0.4, 0, -6.4), max: vec(0.4, 1.8, -5.6) },
      layer: 'enemies',
    };
    const { bursts } = lob({ to: vec(0, 0, -7), movers: [someone] });

    expect(bursts.map(({ struck }) => struck)).toEqual([5]);
  });

  it('flies through her as it leaves: she is not what it meets', () => {
    const her: Mover = {
      id: playerId(0),
      box: { min: vec(-0.4, 0, 3.6), max: vec(0.4, 1.8, 4.4) },
      layer: 'player',
    };
    const { bursts } = lob({ to: vec(0, 0, -6), movers: [her] });

    expect(bursts.map(({ struck }) => struck)).toEqual([null]);
    expect(Math.abs(bursts[0].at.z + 6)).toBeLessThan(0.5);
  });

  it('bounces one set to `bounce` off the floor and the wall, heard, and bursts it on its fuse', () => {
    const tunings = tunedAs('bounce', { restitution: 0.5, fuse: 2 });
    // Past the wall's top: it hits the wall's face and drops.
    const { bursts, knocks, burstStep, path } = lob({ to: vec(0, 0, -16), tunings });

    expect(knocks.length).toBeGreaterThanOrEqual(2);
    expect(bursts).toHaveLength(1);
    expect(burstStep).toBe(Math.round(2 / STEP) - 1);
    // It never went through the wall.
    expect(Math.min(...path.map(({ z }) => z))).toBeGreaterThan(-12);
  });

  it('rolls one set to `timed` to rest a few metres on, and bursts it where it lies', () => {
    const to = vec(6, 0, -2);
    const tunings = tunedAs('timed', { fuse: 4 });
    const { bursts, path } = lob({ to, tunings });
    const [last] = path.slice(-1);
    const [burst] = bursts;

    expect(bursts).toHaveLength(1);
    // At rest: where it burst is where it lay a second before.
    const before = path[path.length - 60];
    expect(Math.hypot(burst.at.x - before.x, burst.at.z - before.z)).toBeLessThan(0.01);
    expect(Math.hypot(burst.at.x - last.x, burst.at.z - last.z)).toBeLessThan(0.01);
    // Rolled on from where it landed, but not off across the map (15 m with no drag).
    const rolled = Math.hypot(burst.at.x - to.x, burst.at.z - to.z);
    expect(rolled).toBeGreaterThan(1);
    expect(rolled).toBeLessThan(5);
  });
});
