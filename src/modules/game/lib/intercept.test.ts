import { describe, expect, it } from 'vitest';
import { STEP } from '@/modules/game/lib/clock';
import {
  type Drone,
  type DroneAmmo,
  type DroneKind,
  type DroneKinds,
  type DroneOwner,
  type DroneTuning,
  FULL_AMMO,
} from '@/modules/game/lib/drones';
import {
  TEST_DRONE,
  TEST_GRENADE_LAUNCHER,
  TEST_GRENADES,
  TEST_INTERCEPTOR,
  TEST_LAUNCHER,
  TEST_ROCKETS,
  TEST_SQUAD,
} from '@/modules/game/lib/fixtures';
import { launchGrenade, NO_GRENADES } from '@/modules/game/lib/grenades';
import { NO_SQUAD_AMMO, sameSquadAmmo } from '@/modules/game/lib/hud';
import {
  ageInterceptions,
  ammoLeft,
  bodiesStopped,
  canIntercept,
  type Incoming,
  INTERCEPT,
  type Interception,
  NO_INTERCEPTIONS,
  outOfAmmo,
  rechargeAmmo,
  showInterceptions,
  squadAmmo,
  stepInterceptors,
  supplyOf,
  type Threat,
  threatsOf,
  withoutStopped,
} from '@/modules/game/lib/intercept';
import type { Box, Vec3 } from '@/modules/game/lib/level';
import { fireRocket, NO_ROCKETS, rocketBody } from '@/modules/game/lib/rockets';
import { playerId } from '@/modules/game/lib/seats';
import { EMPTY_FLIGHT, launch } from '@/modules/game/lib/shooting';

const INTERCEPTOR = TEST_INTERCEPTOR.id;
const {
  interceptRange: RANGE,
  bulletAmmo: BULLETS,
  bulletRecharge: RECHARGE,
} = TEST_INTERCEPTOR.tuning;

/** The test Interceptor as the rules take it, tuned as `tuning` says (its file's unless given). */
function kindOf(tuning: Partial<DroneTuning> = {}, changes: Partial<DroneKind> = {}): DroneKind {
  const { movement, targeting, interceptors, abilities } = TEST_INTERCEPTOR;

  return {
    id: INTERCEPTOR,
    tuning: { ...TEST_INTERCEPTOR.tuning, ...tuning },
    movement,
    targeting,
    interceptors,
    abilities,
    weapon: null,
    ...changes,
  };
}

/** The test drone and the test Interceptor, the Interceptor tuned as `tuning` says. */
function kindsOf(tuning: Partial<DroneTuning> = {}, changes: Partial<DroneKind> = {}): DroneKinds {
  return { ...TEST_SQUAD.kinds, [INTERCEPTOR]: kindOf(tuning, changes) };
}

const KINDS = kindsOf();

/** Her feet at the middle: her own middle is 0.9 m up. */
const OWNER: DroneOwner = {
  position: { x: 0, y: 0, z: 0 },
  facing: 0,
  alive: true,
  velocity: { x: 0, y: 0, z: 0 },
  lifted: false,
};

/** Where the one drone hovers: over her head. */
const OVERHEAD: Vec3 = { x: 0, y: 2, z: 0 };

/** A drone of the test Interceptor's type over her head, its ammo whole, `changes` aside. */
function interceptor(changes: Partial<Drone> = {}): Drone {
  return {
    id: 0,
    type: INTERCEPTOR,
    position: OVERHEAD,
    angle: 0,
    facing: 0,
    target: null,
    sinceShot: null,
    lifting: false,
    ammo: FULL_AMMO,
    ...changes,
  };
}

/** A bolt `distance` in front of her (−z) at her chest, flying at her at 18 m/s. */
function boltAt(id: number, distance: number): Threat {
  return {
    what: 'bolt',
    id,
    flight: 'enemyType1',
    position: { x: 0, y: 1, z: -distance },
    velocity: { x: 0, y: 0, z: 18 },
  };
}

/** A rocket `distance` in front of her at her chest, flying at her at 25 m/s. */
function rocketAt(id: number, distance: number): Threat {
  return {
    what: 'rocket',
    id,
    flight: null,
    position: { x: 0, y: 1, z: -distance },
    velocity: { x: 0, y: 0, z: 25 },
  };
}

