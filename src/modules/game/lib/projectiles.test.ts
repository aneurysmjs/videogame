import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import type { BodiesPort } from '@/modules/game/lib/bodies';
import { STEP } from '@/modules/game/lib/clock';
import type { Burst } from '@/modules/game/lib/explosions';
import {
  TEST_CONTENT,
  TEST_GRENADE_LAUNCHER,
  TEST_GRENADES,
  TEST_LAUNCHER,
  TEST_ROCKETS,
  TEST_TUNING,
} from '@/modules/game/lib/fixtures';
import { type Grenades, launchGrenade, NO_GRENADES } from '@/modules/game/lib/grenades';
import type { Box, Colliders, Vec3 } from '@/modules/game/lib/level';
import {
  blastIn,
  type ProjectileDefinitions,
  projectileDefinitions,
  type Projectiles,
  type StepProjectilesParams,
  stepProjectiles,
} from '@/modules/game/lib/projectiles';
import { fireRocket, NO_ROCKETS, ROCKET, type Rockets } from '@/modules/game/lib/rockets';
import type { Tuning } from '@/modules/game/lib/tuning';
import { tunedWeapon } from '@/modules/game/lib/weaponRegistry';

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** What every weapon of the fixtures fires, as `tuning` has them. */
function definitionsAs(tuning: Tuning): ProjectileDefinitions {
  return projectileDefinitions(
    TEST_CONTENT.weapons.map((definition) => ({
      definition,
      tuned: tunedWeapon(definition, tuning),
    })),
  );
}

const DEFINITIONS = definitionsAs(TEST_TUNING);
const ROCKET_OF = DEFINITIONS.rockets[TEST_LAUNCHER.id];
const GRENADE_OF = DEFINITIONS.grenades[TEST_GRENADE_LAUNCHER.id];

/** A wall 3 m high across x −5 to 5, its near face at z −10. */
const WALL: Box = { min: vec(-5, 0, -10.5), max: vec(5, 3, -10) };
const LEVEL: Colliders = { halfExtent: 30, blocks: [WALL] };

/** A rocket of the test launcher's, by her, from `origin` toward `target`. */
function rocketFrom(state: Rockets, origin: Vec3, target: Vec3): Rockets {
  return fireRocket(state, { shot: { origin, target }, rocket: ROCKET_OF, by: ROCKET.player });
}

/** A grenade of the test launcher's, by her, dropped from `from` going at `velocity`. */
function grenadeFrom(state: Grenades, from: Vec3, velocity: Vec3): Grenades {
  return launchGrenade(state, { from, velocity, grenade: GRENADE_OF, by: ROCKET.player });
}

const STEP_PARAMS: StepProjectilesParams = { dt: STEP, movers: [], definitions: DEFINITIONS };

describe('projectileDefinitions', () => {
  it('says what each launcher fires, as tuned, and nothing for the rest', () => {
    expect(Object.keys(DEFINITIONS.rockets)).toEqual([TEST_LAUNCHER.id]);
    expect(Object.keys(DEFINITIONS.grenades)).toEqual([TEST_GRENADE_LAUNCHER.id]);
    expect(ROCKET_OF).toEqual({
      weapon: TEST_LAUNCHER.id,
      speed: TEST_LAUNCHER.tuning.speed,
      reach: TEST_LAUNCHER.shot.length / 2,
      radius: TEST_LAUNCHER.shot.width / 2,
      launcher: TEST_ROCKETS,
    });
    expect(GRENADE_OF).toEqual({
      weapon: TEST_GRENADE_LAUNCHER.id,
      speed: TEST_GRENADE_LAUNCHER.tuning.speed,
      grenade: TEST_GRENADES,
    });
  });

  it('reads the tuning over each weapon’s file', () => {
    const retuned = definitionsAs({
      ...TEST_TUNING,
      weapons: { ...TEST_TUNING.weapons, [TEST_LAUNCHER.id]: { speed: 30, damage: 10 } },
      launchers: { [TEST_LAUNCHER.id]: { ...TEST_ROCKETS, range: 25 } },
      grenades: {
        [TEST_GRENADE_LAUNCHER.id]: { ...TEST_TUNING.grenades[TEST_GRENADE_LAUNCHER.id], fuse: 1 },
      },
    });

    expect(retuned.rockets[TEST_LAUNCHER.id]).toMatchObject({ speed: 30, launcher: { range: 25 } });
    expect(retuned.grenades[TEST_GRENADE_LAUNCHER.id].grenade).toEqual({
      ...TEST_GRENADES,
      fuse: 1,
    });
  });

  it('gives each blast its weapon’s, and none to a weapon that fires no projectile', () => {
    expect(blastIn(DEFINITIONS, TEST_LAUNCHER.id)).toEqual(TEST_ROCKETS);
    expect(blastIn(DEFINITIONS, TEST_GRENADE_LAUNCHER.id)).toEqual(TEST_GRENADES);
    const others = TEST_CONTENT.weapons.filter(
      ({ id }) => id !== TEST_LAUNCHER.id && id !== TEST_GRENADE_LAUNCHER.id,
    );

    expect(others.map(({ id }) => blastIn(DEFINITIONS, id))).toEqual(others.map(() => null));
  });
});

