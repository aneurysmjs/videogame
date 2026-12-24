import { describe, expect, it } from 'vitest';
import {
  canLift,
  canRepair,
  type CourseParams,
  courseOf,
  createDrones,
  DRONE,
  DRONE_ROUTES,
  DRONE_SETTINGS_READ,
  droneShotLifetime,
  type Drone,
  type DroneAbility,
  type DroneKind,
  droneKindOf,
  type DroneKinds,
  type DroneMovement,
  type DroneOwner,
  type DroneShot,
  type DroneTargeting,
  type DroneTuning,
  type DroneWeapon,
  FOLLOW,
  FOLLOW_SPOTS,
  type FollowSpot,
  FULL_AMMO,
  markOf,
  type Patient,
  repairsOwner,
  resizeDrones,
  routeOf,
  settingsReadBy,
  type SquadPlan,
  squadRepair,
  type SquadTuning,
  stepDrones,
  weaponOfKind,
} from '@/modules/game/lib/drones';
import { enemyBox, type Target } from '@/modules/game/lib/enemies';
import { intervalOf } from '@/modules/game/lib/fire';
import {
  TEST_DRONE,
  TEST_DRONE_GUN,
  TEST_INTERCEPTOR,
  TEST_MEDIC,
  TEST_SQUAD,
  TEST_TUNING,
} from '@/modules/game/lib/fixtures';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import {
  createPlayerState,
  PLAYER_SIZE,
  playerBox,
  risingOnAirJump,
  stepPlayer,
} from '@/modules/game/lib/physics';
import { EMPTY_FLIGHT, launch, stepFlight } from '@/modules/game/lib/shooting';

const DT = 1 / 60;
/**
 * One type of drone's settings, its gun's fire rate and the squad's, as one: what the drones'
 * tuning was before there were types (the rate was their `fireInterval` then, 60 over it), so a
 * test changes any of them with one spread (`{ ...DRONES, volleyGap: 0 }`). How many fly is no
 * setting: a squad's types (`squadOf`).
 */
interface Tuned extends DroneTuning, SquadTuning {
  /** Its gun's shots a minute: `TEST_DRONE_GUN`'s, as `TEST_TUNING` tunes it, unless changed. */
  rate: number;
}

const TYPE = TEST_DRONE.id;

/** The test drone's gun as `TEST_TUNING` tunes it: 60 m/s, 25 damage, 25 shots a minute. */
const GUN: DroneWeapon = {
  tuning: TEST_TUNING.weapons[TEST_DRONE_GUN.id],
  fire: { ...TEST_DRONE_GUN.fire, ...TEST_TUNING.fires[TEST_DRONE_GUN.id] },
};

const DRONES: Tuned = { ...TEST_TUNING.drones[TYPE], ...TEST_TUNING.squad, rate: GUN.fire.rate };

/** The test drone's gun, firing `rate` shots a minute. */
function gunAt(rate: number): DroneWeapon {
  return { ...GUN, fire: { ...GUN.fire, rate } };
}

/** `count` drones, all of the one type, in lane order. */
function typesOf(count: number): string[] {
  return Array.from({ length: count }, () => TYPE);
}

/**
 * A type `id` with the test drone's capabilities and its gun (`changes` aside), tuned as `tuning`
 * says.
 */
function kindOf(id: string, tuning: DroneTuning, changes: Partial<DroneKind> = {}): DroneKind {
  const { movement, targeting, interceptors, abilities } = TEST_DRONE;

  return { id, tuning, movement, targeting, interceptors, abilities, weapon: GUN, ...changes };
}

/**
 * Each type `tunings` names, by its id, with the test drone's capabilities and its gun: at the rate
 * a `Tuned` says, else its own.
 */
function kindsOf(tunings: Readonly<Record<string, DroneTuning | Tuned>>): DroneKinds {
  return Object.fromEntries(
    Object.entries(tunings).map(([id, tuning]) => [
      id,
      kindOf(id, tuning, 'rate' in tuning ? { weapon: gunAt(tuning.rate) } : {}),
    ]),
  );
}

/**
 * A squad of `types` (each drone's type, in lane order: four of the one type, as `TEST_SQUAD`,
 * unless given), each tuned as `tuning` says.
 */
function squadOf(tuning: Tuned, types: readonly string[] = TEST_SQUAD.types): SquadPlan {
  return { types, kinds: kindsOf({ [TYPE]: tuning }) };
}

/** The test Medic's id: a type that follows her, aims at nothing and repairs her. */
const MEDIC = TEST_MEDIC.id;

/** The test Medic as the rules take it: its own capabilities and numbers, and no weapon. */
const MEDIC_KIND: DroneKind = {
  id: MEDIC,
  tuning: TEST_MEDIC.tuning,
  movement: TEST_MEDIC.movement,
  targeting: TEST_MEDIC.targeting,
  interceptors: TEST_MEDIC.interceptors,
  abilities: TEST_MEDIC.abilities,
  weapon: null,
};

/**
 * A squad of `sentinels` test drones and then `medics` test Medics, in lane order (as `squadOf`
 * gives them out: the test drone's order is first), the test drones tuned as `tuning` says.
 */
function mixed(sentinels: number, medics: number, tuning: Tuned = DRONES): SquadPlan {
  return {
    types: [...typesOf(sentinels), ...Array.from({ length: medics }, () => MEDIC)],
    kinds: { ...kindsOf({ [TYPE]: tuning }), [MEDIC]: MEDIC_KIND },
  };
}

/** The mixed squads no two drones of which may ever touch: two and two, one and one, six and six. */
const MIXED: readonly SquadPlan[] = [mixed(2, 2), mixed(1, 1), mixed(6, 6)];

/** How a squad is named in a test's message: `2 + 2`. */
function named({ types }: SquadPlan): string {
  const medics = types.filter((type) => type === MEDIC).length;

  return `${types.length - medics} + ${medics}`;
}
const SECOND = 60;
const open: Colliders = { halfExtent: 30, blocks: [] };

function at(x: number, z: number): Vec3 {
  return { x, y: 0, z };
}

const STILL: Vec3 = { x: 0, y: 0, z: 0 };

function owner(x = 0, z = 0, alive = true): DroneOwner {
  return { position: at(x, z), facing: 0, alive, velocity: STILL, lifted: false };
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

interface RunParams {
  steps: number;
  who?: DroneOwner | ((step: number) => DroneOwner);
  targets?: readonly Target[];
  level?: Colliders;
  tuning?: Tuned;
  /** Each type, when the squad is of more than the one type (`tuning` the squad's). */
  kinds?: DroneKinds;
}

/** A shot and the step it left on. */
interface ShotAt {
  step: number;
  shot: DroneShot;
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
    kinds = kindsOf({ [TYPE]: tuning }),
  }: RunParams,
) {
  let next = drones;
  const history: Drone[][] = [];
  const shots: ShotAt[] = [];

  for (let step = 0; step < steps; step++) {
    const result = stepDrones(next, {
      owner: typeof who === 'function' ? who(step) : who,
      targets,
      level,
      dt: DT,
      kinds,
      squad: tuning,
    });
    next = result.drones;
    history.push(next);
    shots.push(...result.shots.map((shot) => ({ step, shot })));
  }

  return { drones: next, history, shots };
}

describe('createDrones', () => {
  it('gives the owner four drones, one per route, spread round them', () => {
    const drones = createDrones(at(3, -2), 0, squadOf(DRONES));

    expect(drones.map((drone) => drone.id)).toEqual([0, 1, 2, 3]);
    expect(new Set(drones.map((drone) => drone.angle)).size).toBe(4);

    for (const drone of drones) {
      const route = DRONE_ROUTES[drone.id];

      expect(Math.hypot(drone.position.x - 3, drone.position.z + 2)).toBeCloseTo(route.radius);
      expect(drone).toMatchObject({ target: null, sinceShot: null });
    }
  });

  it('gives every drone all of its ammo: nothing spent, whatever its type', () => {
    const drones = createDrones(at(0, 0), 0, mixed(1, 1));

    expect(drones.map((drone) => drone.ammo)).toEqual([FULL_AMMO, FULL_AMMO]);
  });
});