interface GuardParams {
  drones?: readonly Drone[];
  threats: readonly Threat[];
  kinds?: DroneKinds;
  owner?: DroneOwner;
  blocks?: readonly Box[];
}

/** One step of the interceptors of `drones` (one Interceptor unless given) against `threats`. */
function guard({
  drones = [interceptor()],
  threats,
  kinds = KINDS,
  owner = OWNER,
  blocks = [],
}: GuardParams) {
  return stepInterceptors(drones, { owner, threats, blocks, kinds, dt: STEP });
}

/** How many bullets and projectiles a drone has spent. */
function spentOf({ ammo }: Drone) {
  return { bullets: ammo.bullets.spent, projectiles: ammo.projectiles.spent };
}

describe('what is a threat to her', () => {
  const definition = {
    weapon: TEST_LAUNCHER.id,
    speed: 25,
    reach: 0.4,
    radius: 0.07,
    launcher: TEST_ROCKETS,
  };
  const shot = { origin: { x: 0, y: 1, z: -10 }, target: { x: 0, y: 1, z: 0 } };
  const grenade = { weapon: TEST_GRENADE_LAUNCHER.id, speed: 20, grenade: TEST_GRENADES };
  const lobbed = { from: shot.origin, velocity: { x: 0, y: 4, z: 12 }, grenade };

  it('is every bolt, type by type, then an enemy’s rockets, then an enemy’s grenades', () => {
    const soldiers = launch(launch(EMPTY_FLIGHT, shot, 18).state, shot, 18).state;
    const runners = launch(EMPTY_FLIGHT, shot, 22).state;
    const incoming: Incoming = {
      bolts: { enemyType1: soldiers, enemyType2: runners },
      rockets: fireRocket(NO_ROCKETS, { shot, rocket: definition, by: 4 }),
      grenades: launchGrenade(NO_GRENADES, { ...lobbed, by: 2 }),
    };

    expect(threatsOf(incoming).map(({ what, id, flight }) => ({ what, id, flight }))).toEqual([
      { what: 'bolt', id: 1, flight: 'enemyType1' },
      { what: 'bolt', id: 2, flight: 'enemyType1' },
      { what: 'bolt', id: 1, flight: 'enemyType2' },
      { what: 'rocket', id: 1, flight: null },
      { what: 'grenade', id: 1, flight: null },
    ]);
    expect(threatsOf(incoming)[3]).toMatchObject({
      position: shot.origin,
      velocity: { x: 0, y: 0, z: 25 },
    });
  });

  it('is never her own rocket or grenade', () => {
    const hers: Incoming = {
      bolts: {},
      rockets: fireRocket(NO_ROCKETS, { shot, rocket: definition, by: playerId(0) }),
      grenades: launchGrenade(NO_GRENADES, { ...lobbed, by: playerId(0) }),
    };

    expect(threatsOf(hers)).toEqual([]);
  });

  it("is never another player's either: only what the enemies fire", () => {
    const theirs: Incoming = {
      bolts: {},
      rockets: fireRocket(NO_ROCKETS, { shot, rocket: definition, by: playerId(1) }),
      grenades: launchGrenade(NO_GRENADES, { ...lobbed, by: playerId(1) }),
    };

    expect(threatsOf(theirs)).toEqual([]);
  });

  it('is not a dud: a rocket tumbling with no blast left', () => {
    const live = fireRocket(NO_ROCKETS, { shot, rocket: definition, by: 4 });
    const dud = { ...live, flying: live.flying.map((rocket) => ({ ...rocket, dud: 0.5 })) };

    expect(threatsOf({ bolts: {}, rockets: live, grenades: NO_GRENADES })).toHaveLength(1);
    expect(threatsOf({ bolts: {}, rockets: dud, grenades: NO_GRENADES })).toEqual([]);
  });
});