describe('stepProjectiles', () => {
  /** One rocket along −z from (0, 1, 0), and one grenade made at (6, 1, 0), not yet in a world. */
  const BOTH: Projectiles = {
    rockets: rocketFrom(NO_ROCKETS, vec(0, 1, 0), vec(0, 1, -10)),
    grenades: grenadeFrom(NO_GRENADES, vec(6, 1, 0), vec(0, 0, -5)),
  };

  it('moves nothing without a world: every one waits for it where it was made', () => {
    const flown = stepProjectiles(BOTH, STEP_PARAMS);

    expect(flown.rockets).toBe(BOTH.rockets);
    expect(flown.grenades).toBe(BOTH.grenades);
    expect(flown.bursts).toEqual([]);
    expect(flown.knocks).toEqual([]);
  });

  it('steps the world once a step, with or without grenades', () => {
    const calls: string[] = [];
    const port: BodiesPort = {
      add: ({ id }) => calls.push(`add ${id}`),
      addRod: ({ id }) => calls.push(`add rod ${id}`),
      remove: (id) => calls.push(`remove ${id}`),
      push: () => {},
      orient: () => {},
      place: () => calls.push('place'),
      step: () => {
        calls.push('step');

        return { bodies: [], touches: [] };
      },
    };
    const none: Projectiles = { rockets: NO_ROCKETS, grenades: NO_GRENADES };
    stepProjectiles(none, { ...STEP_PARAMS, port });
    stepProjectiles(BOTH, { ...STEP_PARAMS, port });

    // Both go in, the rocket first; the world no longer had either: each is let go of, and
    // nothing bursts.
    expect(calls).toEqual([
      'place',
      'step',
      'add rod -1',
      'add 1',
      'place',
      'step',
      'remove -1',
      'remove 1',
    ]);
  });

  describe('on a real world', () => {
    let rapier: RapierModule;

    beforeAll(async () => {
      rapier = await loadPhysics();
    });

    function worldOn(level: Colliders): PhysicsWorld {
      const world = createPhysicsWorld(rapier, { level });
      onTestFinished(() => world.dispose());

      return world;
    }

    interface Flown {
      /** Every burst, and the step it came in. */
      bursts: Burst[];
      steps: number[];
      after: Projectiles;
    }

    /** `from` flown on `world` for `steps` steps. */
    function flyOn(world: PhysicsWorld, from: Projectiles, steps: number): Flown {
      let after = from;
      const bursts: Burst[] = [];
      const at: number[] = [];
      for (let n = 0; n < steps; n++) {
        const flown = stepProjectiles(after, { ...STEP_PARAMS, port: world });
        after = flown;
        bursts.push(...flown.bursts);
        at.push(...flown.bursts.map(() => n));
      }

      return { bursts, steps: at, after: { rockets: after.rockets, grenades: after.grenades } };
    }

    it('bursts a rocket and a grenade in one step, the rocket’s first, each once', () => {
      const world = worldOn(LEVEL);
      // Its nose 0.2 m from the wall: the world's sweep stops it there in the first step, and
      // tells of the touch in the second.
      const nose = WALL.max.z + 0.2 + ROCKET_OF.reach;
      const lobbed = grenadeFrom(NO_GRENADES, vec(4, 1, 0), vec(0, 0, -5));
      const both: Projectiles = {
        rockets: rocketFrom(NO_ROCKETS, vec(0, 1, nose), vec(0, 1, -20)),
        // On a fuse of two steps: it bursts in its second.
        grenades: {
          ...lobbed,
          flying: lobbed.flying.map((each) => ({ ...each, fuse: 2 * STEP })),
        },
      };
      const { bursts, steps, after } = flyOn(world, both, 30);

      expect(steps).toEqual([1, 1]);
      expect(bursts.map(({ weapon }) => weapon)).toEqual([
        TEST_LAUNCHER.id,
        TEST_GRENADE_LAUNCHER.id,
      ]);
      expect(after.rockets.flying).toEqual([]);
      expect(after.grenades.flying).toEqual([]);
      expect(world.bodyCount()).toBe(0);
    });

    it('ends every one it fired exactly once, and leaves nothing in the world', () => {
      const world = worldOn(LEVEL);
      let rockets = NO_ROCKETS;
      let grenades = NO_GRENADES;
      for (const x of [-3, 0, 3]) {
        rockets = rocketFrom(rockets, vec(x, 1, 0), vec(x, 1, -10));
        grenades = grenadeFrom(grenades, vec(x, 2, 4), vec(0, 3, -4));
      }
      const { bursts, after } = flyOn(world, { rockets, grenades }, 240);

      expect(bursts.filter(({ weapon }) => weapon === TEST_LAUNCHER.id)).toHaveLength(3);
      expect(bursts.filter(({ weapon }) => weapon === TEST_GRENADE_LAUNCHER.id)).toHaveLength(3);
      expect(after.rockets.flying).toEqual([]);
      expect(after.grenades.flying).toEqual([]);
      expect(world.bodyCount()).toBe(0);
    });
  });
});