describe('flying round the owner', () => {
  it('keeps each drone on its own lap round an owner standing still', () => {
    const { history } = run(createDrones(at(0, 0), 0, squadOf(DRONES)), { steps: 20 * SECOND });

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
    const start = createDrones(at(0, 0), 0, squadOf(DRONES));
    const { drones } = run(start, { steps: SECOND / 2 });
    const turned = drones.map((drone, i) => {
      const before = Math.atan2(start[i].position.x, start[i].position.z);
      const after = Math.atan2(drone.position.x, drone.position.z);

      return Math.atan2(Math.sin(after - before), Math.cos(after - before));
    });

    // In lane order: the weaving one and the tilted one, then the wide one and the tight one.
    expect(turned.map(Math.sign)).toEqual([-1, 1, 1, -1]);
    expect(new Set(turned.map((angle) => Math.abs(angle).toFixed(2))).size).toBe(4);
  });

  it('gives a squad of two the two routes that rise and fall the most, opposite ways round', () => {
    const [first, second, ...others] = DRONE_ROUTES;

    // Each character's own squad is two: they weave and tilt round her, not two flat circles.
    expect(Math.min(first.rise, second.rise)).toBeGreaterThan(
      Math.max(...others.map(({ rise }) => rise)),
    );
    expect(Math.sign(first.speed)).toBe(-Math.sign(second.speed));
  });

  // A minute of four squads, every pair of drones every step: about 1.4 s here, but 3.4 s to
  // 5.2 s on CI's runners, past Vitest's 5 s once (PR #83's first run). 20 s leaves room.
  it('never lets two drones touch, Medics among them or not', () => {
    for (const squad of [squadOf(DRONES), ...MIXED]) {
      const { history } = run(createDrones(at(0, 0), 0, squad), {
        steps: 60 * SECOND,
        kinds: squad.kinds,
      });

      for (const drones of history) {
        for (const [i, a] of drones.entries()) {
          for (const b of drones.slice(i + 1)) {
            expect(distance(a.position, b.position), `${named(squad)}`).toBeGreaterThan(
              DRONE.radius * 2,
            );
          }
        }
      }
    }
  }, 20_000);

  it('keeps up with an owner running at full speed', () => {
    const running = (step: number) =>
      owner(-20 + step * TEST_TUNING.characters['test-player'].speed * DT, 0);
    const { history } = run(createDrones(at(-20, 0), 0, squadOf(DRONES)), {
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
    const up: DroneOwner = { ...owner(), position: { x: 0, y: 4, z: 0 } };
    const { drones } = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
      steps: 2 * SECOND,
      who: up,
    });

    for (const drone of drones) {
      const route = DRONE_ROUTES[drone.id];

      expect(drone.position.y).toBeGreaterThan(4 + route.height - route.rise - 0.05);
    }
  });

  it('does not change the drones it was given', () => {
    const drones = createDrones(at(0, 0), 0, squadOf(DRONES));
    const before = structuredClone(drones);

    stepDrones(drones, {
      owner: owner(2, 2),
      targets: [enemyAt(0, 0, -5)],
      level: open,
      dt: DT,
      kinds: kindsOf({ [TYPE]: DRONES }),
      squad: DRONES,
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
    const { history } = run(createDrones(beside.position, 0, squadOf(DRONES)), {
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
    const { history } = run(createDrones(beside.position, 0, squadOf(DRONES)), {
      steps: 20 * SECOND,
      who: beside,
      targets: [],
      level: walled,
    });
    const furthest = Math.min(...history.flat().map((drone) => drone.position.x));

    expect(furthest).toBeLessThan(beside.position.x - 2.3);
  });

  it('stays clear of the owner’s body when tucked in', () => {
    const { history } = run(createDrones(beside.position, 0, squadOf(DRONES)), {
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
    const { drones, shots } = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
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
    const { drones, shots } = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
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
    const { shots } = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
      steps: 5 * SECOND,
      who: owner(),
      targets: [enemyAt(0, 0, -8)],
      level: walled,
    });

    expect(shots).toHaveLength(0);
  });

  it('takes turns: one shot at a time, a volley gap apart', () => {
    const { shots } = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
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

  it('makes each drone wait out its gun’s interval', () => {
    const { history, shots } = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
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
        expect((step - steps[i]) * DT).toBeGreaterThanOrEqual(intervalOf(GUN.fire) - DT / 2);
      }
    }
  });

  it('picks the nearest enemy in reach', () => {
    const near = enemyAt(1, 0, -5);
    const far = enemyAt(2, 0, 9);
    const { shots } = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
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
    const { shots } = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
      steps: 30 * SECOND,
      who: owner(),
      targets: [enemy],
    });

    expect(shots.length).toBeGreaterThan(0);

    let flight = launch(EMPTY_FLIGHT, shots[0].shot, GUN.tuning.speed).state;
    const hits: number[] = [];

    for (let step = 0; step < SECOND; step++) {
      const flown = stepFlight(flight, {
        level: open,
        dt: DT,
        targets: [enemy],
        lifetime: droneShotLifetime(DRONES, GUN.tuning),
      });
      flight = flown.state;
      hits.push(...flown.hits);
    }

    expect(hits).toEqual([4]);
  });

  it('turns to face its target, and looks where the owner looks without one', () => {
    const looking: DroneOwner = { ...owner(), facing: 1.2 };
    const idle = run(createDrones(at(0, 0), 0, squadOf(DRONES)), { steps: 1, who: looking });

    expect(idle.drones.every((drone) => drone.facing === 1.2)).toBe(true);

    // Off along -z, in reach of all four: every drone looks (about) that way, whatever the
    // owner faces.
    const engaged = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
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

describe('lifting the owner on a jump made in the air', () => {
  /** How long the drones fly round an owner standing still before the jump, by default. */
  const WARM_UP = 2 * SECOND;
  /** The step of the first jump she presses the second on, by default: a fifth of a second in. */
  const AGAIN = 12;

  interface JumpingParams {
    /** Her feet as she jumps. */
    from?: Vec3;
    facing?: number;
    level?: Colliders;
    /** The step of the jump she jumps again on. */
    again?: number;
    /** How many steps of it, from the press off the ground. */
    steps?: number;
  }

  /** The owner through a jump and another in the air, a step at a time, as the physics has it. */
  function jumping({
    from = at(0, 0),
    facing = 0,
    level = open,
    again = AGAIN,
    steps = 2 * SECOND,
  }: JumpingParams = {}): DroneOwner[] {
    const owners: DroneOwner[] = [];
    let player = createPlayerState(from);

    for (let step = 0; step < steps; step++) {
      player = stepPlayer(player, {
        input: { x: 0, z: 0, jump: step === 0 || step === again, facing },
        level,
        dt: DT,
        speed: TEST_TUNING.characters['test-player'].speed,
      });
      owners.push({
        position: player.position,
        facing,
        alive: true,
        velocity: player.velocity,
        lifted: risingOnAirJump(player),
      });
    }

    return owners;
  }

  interface LiftParams extends JumpingParams {
    tuning?: Tuned;
    /** Who flies with her: by default, four of the one type (`squadOf`), which can lift. */
    squad?: SquadPlan;
    targets?: readonly Target[];
    /** Steps the drones fly round her standing before she jumps: where on their laps it finds them. */
    warmUp?: number;
  }

  /** A jump and another in the air, with her drones: her and them at every step of it. */
  function lift({
    tuning = DRONES,
    squad = squadOf(tuning),
    targets = [],
    warmUp = WARM_UP,
    ...jump
  }: LiftParams = {}) {
    const { from = at(0, 0), facing = 0, level = open } = jump;
    const standing: DroneOwner = { ...owner(), position: from, facing };
    const flying = run(createDrones(from, facing, squad), {
      steps: warmUp,
      who: standing,
      level,
      tuning,
      kinds: squad.kinds,
    });
    const owners = jumping(jump);
    const { history, shots } = run(flying.drones, {
      steps: owners.length,
      who: (step) => owners[step],
      targets,
      level,
      tuning,
      kinds: squad.kinds,
    });

    return { owners, history, shots, before: flying.drones };
  }

  /** The point the two are either side of, in the open: under the middle of her feet. */
  function underFeet({ position }: DroneOwner): Vec3 {
    return { ...position, y: position.y - DRONE.underFoot };
  }

  /** Where a drone's place on its lap is from her, over the floor. */
  function lapOffset({ id, angle }: Drone): Vec3 {
    const { radius } = DRONE_ROUTES[id % DRONE_ROUTES.length];

    return { x: Math.sin(angle) * radius, y: 0, z: Math.cos(angle) * radius };
  }

  /** Which pairs of drones a check is about: every pair, unless it says otherwise. */
  type Pairs = (a: Drone, b: Drone) => boolean;

  /** How close the closest two drones at a step come, of the pairs `pairs` takes. */
  function gapOf(drones: readonly Drone[], pairs: Pairs = () => true): number {
    return Math.min(
      Infinity,
      ...drones.flatMap((a, i) =>
        drones
          .slice(i + 1)
          .filter((b) => pairs(a, b))
          .map((b) => distance(a.position, b.position)),
      ),
    );
  }

  /** How close the closest two drones come in all of `history`, of the pairs `pairs` takes. */
  function closestIn(history: readonly (readonly Drone[])[], pairs?: Pairs): number {
    return Math.min(...history.map((drones) => gapOf(drones, pairs)));
  }

  it('puts two drones under her feet within a tenth of a second, and holds them there', () => {
    const { owners, history } = lift();
    const lifted = owners.flatMap((who, step) => (who.lifted ? [step] : []));

    // She rises for airJumpSpeed / gravity seconds, from the step of the press.
    expect(lifted[0]).toBe(AGAIN);
    expect(lifted.length).toBeGreaterThan(0.25 * SECOND);

    for (const step of lifted) {
      const lifting = history[step].filter((drone) => drone.lifting);
      const middle = underFeet(owners[step]);
      const since = step - AGAIN;

      expect(lifting).toHaveLength(2);
      for (const drone of lifting) {
        const off = Math.abs(distance(drone.position, middle) - DRONE.footSpread);
        const under = owners[step].position.y - (drone.position.y + DRONE.radius);

        if (since >= 6) {
          expect(off).toBeLessThan(0.3);
        }
        if (since >= 12) {
          // There: its top just under her soles, however fast she rises.
          expect(off).toBeLessThan(0.02);
          expect(under).toBeGreaterThan(0);
          expect(under).toBeLessThan(0.08);
        }
      }

      if (since >= 12) {
        // One each side of the middle of her feet.
        const [a, b] = lifting;
        expect(distance(a.position, b.position)).toBeCloseTo(DRONE.footSpread * 2, 1);
      }
    }
  });

  it('takes the two lowest drones, and keeps the same two for the whole lift', () => {
    const { owners, history, before } = lift();
    const lowest = [...before]
      .sort((a, b) => a.position.y - b.position.y)
      .slice(0, 2)
      .map((drone) => drone.id)
      .sort();

    for (const [step, drones] of history.entries()) {
      const lifting = drones.filter((drone) => drone.lifting).map((drone) => drone.id);

      expect(lifting.sort()).toEqual(owners[step].lifted ? lowest : []);
    }
  });

  it('keeps each on the side its lap is on, so neither flies back under her', () => {
    for (const warmUp of [0, 1 * SECOND, 3 * SECOND, 7 * SECOND, 11 * SECOND]) {
      const { owners, history } = lift({ warmUp });
      const last = owners.map((who) => who.lifted).lastIndexOf(true);
      const [a, b] = history[last].filter((drone) => drone.lifting);
      const laps = { x: lapOffset(a).x - lapOffset(b).x, z: lapOffset(a).z - lapOffset(b).z };
      const feet = { x: a.position.x - b.position.x, z: a.position.z - b.position.z };

      // The line between them under her feet is the line between their laps, the same way round.
      expect(feet.x * laps.x + feet.z * laps.z).toBeCloseTo(
        DRONE.footSpread * 2 * Math.hypot(laps.x, laps.z),
        1,
      );
    }
  });

  it('leaves the others on their laps, as if nothing happened', () => {
    const { owners, history, before } = lift();
    const unlifted = run(before, {
      steps: owners.length,
      who: (step) => ({ ...owners[step], lifted: false }),
    });
    const lifting = new Set(
      history[AGAIN].filter((drone) => drone.lifting).map((drone) => drone.id),
    );

    expect(lifting.size).toBe(2);
    for (const [step, drones] of history.entries()) {
      for (const drone of drones.filter(({ id }) => !lifting.has(id))) {
        expect(drone).toEqual(unlifted.history[step].find(({ id }) => id === drone.id));
      }
    }
  });

  it('flies them back to their laps once she stops rising', () => {
    const { owners, history } = lift({ steps: 4 * SECOND });
    const last = owners.length - 1;

    for (const drone of history[last]) {
      const route = DRONE_ROUTES[drone.id];
      const out = Math.hypot(drone.position.x, drone.position.z);

      expect(drone.lifting).toBe(false);
      expect(out).toBeGreaterThan(route.radius * 0.9);
      expect(drone.position.y).toBeGreaterThan(route.height - route.rise - 0.01);
    }
  });

  it('goes on round its lap while it lifts, so it flies back to where it would have been', () => {
    const { owners, history, before } = lift();
    const unlifted = run(before, {
      steps: owners.length,
      who: (step) => ({ ...owners[step], lifted: false }),
    });

    for (const [step, drones] of history.entries()) {
      expect(drones.map((drone) => drone.angle)).toEqual(
        unlifted.history[step].map((drone) => drone.angle),
      );
    }
  });

  it('sends a drone that is alone under the middle of her feet', () => {
    const { owners, history } = lift({ squad: squadOf(DRONES, typesOf(1)) });
    const step = AGAIN + 12;
    const [drone] = history[step];

    expect(drone.lifting).toBe(true);
    expect(distance(drone.position, underFeet(owners[step]))).toBeLessThan(0.02);
  });

  it('holds the fire of the two under her feet, while the others go on shooting', () => {
    // Every drone fires every step, at an enemy in reach of them all: a gun with no wait between
    // shots (60 over Infinity is 0) and no gap between turns.
    const eager = { ...DRONES, rate: Infinity, volleyGap: 0 };
    const { owners, shots } = lift({ tuning: eager, targets: [enemyAt(0, 0, -5)] });

    for (const [step, who] of owners.entries()) {
      const fired = shots.filter((shot) => shot.step === step).length;

      expect(fired).toBe(who.lifted ? TEST_SQUAD.types.length - 2 : TEST_SQUAD.types.length);
    }
  });

  it('does not lift an owner who is down', () => {
    const { owners, before } = lift();
    const down = { ...owners[AGAIN], alive: false };
    const { drones } = run(before, { steps: 1, who: down });

    expect(owners[AGAIN].lifted).toBe(true);
    expect(drones.every((drone) => !drone.lifting)).toBe(true);
  });

  it('keeps them out of the floor when she jumps again right off it', () => {
    const { owners, history } = lift({ again: 2 });

    // No room under her feet yet: her soles are lower than a drone is tall.
    expect(owners[2].position.y).toBeLessThan(DRONE.radius * 2);
    for (const drones of history) {
      for (const drone of drones) {
        expect(drone.position.y).toBeGreaterThan(DRONE.radius + DRONE.clearance - 1e-9);
      }
    }
  });

  it('keeps them out of a block she jumps from, and out of a wall beside her', () => {
    const crate: Box = { min: { x: -1, y: 0, z: -1 }, max: { x: 1, y: 1, z: 1 } };
    const wall: Box = { min: { x: 0.4, y: 0, z: -10 }, max: { x: 1.4, y: 6, z: 10 } };
    const cases: { from: Vec3; block: Box }[] = [
      // On the crate, near its edge.
      { from: { x: 0.8, y: 1, z: 0 }, block: crate },
      // On the floor, her side against the wall.
      { from: at(0, 0), block: wall },
    ];

    for (const { from, block } of cases) {
      for (const again of [2, AGAIN]) {
        for (const warmUp of [0, 2 * SECOND, 5 * SECOND, 9 * SECOND]) {
          const level: Colliders = { halfExtent: 30, blocks: [block] };
          const { owners, history } = lift({ from, level, again, warmUp });
          let lifts = 0;

          for (const [step, drones] of history.entries()) {
            for (const drone of drones.filter(({ lifting }) => lifting)) {
              lifts += 1;
              expect(owners[step].lifted).toBe(true);
              expect(gapTo(drone.position, block)).toBeGreaterThan(DRONE.radius);
            }
          }

          expect(lifts).toBeGreaterThan(0);
        }
      }
    }
  });

  it('never lets two of the four, or of her two, touch, wherever on their laps the jump finds them', () => {
    for (const squad of [squadOf(DRONES), squadOf(DRONES, typesOf(2))]) {
      for (let warmUp = 0; warmUp < 20 * SECOND; warmUp += 37) {
        for (const again of [4, AGAIN, 26, 38]) {
          const { history } = lift({ squad, warmUp, again, steps: 90, facing: warmUp % 3 });

          expect(closestIn(history)).toBeGreaterThan(DRONE.radius * 2);
        }
      }
    }
  });

  it('never lets the two under her feet touch each other, however many share the laps', () => {
    for (const count of [2, 3, 8, 12]) {
      for (let warmUp = 0; warmUp < 20 * SECOND; warmUp += 97) {
        const { history } = lift({ squad: squadOf(DRONES, typesOf(count)), warmUp, steps: 60 });
        const lifting = new Set(
          history[AGAIN].filter((drone) => drone.lifting).map((drone) => drone.id),
        );

        expect(lifting.size).toBe(2);
        expect(
          closestIn(history, (a, b) => lifting.has(a.id) && lifting.has(b.id)),
        ).toBeGreaterThan(DRONE.radius * 2);
      }
    }
  });

  describe('only drones of a type that can lift', () => {
    const GROUND = 'ground';
    /** The one type, which can lift, and another alike but for that: it has no ability. */
    const KINDS: DroneKinds = {
      [TYPE]: kindOf(TYPE, DRONES),
      [GROUND]: kindOf(GROUND, DRONES, { abilities: [] }),
    };

    it('never sends one of a type without the lift under her feet: it flies as if she were not lifted', () => {
      const grounded: SquadPlan = { types: [GROUND, GROUND, GROUND, GROUND], kinds: KINDS };
      const { owners, history, before } = lift({ squad: grounded });
      const unlifted = run(before, {
        steps: owners.length,
        who: (step) => ({ ...owners[step], lifted: false }),
        kinds: KINDS,
      });

      expect(owners.some((who) => who.lifted)).toBe(true);
      expect(history.flat().some((drone) => drone.lifting)).toBe(false);
      expect(history).toEqual(unlifted.history);
    });

    it('takes the two from the types that can, whatever lanes they are on', () => {
      const mixed: SquadPlan = { types: [GROUND, TYPE, GROUND, TYPE], kinds: KINDS };
      const { owners, history } = lift({ squad: mixed });

      for (const [step, drones] of history.entries()) {
        const lifting = drones.filter((drone) => drone.lifting);

        expect(lifting).toHaveLength(owners[step].lifted ? 2 : 0);
        expect(lifting.every((drone) => drone.type === TYPE)).toBe(true);
      }
    });

    it('sends the one drone that can under the middle of her feet, alone', () => {
      const one: SquadPlan = { types: [GROUND, GROUND, TYPE, GROUND], kinds: KINDS };
      const { owners, history } = lift({ squad: one });
      const step = AGAIN + 12;
      const lifting = history[step].filter((drone) => drone.lifting);

      expect(lifting.map((drone) => drone.id)).toEqual([2]);
      expect(distance(lifting[0].position, underFeet(owners[step]))).toBeLessThan(0.02);
    });
  });

  describe('with Medics, which cannot lift', () => {
    it('lifts no one with Medics alone: they keep to their spots as if she were not lifted', () => {
      const medics = mixed(0, 2);
      const { owners, history, before } = lift({ squad: medics });
      const unlifted = run(before, {
        steps: owners.length,
        who: (step) => ({ ...owners[step], lifted: false }),
        kinds: medics.kinds,
      });

      expect(canLift(MEDIC_KIND)).toBe(false);
      expect(owners.some((who) => who.lifted)).toBe(true);
      expect(history.flat().some((drone) => drone.lifting)).toBe(false);
      expect(history).toEqual(unlifted.history);
    });

    it('sends the Sentinel alone, under the middle of her feet, of a Sentinel and a Medic', () => {
      const { owners, history } = lift({ squad: mixed(1, 1) });
      const step = AGAIN + 12;

      for (const [at, drones] of history.entries()) {
        const lifting = drones.filter((drone) => drone.lifting);

        expect(lifting.map(({ type }) => type)).toEqual(owners[at].lifted ? [TYPE] : []);
      }
      const [lifter] = history[step].filter((drone) => drone.lifting);
      expect(distance(lifter.position, underFeet(owners[step]))).toBeLessThan(0.02);
    });

    it('never lets two drones of a mixed squad touch, wherever on their laps the jump finds them', () => {
      for (const squad of MIXED) {
        // Past four of the test drone, laps are shared, and one of them flying back can brush one
        // on its lap (the limit above): then only every pair with a Medic in it is held to it.
        const sentinels = squad.types.filter((type) => type === TYPE).length;
        for (let warmUp = 0; warmUp < 20 * SECOND; warmUp += 41) {
          for (const again of [4, AGAIN, 26, 38]) {
            const { history } = lift({ squad, warmUp, again, steps: 90, facing: warmUp % 3 });

            const pairs: Pairs | undefined =
              sentinels > DRONE_ROUTES.length
                ? (a, b) => a.type === MEDIC || b.type === MEDIC
                : undefined;

            expect(closestIn(history, pairs), `${named(squad)}`).toBeGreaterThan(DRONE.radius * 2);
          }
        }
      }
    });
  });
});

describe('an owner who is down', () => {
  const down = owner(0, 0, false);

  it('holds fire', () => {
    const { drones, shots } = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
      steps: 5 * SECOND,
      who: down,
      targets: [enemyAt(0, 0, -5)],
    });

    expect(shots).toHaveLength(0);
    expect(drones.every((drone) => drone.target === null)).toBe(true);
  });

  it('stops circling and sinks to wait beside the body', () => {
    const start = createDrones(at(0, 0), 0, squadOf(DRONES));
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
  const tuned = (changes: Partial<Tuned>): Tuned => ({ ...DRONES, ...changes });

  function closestPair(drones: readonly Drone[]): number {
    let closest = Infinity;
    for (const [i, a] of drones.entries()) {
      for (const b of drones.slice(i + 1)) {
        closest = Math.min(closest, distance(a.position, b.position));
      }
    }
    return closest;
  }

  it('starts with as many drones as the squad has', () => {
    expect(createDrones(at(0, 0), 0, squadOf(DRONES, typesOf(0)))).toEqual([]);
    expect(createDrones(at(0, 0), 0, squadOf(DRONES, typesOf(9))).map((drone) => drone.id)).toEqual(
      [0, 1, 2, 3, 4, 5, 6, 7, 8],
    );
  });

  it('never lets two drones touch, even twelve of them sharing the four routes', () => {
    for (const count of [5, 8, 12]) {
      const { history } = run(createDrones(at(0, 0), 0, squadOf(DRONES, typesOf(count))), {
        steps: 20 * SECOND,
        who: owner(),
        targets: [],
        level: open,
        tuning: DRONES,
      });

      for (const drones of history) {
        expect(closestPair(drones), `${count} drones`).toBeGreaterThan(DRONE.radius * 2);
      }
    }
  });

  it('never lets two drones touch with Medics among them, twelve included', () => {
    for (const squad of [...MIXED, mixed(3, 9), mixed(0, 12)]) {
      const { history } = run(createDrones(at(0, 0), 0, squad), {
        steps: 20 * SECOND,
        kinds: squad.kinds,
      });

      for (const drones of history) {
        expect(closestPair(drones), `${named(squad)}`).toBeGreaterThan(DRONE.radius * 2);
      }
    }
  });

  it('spreads the drones on one route evenly round it', () => {
    const drones = createDrones(at(0, 0), 0, squadOf(DRONES, typesOf(12)));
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
      const start = createDrones(at(0, 0), 0, squadOf(tuning));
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
    const { drones } = run(createDrones(at(0, 0), 0, squadOf(tuning)), {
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
      run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
        steps: 5 * SECOND,
        who: owner(),
        targets: enemy,
      }).shots,
    ).toHaveLength(0);

    const far = tuned({ range: 20 });
    const { shots } = run(createDrones(at(0, 0), 0, squadOf(far)), {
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
    const { shots } = run(createDrones(at(0, 0), 0, squadOf(far)), {
      steps: 30 * SECOND,
      who: owner(),
      targets: [enemy],
      level: open,
      tuning: far,
    });

    expect(shots.length).toBeGreaterThan(0);

    let flight = launch(EMPTY_FLIGHT, shots[0].shot, GUN.tuning.speed).state;
    const hits: number[] = [];
    for (let step = 0; step < SECOND; step++) {
      const flown = stepFlight(flight, {
        level: open,
        dt: DT,
        targets: [enemy],
        lifetime: droneShotLifetime(far, GUN.tuning),
      });
      flight = flown.state;
      hits.push(...flown.hits);
    }

    expect(hits).toEqual([1]);
  });

  it('fires together, not in turns, with no gap between turns', () => {
    const tuning = tuned({ volleyGap: 0 });
    const { shots } = run(createDrones(at(0, 0), 0, squadOf(tuning)), {
      steps: 1,
      who: owner(),
      targets: [enemyAt(0, 0, -6)],
      level: open,
      tuning,
    });

    expect(shots).toHaveLength(4);
  });

  it('goes by its gun’s new fire rate at once, not after the old wait runs out', () => {
    // 10 shots a minute is a shot every 6 s; 120, every half second.
    const slow = tuned({ rate: 10, volleyGap: 0 });
    const fast = tuned({ rate: 120, volleyGap: 0 });
    const enemy = [enemyAt(0, 0, -6)];
    const fired = run(createDrones(at(0, 0), 0, squadOf(slow)), {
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
    run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
      steps: SECOND,
      who: owner(),
      targets: [enemyAt(0, 0, -6)],
    }).drones;

  it('returns the same squad when the count is already right', () => {
    const drones = flying();

    expect(resizeDrones(drones, typesOf(4), owner())).toBe(drones);
  });

  it('adds new drones over the owner’s head, ready to fire, and keeps the others as they were', () => {
    const drones = flying();
    const grown = resizeDrones(drones, typesOf(6), owner(3, 1));

    expect(grown.map((drone) => drone.id)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const drone of grown.slice(0, 4)) {
      expect(drone.position).toEqual(drones[drone.id].position);
      expect(drone.sinceShot).toBe(drones[drone.id].sinceShot);
    }
    for (const drone of grown.slice(4)) {
      expect(drone.position).toEqual({ x: 3, y: DRONE.overhead, z: 1 });
      expect(drone).toMatchObject({ target: null, sinceShot: null });
    }
  });

  it('spreads a route’s drones evenly again when one joins it', () => {
    const drones = flying();
    const grown = resizeDrones(drones, typesOf(5), owner());
    // Drone 4 shares route 0 with drone 0: half a lap round from it.
    const gap = Math.atan2(
      Math.sin(grown[4].angle - grown[0].angle),
      Math.cos(grown[4].angle - grown[0].angle),
    );

    expect(grown[0].angle).toBe(drones[0].angle);
    expect(Math.abs(gap)).toBeCloseTo(Math.PI);
  });

  it('drops the last drones when the squad shrinks', () => {
    const shrunk = resizeDrones(flying(), typesOf(2), owner());

    expect(shrunk.map((drone) => drone.id)).toEqual([0, 1]);
    expect(resizeDrones(shrunk, typesOf(0), owner())).toEqual([]);
  });

  it('does not change the squad it was given', () => {
    const drones = flying();
    const before = structuredClone(drones);

    resizeDrones(drones, typesOf(7), owner());
    resizeDrones(drones, typesOf(1), owner());

    expect(drones).toEqual(before);
  });

  it('gives a drone kept in its lane the new type, where it was', () => {
    const drones = flying();
    const changed = resizeDrones(drones, [TYPE, 'other', TYPE, TYPE], owner());

    expect(changed).not.toBe(drones);
    expect(changed.map((drone) => drone.type)).toEqual([TYPE, 'other', TYPE, TYPE]);
    expect(changed[1]).toMatchObject({
      position: drones[1].position,
      sinceShot: drones[1].sinceShot,
    });
  });

  it('keeps what a drone has spent of its ammo, unless it takes another type', () => {
    const used = { bullets: { spent: 2, recharged: 0.5 }, projectiles: { spent: 1, recharged: 3 } };
    const drones = flying().map((drone) => ({ ...drone, ammo: used }));
    const changed = resizeDrones(drones, [TYPE, 'other', TYPE, TYPE, TYPE], owner());

    // Kept as it was, in a squad that grew; whole again as another type; whole when new.
    expect(changed[0].ammo).toBe(used);
    expect(changed[1].ammo).toEqual(FULL_AMMO);
    expect(changed[4].ammo).toEqual(FULL_AMMO);
  });
});

describe('each kind of capability, on its own', () => {
  const ORBIT: DroneMovement = { kind: 'orbit' };
  const NEAREST: DroneTargeting = { kind: 'nearest' };
  const LIFT: DroneAbility = { kind: 'lift' };

  it('is what the test drone has: an orbit, the nearest enemy, and the lift', () => {
    expect(TEST_DRONE).toMatchObject({ movement: ORBIT, targeting: NEAREST, abilities: [LIFT] });
  });

  describe('orbit', () => {
    // Drone 0, on the first route, at the +z side of an owner at the origin.
    const [drone] = createDrones(at(0, 0), 0, squadOf(DRONES));
    const route = routeOf(drone.id);

    /** Where `drone` flies in a step round an owner standing at the origin, as `changes` say. */
    function course(changes: Partial<CourseParams> = {}) {
      return courseOf(drone, ORBIT, {
        owner: owner(),
        blocks: [],
        tuning: DRONES,
        dt: DT,
        closing: 1,
        ...changes,
      });
    }

    it('goes round its lap at its route’s pace times its orbit speed, while its owner is up', () => {
      expect(drone.angle).toBe(0);
      expect(course().angle).toBeCloseTo(route.speed * DT, 12);
      expect(course({ tuning: { ...DRONES, orbitSpeed: 2 } }).angle).toBeCloseTo(
        route.speed * 2 * DT,
        12,
      );
      expect(course({ owner: owner(0, 0, false) }).angle).toBe(drone.angle);
    });

    it('closes its share of the way to its place: its route’s radius times its orbit size out', () => {
      const { angle, position } = course({ tuning: { ...DRONES, orbitSize: 1.5 } });

      expect(Math.hypot(position.x, position.z)).toBeCloseTo(route.radius * 1.5, 9);
      expect(position.y).toBeCloseTo(route.height + Math.sin(angle * route.waves) * route.rise, 9);
      expect(course({ closing: 0 }).position).toEqual(drone.position);

      const half = course({ closing: 0.5 }).position;
      const whole = course().position;
      expect(half.x).toBeCloseTo((drone.position.x + whole.x) / 2, 9);
      expect(half.y).toBeCloseTo((drone.position.y + whole.y) / 2, 9);
      expect(half.z).toBeCloseTo((drone.position.z + whole.z) / 2, 9);
    });
  });

  describe('nearest', () => {
    /** Where a drone is: over an owner at the origin, at the height of a lap. */
    const FROM: Vec3 = { x: 0, y: 1.2, z: 0 };

    /** What a drone at `FROM` shoots at among `targets`, past `blocks`, reaching `range`. */
    function mark(targets: readonly Target[], blocks: readonly Box[] = [], range = DRONES.range) {
      return markOf(NEAREST, { from: FROM, targets, blocks, tuning: { ...DRONES, range } });
    }

    it('picks the nearest enemy within its range, aiming at its middle', () => {
      const near = enemyAt(1, 0, -5);

      expect(mark([enemyAt(2, 0, -8), near, enemyAt(3, 0, -15)])).toEqual({
        id: 1,
        aim: centerOf(near),
      });
    });

    it('leaves one out of its range alone, and reaches as far as its range says', () => {
      const far = enemyAt(3, 0, -15);

      expect(mark([far])).toBeNull();
      expect(mark([far], [], 20)?.id).toBe(3);
    });

    it('passes over one with a block in the way, for the nearest it has a clear line to', () => {
      const wall: Box = { min: { x: -1, y: 0, z: -3.5 }, max: { x: 1, y: 5, z: -2.5 } };

      expect(mark([enemyAt(1, 0, -5), enemyAt(2, 5, -5)], [wall])?.id).toBe(2);
      expect(mark([enemyAt(1, 0, -5)], [wall])).toBeNull();
    });
  });

  describe('lift', () => {
    it('lets a drone of its type lift, and one of a type without it cannot', () => {
      expect(canLift(kindOf(TYPE, DRONES, { abilities: [LIFT] }))).toBe(true);
      expect(canLift(kindOf(TYPE, DRONES, { abilities: [] }))).toBe(false);
    });
  });

  it('refuses a kind it has no rule for, rather than do nothing', () => {
    const [drone] = createDrones(at(0, 0), 0, squadOf(DRONES));
    const hover = { kind: 'hover' } as unknown as DroneMovement;
    const everyone = { kind: 'everyone' } as unknown as DroneTargeting;
    const shield = { kind: 'shield' } as unknown as DroneAbility;
    const params = { owner: owner(), blocks: [], tuning: DRONES, dt: DT, closing: 1 };

    expect(() => courseOf(drone, hover, params)).toThrow(/hover/);
    expect(() =>
      markOf(everyone, { from: at(0, 0), targets: [], blocks: [], tuning: DRONES }),
    ).toThrow(/everyone/);
    expect(() => canLift(kindOf(TYPE, DRONES, { abilities: [shield] }))).toThrow(/shield/);
  });
});

describe('types of drone', () => {
  const FAR = 'far';
  /** Two types alike but for how far they reach: the near one 11 m, the far one 20. */
  const TYPES = { [TYPE]: DRONES, [FAR]: { ...DRONES, range: 20 } };
  const MIXED: SquadPlan = { types: [TYPE, FAR, TYPE, FAR], kinds: kindsOf(TYPES) };

  it('makes each drone the type its lane is', () => {
    expect(createDrones(at(0, 0), 0, MIXED).map((drone) => drone.type)).toEqual(MIXED.types);
  });

  it('flies and fires each drone by its own type’s settings', () => {
    // Out of the near type's reach, in the far type's.
    const { shots } = run(createDrones(at(0, 0), 0, MIXED), {
      steps: 5 * SECOND,
      targets: [enemyAt(0, 0, -16)],
      kinds: MIXED.kinds,
    });

    expect(shots.length).toBeGreaterThan(0);
    expect(new Set(shots.map(({ shot }) => shot.type))).toEqual(new Set([FAR]));
  });

  it('refuses a type it has no settings for', () => {
    expect(() => droneKindOf(kindsOf({ [TYPE]: DRONES }), 'nobody')).toThrow(/nobody/);
  });
});

describe('its weapon', () => {
  const UNARMED = 'unarmed';
  /** An enemy 6 m out along −z: in reach of every lap, with nothing in the way. */
  const enemy = [enemyAt(0, 0, -6)];

  /** The shots one drone fires in `seconds` at that enemy, its gun firing `rate` a minute. */
  function shotsOfOne(rate: number, seconds: number): number {
    const tuning = { ...DRONES, volleyGap: 0, rate };

    return run(createDrones(at(0, 0), 0, squadOf(tuning, typesOf(1))), {
      steps: seconds * SECOND,
      targets: enemy,
      tuning,
    }).shots.length;
  }

  it('fires as often as its gun’s rate says', () => {
    // 30 a minute is a shot every 2 s: at 0, 2 and 4 s. 60 a minute, every second.
    expect(shotsOfOne(30, 6)).toBe(3);
    expect(shotsOfOne(60, 6)).toBe(6);
    // The test gun's own 25 a minute is a shot every 2.4 s, as the drone's wait was before.
    expect(intervalOf(GUN.fire)).toBe(2.4);
    expect(shotsOfOne(GUN.fire.rate, 6)).toBe(3);
  });

  it('flies its shots through its range and a little beyond, at its gun’s speed', () => {
    const lifetime = droneShotLifetime(DRONES, GUN.tuning);

    expect(lifetime).toBe((DRONES.range + DRONE.shotOverreach) / GUN.tuning.speed);
    expect(droneShotLifetime(DRONES, { ...GUN.tuning, speed: GUN.tuning.speed / 2 })).toBe(
      lifetime * 2,
    );
    expect(droneShotLifetime({ ...DRONES, range: 20 }, GUN.tuning)).toBeGreaterThan(lifetime);
  });

  it('never fires with none, and still aims and faces what it would shoot at', () => {
    const squad: SquadPlan = {
      types: typesOf(4).map(() => UNARMED),
      kinds: { [UNARMED]: kindOf(UNARMED, DRONES, { weapon: null }) },
    };
    const { drones, shots } = run(createDrones(at(0, 0), 0, squad), {
      steps: 5 * SECOND,
      targets: enemy,
      kinds: squad.kinds,
    });

    expect(shots).toEqual([]);
    for (const drone of drones) {
      expect(drone).toMatchObject({ target: 0, sinceShot: null });
      expect(Math.abs(Math.abs(drone.facing) - Math.PI)).toBeLessThan(0.5);
    }
  });

  it('leaves the turns to those that carry one: an unarmed drone never holds them up', () => {
    const squad: SquadPlan = {
      types: [TYPE, UNARMED, UNARMED, UNARMED],
      kinds: {
        ...kindsOf({ [TYPE]: DRONES }),
        [UNARMED]: kindOf(UNARMED, DRONES, { weapon: null }),
      },
    };
    const { shots } = run(createDrones(at(0, 0), 0, squad), {
      steps: 6 * SECOND,
      targets: enemy,
      kinds: squad.kinds,
    });

    // The one armed drone fires as it would alone: every 2.4 s, at 0, 2.4 and 4.8 s.
    expect(shots.map(({ shot }) => shot.type)).toEqual([TYPE, TYPE, TYPE]);
  });

  it('is given to the step by the type that fired, and refused for a type with none', () => {
    expect(weaponOfKind(kindOf(TYPE, DRONES))).toBe(GUN);
    expect(() => weaponOfKind(kindOf(UNARMED, DRONES, { weapon: null }))).toThrow(/unarmed/);
  });
});

describe('a drone that has never fired (`sinceShot` null)', () => {
  /** An enemy 6 m out along −z: in reach of every lap, with nothing in the way. */
  const enemy = [enemyAt(0, 0, -6)];
  /** Two Sentinels and a Medic, in lane order. */
  const twoAndOne = mixed(2, 1);

  it('is every drone made, and one flown in by a change of squad; one kept keeps its own', () => {
    const made = createDrones(at(0, 0), 0, twoAndOne);
    // A second in reach of an enemy: both Sentinels have fired (0.6 s apart), the Medic never.
    const flown = run(made, { steps: SECOND, targets: enemy, kinds: twoAndOne.kinds }).drones;
    const counts = flown.map((drone) => drone.sinceShot);
    const grown = resizeDrones(flown, [TYPE, TYPE, MEDIC, TYPE], owner());

    expect(made.map((drone) => drone.sinceShot)).toEqual([null, null, null]);
    expect(counts).toEqual([expect.any(Number), expect.any(Number), null]);
    expect(counts[0]).not.toBe(counts[1]);
    expect(grown.map((drone) => drone.sinceShot)).toEqual([...counts, null]);
  });

  it('stays null with no mark, and a Medic stays null for ever', () => {
    const idle = run(createDrones(at(0, 0), 0, squadOf(DRONES)), { steps: 5 * SECOND });
    const { history, shots } = run(createDrones(at(0, 0), 0, mixed(2, 2)), {
      steps: 10 * SECOND,
      targets: enemy,
      kinds: mixed(2, 2).kinds,
    });

    expect(idle.history.flat().every((drone) => drone.sinceShot === null)).toBe(true);
    const medics = history.flat().filter((drone) => drone.type === MEDIC);

    // The Sentinels fire all the while, and the Medics never.
    expect(shots.length).toBeGreaterThan(4);
    expect(medics.length).toBe(2 * history.length);
    expect(medics.every((drone) => drone.sinceShot === null)).toBe(true);
    expect(history[history.length - 1].map((drone) => drone.sinceShot === null)).toEqual([
      false,
      false,
      true,
      true,
    ]);
  });

  it('fires as soon as it has a mark and it is its turn, with no interval of its own to wait', () => {
    const waited = run(createDrones(at(0, 0), 0, squadOf(DRONES, typesOf(1))), { steps: SECOND });
    const marked = run(waited.drones, { steps: 1, targets: enemy });
    const { history, shots } = run(createDrones(at(0, 0), 0, squadOf(DRONES, typesOf(2))), {
      steps: 3 * SECOND,
      targets: enemy,
    });
    // The second's turn: the first step that sees the first's shot a volley gap old.
    const turn = history.findIndex(([{ sinceShot }]) => (sinceShot ?? 0) >= DRONES.volleyGap);

    // A second with nothing to aim at, then an enemy: it fires on the step it first has one.
    expect(waited.drones[0].sinceShot).toBeNull();
    expect(marked.shots).toHaveLength(1);
    expect(marked.drones[0].sinceShot).toBe(0);
    // The first fires on the first step; the second as soon as its turn comes, long before a
    // gun's interval would have it.
    expect(shots.slice(0, 2).map(({ step }) => step)).toEqual([0, turn]);
    expect(history[0][0].sinceShot).toBe(0);
    expect(history[turn][1].sinceShot).toBe(0);
    expect(turn * DT).toBeLessThan(intervalOf(GUN.fire));
  });

  it('never holds up another drone’s turn', () => {
    const medicFirst: SquadPlan = { types: [MEDIC, TYPE], kinds: twoAndOne.kinds };
    // Two Sentinels that have never fired: the first goes, seeing the second as it was.
    const two = run(createDrones(at(0, 0), 0, squadOf(DRONES, typesOf(2))), {
      steps: 1,
      targets: enemy,
    });
    // A Medic in the first lane, null for ever: the Sentinel behind it fires as it would alone.
    const behind = run(createDrones(at(0, 0), 0, medicFirst), {
      steps: 6 * SECOND,
      targets: enemy,
      kinds: medicFirst.kinds,
    });
    const alone = run(createDrones(at(0, 0), 0, squadOf(DRONES, typesOf(1))), {
      steps: 6 * SECOND,
      targets: enemy,
    });
    const stepsOf = ({ shots }: Pick<typeof alone, 'shots'>) => shots.map(({ step }) => step);

    expect(two.shots).toHaveLength(1);
    expect(two.drones.map((drone) => drone.sinceShot)).toEqual([0, null]);
    // Every 2.4 s: at 0, 2.4 and 4.8 s.
    expect(stepsOf(alone)).toHaveLength(3);
    expect(stepsOf(behind)).toEqual(stepsOf(alone));
  });

  it('counts up from 0 once it has fired, as before, and never goes back to null', () => {
    const fired = run(createDrones(at(0, 0), 0, squadOf(DRONES, typesOf(1))), {
      steps: 1,
      targets: enemy,
    });
    // The enemy gone: nothing more to fire at.
    const { history } = run(fired.drones, { steps: 3 * SECOND });

    expect(fired.drones[0].sinceShot).toBe(0);
    for (const [step, [drone]] of history.entries()) {
      expect(drone.sinceShot).toBeCloseTo((step + 1) * DT, 9);
    }
  });
});

describe('a follower (follow)', () => {
  /** Where `spot` is round an owner standing on `feet`, facing `facing`. */
  function spotPoint(spot: FollowSpot, feet: Vec3, facing: number): Vec3 {
    const angle = facing + spot.bearing;

    return {
      x: feet.x + Math.sin(angle) * spot.radius,
      y: feet.y + spot.height,
      z: feet.z + Math.cos(angle) * spot.radius,
    };
  }

  /** How far a drone is from its owner's feet over the floor. */
  function outFrom(drone: Drone, feet: Vec3): number {
    return Math.hypot(drone.position.x - feet.x, drone.position.z - feet.z);
  }

  /** The owner standing at the origin, facing `facing`. */
  const facingTo = (facing: number): DroneOwner => ({ ...owner(), facing });

  it('keeps to its spot: the n-th follower of the squad the n-th, turned with where she faces', () => {
    const squad = mixed(2, 3);
    const facing = 0.7;
    const start = createDrones(at(0, 0), facing, squad);
    const { drones } = run(start, { steps: 5 * SECOND, who: facingTo(facing), kinds: squad.kinds });

    for (const now of [start, drones]) {
      // Drones 2, 3 and 4 are the first, second and third followers: spots 0, 1 and 2.
      for (const [rank, drone] of now.slice(2).entries()) {
        const spot = spotPoint(FOLLOW_SPOTS[rank], at(0, 0), facing);

        expect(distance(drone.position, spot)).toBeLessThan(1e-9);
      }
    }
  });

  it('flies none of its lane’s route: a follower in a lane keeps its spot, an orbiter its lap', () => {
    const { drones } = run(createDrones(at(0, 0), 0, mixed(1, 1)), {
      steps: 5 * SECOND,
      kinds: mixed(1, 1).kinds,
    });
    const [sentinel, medic] = drones;

    expect(outFrom(sentinel, at(0, 0))).toBeCloseTo(routeOf(0).radius, 1);
    expect(outFrom(medic, at(0, 0))).toBeCloseTo(FOLLOW_SPOTS[0].radius, 9);
    expect(medic.position.y).toBeCloseTo(FOLLOW_SPOTS[0].height, 9);
  });

  it('closes a share of the way to its spot each step, as an orbiter does to its place', () => {
    const [drone] = createDrones(at(0, 0), 0, mixed(0, 1));
    const away = { ...drone, position: { x: 0, y: DRONE.overhead, z: 0 } };
    const course = (closing: number) =>
      courseOf(away, MEDIC_KIND.movement, {
        owner: owner(),
        blocks: [],
        tuning: DRONES,
        dt: DT,
        closing,
      });
    const spot = spotPoint(FOLLOW_SPOTS[0], at(0, 0), 0);

    expect(course(0).position).toEqual(away.position);
    expect(distance(course(1).position, spot)).toBeLessThan(1e-9);
    const half = course(0.5).position;
    expect(half.x).toBeCloseTo((away.position.x + spot.x) / 2, 9);
    expect(half.y).toBeCloseTo((away.position.y + spot.y) / 2, 9);
    expect(half.z).toBeCloseTo((away.position.z + spot.z) / 2, 9);
  });

  it('trails her a little when she runs at full speed, and is never left behind', () => {
    const speed = TEST_TUNING.characters['test-player'].speed;
    const running = (step: number): DroneOwner => ({
      ...owner(-20 + step * speed * DT, 0),
      velocity: { x: speed, y: 0, z: 0 },
    });
    const squad = mixed(2, 2);
    const { history } = run(createDrones(at(-20, 0), 0, squad), {
      steps: 6 * SECOND,
      who: running,
      kinds: squad.kinds,
    });

    for (const [step, drones] of history.entries()) {
      const feet = running(step).position;
      for (const [rank, drone] of drones.slice(2).entries()) {
        const spot = spotPoint(FOLLOW_SPOTS[rank], feet, 0);
        // Behind its spot along her way, never further than a metre from it.
        expect(drone.position.x).toBeLessThanOrEqual(spot.x + 1e-9);
        expect(distance(drone.position, spot)).toBeLessThan(1);
      }
    }
    // Once she has been running a while it trails by about her speed over how hard it closes.
    const [, , first] = history.at(-1) ?? [];
    const spot = spotPoint(FOLLOW_SPOTS[0], running(history.length - 1).position, 0);
    expect(spot.x - first.position.x).toBeCloseTo(speed / DRONE.follow, 1);
  });

  it('swings round to its spot as she turns, out on its ring, no faster than FOLLOW.swing', () => {
    const squad = mixed(0, 1);
    const before = createDrones(at(0, 0), 0, squad);
    // She turns her back at once.
    const { history } = run(before, {
      steps: 2 * SECOND,
      who: facingTo(Math.PI),
      kinds: squad.kinds,
    });
    const angles = [before, ...history].map(([drone]) => drone.angle);

    for (const [step, angle] of angles.slice(1).entries()) {
      const turned = Math.abs(
        Math.atan2(Math.sin(angle - angles[step]), Math.cos(angle - angles[step])),
      );
      expect(turned).toBeLessThanOrEqual(FOLLOW.swing * DT + 1e-12);
    }
    for (const [drone] of history) {
      // It comes round her side, never across her middle.
      expect(outFrom(drone, at(0, 0))).toBeGreaterThan(FOLLOW_SPOTS[0].radius * 0.85);
    }
    // A half turn, at four radians a second then easing in, is done well inside two seconds.
    const [settled] = history[history.length - 1];
    expect(distance(settled.position, spotPoint(FOLLOW_SPOTS[0], at(0, 0), Math.PI))).toBeLessThan(
      0.01,
    );
  });

  it('turns the followers together, one way, so they keep apart on a half turn', () => {
    const squad = mixed(0, 4);
    const start = createDrones(at(0, 0), 0, squad);
    const { history } = run(start, {
      steps: 2 * SECOND,
      who: facingTo(Math.PI),
      kinds: squad.kinds,
    });
    const apart = (drones: readonly Drone[]) =>
      Math.min(
        ...drones.flatMap((a, i) =>
          drones.slice(i + 1).map((b) => distance(a.position, b.position)),
        ),
      );

    for (const drones of history) {
      expect(apart(drones)).toBeGreaterThan(apart(start) * 0.85);
    }
  });

  it('tucks in rather than fly through a wall where its spot is, and stays out of it', () => {
    // Facing +z, her left is +x: the first spot is in the wall.
    const wall: Box = { min: { x: 1, y: 0, z: -10 }, max: { x: 2, y: 6, z: 10 } };
    const walled: Colliders = { halfExtent: 30, blocks: [wall] };
    const beside = owner(0.6, 0);
    const squad = mixed(0, 1);
    const { history } = run(createDrones(beside.position, 0, squad), {
      steps: 5 * SECOND,
      who: beside,
      level: walled,
      kinds: squad.kinds,
    });

    expect(spotPoint(FOLLOW_SPOTS[0], beside.position, 0).x).toBeGreaterThan(wall.min.x);
    for (const [drone] of history.slice(SECOND)) {
      expect(gapTo(drone.position, wall)).toBeGreaterThan(DRONE.radius);
    }
  });

  it('stops turning and sinks to wait while she is down, then comes back up to its spot', () => {
    const squad = mixed(1, 2);
    const start = createDrones(at(0, 0), 0, squad);
    // Down, she can still look round: they do not follow her look.
    const down = (step: number): DroneOwner => ({ ...owner(0, 0, false), facing: step / 30 });
    const { drones } = run(start, { steps: 3 * SECOND, who: down, kinds: squad.kinds });

    for (const [rank, drone] of drones.slice(1).entries()) {
      expect(drone.angle).toBe(start[rank + 1].angle);
      expect(drone.position.y).toBeCloseTo(FOLLOW.restHeight, 2);
      expect(outFrom(drone, at(0, 0))).toBeCloseTo(FOLLOW_SPOTS[rank].radius, 2);
    }
    // Above where an orbiter waits, by more than a drone is wide.
    expect(FOLLOW.restHeight - DRONE.restHeight).toBeGreaterThan(DRONE.radius * 2);

    const back = run(drones, { steps: 3 * SECOND, kinds: squad.kinds });
    expect(distance(back.drones[1].position, spotPoint(FOLLOW_SPOTS[0], at(0, 0), 0))).toBeLessThan(
      0.01,
    );
  });

  describe('never touching another drone, Medics and Sentinels mixed', () => {
    /** The closest two drones of a squad come in its history. */
    function closest(history: readonly (readonly Drone[])[]): number {
      return Math.min(
        ...history.map((drones) =>
          Math.min(
            Infinity,
            ...drones.flatMap((a, i) =>
              drones.slice(i + 1).map((b) => distance(a.position, b.position)),
            ),
          ),
        ),
      );
    }

    /** Each mixed squad after a warm-up standing still, as `who` moves her on from there. */
    function play(who: (step: number) => DroneOwner, steps: number): Array<[string, number]> {
      return MIXED.map((squad) => {
        const warm = run(createDrones(at(0, 0), 0, squad), {
          steps: 3 * SECOND,
          kinds: squad.kinds,
        });
        const { history } = run(warm.drones, { steps, who, kinds: squad.kinds });

        return [named(squad), closest(history)];
      });
    }

    it('standing, and running every way at full speed', () => {
      const speed = TEST_TUNING.characters['test-player'].speed;
      for (const [squad, gap] of play(() => owner(), 10 * SECOND)) {
        expect(gap, `${squad}, standing`).toBeGreaterThan(DRONE.radius * 2);
      }
      for (let way = 0; way < 8; way++) {
        const heading = (way * Math.PI) / 4;
        const velocity = { x: Math.sin(heading) * speed, y: 0, z: Math.cos(heading) * speed };
        const running = (step: number): DroneOwner => ({
          ...owner(velocity.x * step * DT, velocity.z * step * DT),
          facing: heading,
          velocity,
        });

        for (const [squad, gap] of play(running, 5 * SECOND)) {
          expect(gap, `${squad}, running ${way}`).toBeGreaterThan(DRONE.radius * 2);
        }
      }
    });

    it('turning, steadily or a half turn at once, either way', () => {
      const turns: Array<[string, (step: number) => number]> = [
        ...[1, 3, 8, 20, -3, -20].map((rate): [string, (step: number) => number] => [
          `${rate} rad/s`,
          (step) => rate * step * DT,
        ]),
        // A half turn in 1, 3 or 10 steps, every second and a half.
        ...[1, 3, 10].map((steps): [string, (step: number) => number] => [
          `half turns in ${steps}`,
          (step) => Math.PI * (Math.floor(step / 90) + Math.min(1, (step % 90) / steps)),
        ]),
      ];

      for (const [turning, facing] of turns) {
        for (const [squad, gap] of play(
          (step) => ({ ...owner(), facing: facing(step) }),
          10 * SECOND,
        )) {
          expect(gap, `${squad}, ${turning}`).toBeGreaterThan(DRONE.radius * 2);
        }
      }
    });
  });
});

describe('a drone that stops what is fired at her', () => {
  /** The test Interceptor as the rules take it: its own capabilities and numbers, no weapon. */
  const INTERCEPTOR_KIND: DroneKind = {
    id: TEST_INTERCEPTOR.id,
    tuning: TEST_INTERCEPTOR.tuning,
    movement: TEST_INTERCEPTOR.movement,
    targeting: TEST_INTERCEPTOR.targeting,
    interceptors: TEST_INTERCEPTOR.interceptors,
    abilities: TEST_INTERCEPTOR.abilities,
    weapon: null,
  };
  const kinds: DroneKinds = {
    ...kindsOf({ [TYPE]: DRONES }),
    [INTERCEPTOR_KIND.id]: INTERCEPTOR_KIND,
  };
  const types = [TYPE, INTERCEPTOR_KIND.id, TYPE, INTERCEPTOR_KIND.id];
  const running = (step: number): DroneOwner => ({
    ...owner(0, 4 * step * DT),
    velocity: { x: 0, y: 0, z: 4 },
  });

  it('flies its lane as the test drone does, tuned alike: where one of those would be', () => {
    const alike: DroneKinds = {
      ...kinds,
      [INTERCEPTOR_KIND.id]: { ...INTERCEPTOR_KIND, tuning: DRONES },
    };
    const mixedSquad = run(createDrones(at(0, 0), 0, { types, kinds: alike }), {
      steps: 6 * SECOND,
      who: running,
      kinds: alike,
    });
    const sentinels = run(createDrones(at(0, 0), 0, squadOf(DRONES)), {
      steps: 6 * SECOND,
      who: running,
    });

    expect(mixedSquad.drones.map((drone) => drone.position)).toEqual(
      sentinels.drones.map((drone) => drone.position),
    );
  });

  it('fires nothing, aims at nothing, and the step of the drones leaves its ammo alone', () => {
    const used = { bullets: { spent: 2, recharged: 0.5 }, projectiles: { spent: 1, recharged: 3 } };
    const squad = createDrones(at(0, 0), 0, { types, kinds }).map((drone) => ({
      ...drone,
      ammo: used,
    }));
    const { drones, shots } = run(squad, {
      steps: 4 * SECOND,
      targets: [enemyAt(0, 0, -6)],
      kinds,
    });

    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every(({ shot }) => shot.type === TYPE)).toBe(true);
    expect(drones.filter((drone) => drone.type !== TYPE).map((drone) => drone.target)).toEqual([
      null,
      null,
    ]);
    expect(drones.every((drone) => drone.ammo === used)).toBe(true);
  });

  it('lifts no one: an ability its type has not', () => {
    expect(canLift(INTERCEPTOR_KIND)).toBe(false);
    expect(canRepair(INTERCEPTOR_KIND)).toBe(false);
  });
});

describe('aiming at nothing (none)', () => {
  const NONE: DroneTargeting = { kind: 'none' };

  it('picks no target, whoever is in reach', () => {
    expect(
      markOf(NONE, { from: at(0, 0), targets: [enemyAt(1, 0, -2)], blocks: [], tuning: DRONES }),
    ).toBeNull();
  });

  it('looks the way she does, never fires, and never holds up the turns of those that do', () => {
    const enemy = enemyAt(1, 0, -5);
    const facing = 0.4;
    const who: DroneOwner = { ...owner(), facing };
    const alone = mixed(1, 0);
    const withMedics = mixed(1, 3);
    const sentinel = run(createDrones(at(0, 0), facing, alone), {
      steps: 10 * SECOND,
      who,
      targets: [enemy],
      kinds: alone.kinds,
    });
    const together = run(createDrones(at(0, 0), facing, withMedics), {
      steps: 10 * SECOND,
      who,
      targets: [enemy],
      kinds: withMedics.kinds,
    });

    for (const drones of together.history) {
      for (const medic of drones.slice(1)) {
        expect(medic).toMatchObject({ target: null, facing, sinceShot: null });
      }
    }
    expect(together.shots.every(({ shot }) => shot.type === TYPE)).toBe(true);
    // The Sentinel fires as it would alone, step for step.
    expect(sentinel.shots.length).toBeGreaterThan(2);
    expect(together.shots).toEqual(sentinel.shots);
  });
});

describe('repairing her (repair)', () => {
  /** Her at the origin, `health` of 100, up. */
  function her(health: number, changes: Partial<Patient> = {}): Patient {
    return { position: at(0, 0), health, maxHealth: 100, alive: true, ...changes };
  }

  /** Her middle, standing at the origin: what a repair's range is measured to. */
  const MIDDLE: Vec3 = { x: 0, y: PLAYER_SIZE.height / 2, z: 0 };

  /** A drone of the test Medic's at `position`. */
  function medicAt(position: Vec3, id = 0): Drone {
    const [drone] = createDrones(at(0, 0), 0, mixed(0, 1));

    return { ...drone, id, position };
  }

  const KINDS = mixed(1, 1).kinds;
  const RATE = TEST_MEDIC.tuning.repairRate;
  const RANGE = TEST_MEDIC.tuning.repairRange;

  it('repairs her while she is up, hurt and within its range of her middle', () => {
    const near = medicAt({ x: 0, y: MIDDLE.y, z: RANGE });
    const far = medicAt({ x: 0, y: MIDDLE.y, z: RANGE + 0.01 });

    expect(canRepair(MEDIC_KIND)).toBe(true);
    expect(repairsOwner(near, { kind: MEDIC_KIND, patient: her(50) })).toBe(true);
    expect(repairsOwner(far, { kind: MEDIC_KIND, patient: her(50) })).toBe(false);
    // At full health, or down, there is nothing to repair.
    expect(repairsOwner(near, { kind: MEDIC_KIND, patient: her(100) })).toBe(false);
    expect(repairsOwner(near, { kind: MEDIC_KIND, patient: her(0, { alive: false }) })).toBe(false);
  });

  it('never repairs with no repair, or at a rate of 0', () => {
    const near = medicAt(MIDDLE);

    expect(canRepair(KINDS[TYPE])).toBe(false);
    expect(repairsOwner(near, { kind: KINDS[TYPE], patient: her(50) })).toBe(false);
    const idle = { ...MEDIC_KIND, tuning: { ...MEDIC_KIND.tuning, repairRate: 0 } };
    expect(repairsOwner(near, { kind: idle, patient: her(50) })).toBe(false);
  });

  it('gives her its rate a second, each Medic in range adding its own', () => {
    const one = [medicAt(MIDDLE, 0)];
    const two = [medicAt(MIDDLE, 0), medicAt({ ...MIDDLE, x: 1 }, 1)];
    const oneOut = [medicAt(MIDDLE, 0), medicAt({ ...MIDDLE, x: RANGE + 1 }, 1)];
    const repaired = (drones: readonly Drone[], patient = her(50)) =>
      squadRepair(drones, { kinds: KINDS, patient, dt: DT });

    expect(repaired(one)).toBeCloseTo(RATE * DT, 12);
    expect(repaired(two)).toBeCloseTo(2 * RATE * DT, 12);
    expect(repaired(oneOut)).toBeCloseTo(RATE * DT, 12);
    expect(repaired(two, her(100))).toBe(0);
    expect(repaired(two, her(0, { alive: false }))).toBe(0);
    // A Sentinel beside her gives nothing.
    expect(repaired(createDrones(at(0, 0), 0, squadOf(DRONES)))).toBe(0);
  });

  it('reaches her from her spot: every follower spot is within its range', () => {
    for (const spot of FOLLOW_SPOTS) {
      const at = {
        x: Math.sin(spot.bearing) * spot.radius,
        y: spot.height,
        z: Math.cos(spot.bearing) * spot.radius,
      };

      expect(distance(at, MIDDLE)).toBeLessThan(RANGE);
    }
  });
});

describe('what each kind reads of its type’s settings', () => {
  it('is its own: an orbit its lap, the nearest its range, a repair its rate and range', () => {
    expect([...settingsReadBy(TEST_DRONE)].sort()).toEqual(['orbitSize', 'orbitSpeed', 'range']);
    expect([...settingsReadBy(TEST_MEDIC)].sort()).toEqual(['repairRange', 'repairRate']);
  });

  it('is its interceptors’ too: how far each stops, how many, and how fast one comes back', () => {
    const bullets = ['bulletAmmo', 'bulletRecharge', 'interceptRange'];
    const projectiles = ['interceptRange', 'projectileAmmo', 'projectileRecharge'];
    const lap = ['orbitSize', 'orbitSpeed'];
    const reads = (interceptors: typeof TEST_INTERCEPTOR.interceptors) =>
      [...settingsReadBy({ ...TEST_INTERCEPTOR, interceptors })].sort();

    expect([...settingsReadBy(TEST_INTERCEPTOR)].sort()).toEqual(
      [...new Set([...bullets, ...projectiles, ...lap])].sort(),
    );
    // One slot alone reads nothing of the other's.
    expect(reads([{ kind: 'bullets' }])).toEqual([...bullets, ...lap].sort());
    expect(reads([{ kind: 'projectiles' }])).toEqual([...projectiles, ...lap].sort());
    expect(reads([])).toEqual(lap);
  });

  it('reads every setting a type has, by some kind', () => {
    const read = new Set(Object.values(DRONE_SETTINGS_READ).flat());

    expect([...read].sort()).toEqual(Object.keys(TEST_DRONE.tuning).sort());
  });
});