describe('stopping a bolt (bullets)', () => {
  it('stops one within its range that is coming at her, and spends one of its ammo', () => {
    const bolt = boltAt(7, 3);
    const { drones, stopped } = guard({ threats: [bolt] });

    expect(stopped).toEqual([
      { drone: 0, kind: 'bullets', threat: bolt, from: OVERHEAD, at: bolt.position },
    ]);
    expect(spentOf(drones[0])).toEqual({ bullets: 1, projectiles: 0 });
  });

  it('lets be one out of its range: it is measured from the drone', () => {
    // 6 m is its range; a bolt at her chest's height is 1 m under the drone.
    const inside = boltAt(1, Math.sqrt(RANGE ** 2 - 1) - 0.01);
    const outside = boltAt(2, Math.sqrt(RANGE ** 2 - 1) + 0.01);

    expect(guard({ threats: [outside] }).stopped).toEqual([]);
    expect(guard({ threats: [inside] }).stopped).toHaveLength(1);
    // Retuned in the editor, its reach follows at once.
    expect(
      guard({ threats: [outside], kinds: kindsOf({ interceptRange: 8 }) }).stopped,
    ).toHaveLength(1);
  });

  it('lets go of one that has gone by: it is no longer coming at her', () => {
    const gone: Threat = { ...boltAt(1, -2), velocity: { x: 0, y: 0, z: 18 } };
    const across: Threat = { ...boltAt(2, 2), velocity: { x: 18, y: 0, z: 0 } };
    const drone = guard({ threats: [gone, across] });

    expect(drone.stopped).toEqual([]);
    expect(drone.drones[0].ammo).toBe(FULL_AMMO);
  });

  it('stops none it has no clear line to', () => {
    const bolt = boltAt(1, 4);
    // A wall across the line from the drone to the bolt.
    const wall: Box = { min: { x: -2, y: 0, z: -2.2 }, max: { x: 2, y: 4, z: -1.8 } };

    expect(guard({ threats: [bolt], blocks: [wall] }).stopped).toEqual([]);
    expect(guard({ threats: [bolt] }).stopped).toHaveLength(1);
  });

  it('stops one a step, the one nearest her first', () => {
    const far = boltAt(1, 4);
    const near = boltAt(2, 2);
    const first = guard({ threats: [far, near] });
    const second = guard({ drones: first.drones, threats: [far] });

    expect(first.stopped.map(({ threat }) => threat.id)).toEqual([2]);
    expect(second.stopped.map(({ threat }) => threat.id)).toEqual([1]);
    expect(spentOf(second.drones[0]).bullets).toBe(2);
  });

  it('does not stop a rocket with its bullets, nor a bolt with its projectiles', () => {
    const bullets = kindsOf({}, { interceptors: [{ kind: 'bullets' }] });
    const projectiles = kindsOf({}, { interceptors: [{ kind: 'projectiles' }] });
    const threats = [boltAt(1, 3), rocketAt(1, 3)];

    expect(guard({ threats, kinds: bullets }).stopped.map(({ threat }) => threat.what)).toEqual([
      'bolt',
    ]);
    expect(guard({ threats, kinds: projectiles }).stopped.map(({ threat }) => threat.what)).toEqual(
      ['rocket'],
    );
  });
});

describe('stopping a rocket or a grenade (projectiles)', () => {
  it('stops a rocket within its range, and spends one of its projectiles, no bullet', () => {
    const rocket = rocketAt(3, 4);
    const { drones, stopped } = guard({ threats: [rocket] });

    expect(stopped).toEqual([
      { drone: 0, kind: 'projectiles', threat: rocket, from: OVERHEAD, at: rocket.position },
    ]);
    expect(spentOf(drones[0])).toEqual({ bullets: 0, projectiles: 1 });
  });

  it('stops a grenade the same, at rest or flying by: its blast is the threat, wherever it goes', () => {
    const resting: Threat = {
      what: 'grenade',
      id: 5,
      flight: null,
      position: { x: 2, y: 0.12, z: 0 },
      velocity: { x: 0, y: 0, z: 0 },
    };
    const passing: Threat = { ...rocketAt(6, 3), velocity: { x: 25, y: 0, z: 0 } };

    expect(guard({ threats: [resting] }).stopped.map(({ threat }) => threat.id)).toEqual([5]);
    expect(guard({ threats: [passing] }).stopped.map(({ threat }) => threat.id)).toEqual([6]);
  });

  it('stops a bolt and a rocket in one step: a slot each', () => {
    const { drones, stopped } = guard({ threats: [boltAt(1, 3), rocketAt(1, 3)] });

    expect(stopped.map(({ kind }) => kind)).toEqual(['bullets', 'projectiles']);
    expect(spentOf(drones[0])).toEqual({ bullets: 1, projectiles: 1 });
  });
});

describe('its ammo', () => {
  /** Bolts fired at her one a step, `count` of them: how many the drone stopped, and how it is after. */
  function volley(count: number, kinds: DroneKinds) {
    let drones: Drone[] = [interceptor()];
    let stoppedSoFar = 0;

    for (let n = 0; n < count; n++) {
      const stepped = guard({ drones, threats: [boltAt(n + 1, 3)], kinds });
      drones = stepped.drones;
      stoppedSoFar += stepped.stopped.length;
    }

    return { drone: drones[0], stopped: stoppedSoFar };
  }

  it('stops twenty of thirty bolts with an ammo of twenty, and the rest fly on', () => {
    const twenty = kindsOf({ bulletAmmo: 20, bulletRecharge: 0 });
    const { drone, stopped } = volley(30, twenty);

    expect(stopped).toBe(20);
    expect(spentOf(drone).bullets).toBe(20);
    expect(outOfAmmo(drone, twenty[INTERCEPTOR])).toBe(false);
  });

  it('stops as many as its ammo and no more, a slot’s ammo its own', () => {
    const never = kindsOf({ bulletRecharge: 0, projectileRecharge: 0 });
    const { drone, stopped } = volley(BULLETS + 2, never);
    const rocket = guard({ drones: [drone], threats: [rocketAt(1, 3)], kinds: never });
    const another = guard({ drones: rocket.drones, threats: [rocketAt(2, 3)], kinds: never });

    expect(stopped).toBe(BULLETS);
    // Out of bullets, it still has its projectile.
    expect(rocket.stopped).toHaveLength(1);
    expect(another.stopped).toEqual([]);
    expect(outOfAmmo(drone, never[INTERCEPTOR])).toBe(false);
    expect(outOfAmmo(rocket.drones[0], never[INTERCEPTOR])).toBe(true);
  });

  it('gets one back every recharge, to the step, until it is full', () => {
    const spent = interceptor({
      ammo: { ...FULL_AMMO, bullets: { spent: BULLETS, recharged: 0 } },
    });
    const steps = Math.round(RECHARGE / STEP);
    let drones: Drone[] = [spent];
    const left: number[] = [];

    for (let n = 1; n <= steps * BULLETS + 5; n++) {
      drones = guard({ drones, threats: [] }).drones;
      if (n === steps - 1 || n % steps === 0) {
        left.push(
          ammoLeft(drones[0].ammo.bullets, supplyOf({ kind: 'bullets' }, TEST_INTERCEPTOR.tuning)),
        );
      }
    }

    expect(left).toEqual([0, 1, 2, 3]);
    // Full, it recharges nothing: as a drone just made.
    expect(drones[0].ammo).toEqual(FULL_AMMO);
  });

  it('stops again with what came back', () => {
    const steps = Math.round(RECHARGE / STEP);
    let drones: Drone[] = [
      interceptor({ ammo: { ...FULL_AMMO, bullets: { spent: BULLETS, recharged: 0 } } }),
    ];
    const stopped: number[] = [];

    for (let n = 1; n <= steps; n++) {
      const stepped = guard({ drones, threats: [boltAt(n, 3)] });
      drones = stepped.drones;
      stopped.push(...stepped.stopped.map(({ threat }) => threat.id));
    }

    // The one bolt of the step its first bullet came back in, and no other.
    expect(stopped).toEqual([steps]);
  });

  it('never gets one back with a recharge of 0', () => {
    const never = kindsOf({ bulletRecharge: 0 });
    let drones: Drone[] = [
      interceptor({ ammo: { ...FULL_AMMO, bullets: { spent: 2, recharged: 0 } } }),
    ];

    for (let n = 0; n < 600; n++) {
      drones = guard({ drones, threats: [], kinds: never }).drones;
    }

    expect(drones[0].ammo.bullets).toEqual({ spent: 2, recharged: 0 });
  });

  it('follows its type’s ammo as tuned: more at once, and no more to get back than it holds', () => {
    const supply = (ammo: number) => ({ ammo, recharge: RECHARGE });
    const use = { spent: 3, recharged: 0 };

    expect(ammoLeft(use, supply(3))).toBe(0);
    expect(ammoLeft(use, supply(10))).toBe(7);
    expect(ammoLeft(use, supply(1))).toBe(0);
    // Tuned down to 1 with 3 spent, it has 1 to get back, not 3.
    expect(rechargeAmmo(use, { supply: supply(1), dt: STEP })).toEqual({
      spent: 1,
      recharged: STEP,
    });
    expect(rechargeAmmo(use, { supply: supply(0), dt: STEP })).toEqual({ spent: 0, recharged: 0 });
  });

  it('leaves an interceptor that is full as it is', () => {
    const full = FULL_AMMO.bullets;

    expect(rechargeAmmo(full, { supply: { ammo: 3, recharge: 2 }, dt: STEP })).toBe(full);
  });
});

describe('a squad of them', () => {
  /** A second Interceptor, the other side of her head. */
  const second = () => interceptor({ id: 1, position: { x: 0.6, y: 2, z: 0 } });

  it('never stops the same thing twice: the first in lane order takes it', () => {
    const { drones, stopped } = guard({
      drones: [interceptor(), second()],
      threats: [boltAt(1, 3)],
    });

    expect(stopped.map(({ drone }) => drone)).toEqual([0]);
    expect(drones.map((drone) => spentOf(drone).bullets)).toEqual([1, 0]);
  });

  it('stops one each in a step', () => {
    const { stopped } = guard({
      drones: [interceptor(), second()],
      threats: [boltAt(1, 4), boltAt(2, 2)],
    });

    expect(stopped.map(({ drone, threat }) => [drone, threat.id])).toEqual([
      [0, 2],
      [1, 1],
    ]);
  });

  it('leaves the drones of a type with no interceptor as they are: they stop nothing', () => {
    const sentinel = interceptor({ type: TEST_DRONE.id });
    const { drones, stopped } = guard({
      drones: [sentinel],
      threats: [boltAt(1, 3), rocketAt(1, 3)],
    });

    expect(stopped).toEqual([]);
    expect(drones[0]).toBe(sentinel);
    expect(canIntercept(KINDS[TEST_DRONE.id])).toBe(false);
    expect(canIntercept(KINDS[INTERCEPTOR])).toBe(true);
    expect(outOfAmmo(sentinel, KINDS[TEST_DRONE.id])).toBe(false);
  });

  it('adds up what its drones have left, kind by kind, and has none of a kind no drone has', () => {
    const used: DroneAmmo = { ...FULL_AMMO, bullets: { spent: 2, recharged: 0 } };
    const squad = [
      interceptor({ ammo: used }),
      second(),
      interceptor({ id: 2, type: TEST_DRONE.id }),
    ];
    const bulletsOnly = kindsOf({}, { interceptors: [{ kind: 'bullets' }] });

    expect(squadAmmo(squad, KINDS)).toEqual({
      bullets: { left: 2 * BULLETS - 2, of: 2 * BULLETS },
      projectiles: { left: 2, of: 2 },
    });
    expect(squadAmmo(squad, bulletsOnly).projectiles).toBeNull();
    expect(squadAmmo([interceptor({ type: TEST_DRONE.id })], KINDS)).toEqual(NO_SQUAD_AMMO);
    expect(sameSquadAmmo(squadAmmo(squad, KINDS), squadAmmo(squad, KINDS))).toBe(true);
    expect(sameSquadAmmo(squadAmmo(squad, KINDS), squadAmmo(squad, bulletsOnly))).toBe(false);
    expect(sameSquadAmmo(squadAmmo(squad, KINDS), squadAmmo([second()], KINDS))).toBe(false);
  });
});

describe('when it stops nothing', () => {
  it('stops nothing while she is down, and recharges all the same', () => {
    const down = { ...OWNER, alive: false };
    const spent = interceptor({ ammo: { ...FULL_AMMO, bullets: { spent: 1, recharged: 0 } } });
    const { drones, stopped } = guard({ drones: [spent], threats: [boltAt(1, 3)], owner: down });

    expect(stopped).toEqual([]);
    expect(drones[0].ammo.bullets).toEqual({ spent: 1, recharged: STEP });
  });

  it('stops nothing while it lifts her: it is busy', () => {
    const lifting = interceptor({ lifting: true });

    expect(guard({ drones: [lifting], threats: [boltAt(1, 3)] }).stopped).toEqual([]);
  });
});

describe('what was stopped', () => {
  const shot = { origin: { x: 0, y: 1, z: -4 }, target: { x: 0, y: 1, z: 0 } };
  const definition = {
    weapon: TEST_LAUNCHER.id,
    speed: 25,
    reach: 0.4,
    radius: 0.07,
    launcher: TEST_ROCKETS,
  };
  const grenade = { weapon: TEST_GRENADE_LAUNCHER.id, speed: 20, grenade: TEST_GRENADES };
  const incoming: Incoming = {
    bolts: {
      enemyType1: launch(launch(EMPTY_FLIGHT, shot, 18).state, shot, 18).state,
      enemyType2: launch(EMPTY_FLIGHT, shot, 22).state,
    },
    rockets: fireRocket(fireRocket(NO_ROCKETS, { shot, rocket: definition, by: 4 }), {
      shot,
      rocket: definition,
      by: 4,
    }),
    grenades: launchGrenade(NO_GRENADES, {
      from: shot.origin,
      velocity: { x: 0, y: 0, z: 5 },
      grenade,
      by: 2,
    }),
  };
  const [bolt1, , runnerBolt, rocket1, , grenade1] = threatsOf(incoming);
  const stop = (threat: Threat): Interception => ({
    drone: 0,
    kind: threat.what === 'bolt' ? 'bullets' : 'projectiles',
    threat,
    from: OVERHEAD,
    at: threat.position,
  });

  it('is gone from what is in flight: that bolt of that type, that rocket, that grenade, and no other', () => {
    const left = withoutStopped(incoming, [bolt1, rocket1, grenade1].map(stop));

    expect(left.bolts.enemyType1.projectiles.map(({ id }) => id)).toEqual([2]);
    // The runners' bolt has the same id as the soldiers' first, and is another bolt.
    expect(left.bolts.enemyType2.projectiles.map(({ id }) => id)).toEqual([runnerBolt.id]);
    expect(left.rockets.flying.map(({ id }) => id)).toEqual([2]);
    expect(left.grenades.flying).toEqual([]);
    // Ids are never used twice: the next of each kind is as it was.
    expect(left.bolts.enemyType1.nextId).toBe(incoming.bolts.enemyType1.nextId);
    expect(left.rockets.nextId).toBe(incoming.rockets.nextId);
  });

  it('is what is in flight itself with nothing stopped', () => {
    expect(withoutStopped(incoming, [])).toEqual(incoming);
  });

  it('names the bodies to take out of the physics engine’s world: a rocket’s and a grenade’s, no bolt’s', () => {
    expect(bodiesStopped([bolt1, rocket1, grenade1].map(stop))).toEqual([
      rocketBody(rocket1.id),
      grenade1.id,
    ]);
  });

  it('is kept a moment to be drawn, each with an id of its own, then gone', () => {
    const shown = showInterceptions(NO_INTERCEPTIONS, [bolt1, rocket1].map(stop));
    const later = showInterceptions(ageInterceptions(shown, STEP), [stop(grenade1)]);
    let aged = later;
    // A step over: fifteen 60ths added up are a hair short of a quarter second.
    for (let n = 0; n <= Math.ceil(INTERCEPT.shown / STEP); n++) {
      aged = ageInterceptions(aged, STEP);
    }

    expect(shown.shown).toEqual([
      { id: 1, drone: 0, kind: 'bullets', from: OVERHEAD, at: bolt1.position, age: 0 },
      { id: 2, drone: 0, kind: 'projectiles', from: OVERHEAD, at: rocket1.position, age: 0 },
    ]);
    expect(later.shown.map(({ id, age }) => [id, age])).toEqual([
      [1, STEP],
      [2, STEP],
      [3, 0],
    ]);
    expect(aged.shown).toEqual([]);
    expect(aged.nextId).toBe(4);
    // With none kept and none made, nothing changes: a game with no Interceptor keeps one object.
    expect(ageInterceptions(NO_INTERCEPTIONS, STEP)).toBe(NO_INTERCEPTIONS);
    expect(showInterceptions(NO_INTERCEPTIONS, [])).toBe(NO_INTERCEPTIONS);
  });
});
