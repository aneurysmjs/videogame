import { beforeAll, describe, expect, it } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, defaultTuning, type Loadout } from '@/modules/game/lib/content';
import { chestOf, isUp } from '@/modules/game/lib/enemies';
import {
  TEST_CAMERA,
  TEST_CONTENT,
  TEST_GUN,
  TEST_HER_FOUR,
  TEST_LEVEL_DEFINITION,
  TEST_SALVO,
  TEST_SALVO_LAUNCHER,
} from '@/modules/game/lib/fixtures';
import { stepGame } from '@/modules/game/lib/game';
import { inHand } from '@/modules/game/lib/inventory';
import { block, type Vec3 } from '@/modules/game/lib/level';
import { isWalkable } from '@/modules/game/lib/navigation';
import { wrapAngle } from '@/modules/game/lib/orbit';
import { sightPivot } from '@/modules/game/lib/scope';
import type { GameEvent } from '@/modules/game/lib/step/events';
import type { GameInput } from '@/modules/game/lib/step/input';
import { type GameSetup, gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState, type GameState } from '@/modules/game/lib/step/state';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import { BENCH_STAGES, type BenchPlan, type BenchStage, stageAt } from '@/modules/studio/lib/bench';
import {
  botAim,
  type BotDecision,
  botInput,
  type BotMemory,
  botStep,
  botTrigger,
  nearestPlace,
  ROUTE_PLACES,
  routePlaces,
  routeRound,
  startBot,
} from '@/modules/studio/lib/benchBot';

/** A run of stages as long as told, in steps, in their order. */
function planOf(lengths: readonly number[]): BenchPlan {
  let from = 0;
  const stages = BENCH_STAGES.map((stage, index) => {
    const planned = {
      stage,
      from,
      to: from + lengths[index],
      mode:
        stage === 'firefight' || stage === 'heavy'
          ? ('fighting' as const)
          : ('patrolling' as const),
    };
    from = planned.to;

    return planned;
  });

  return { stages, steps: from, marks: [] };
}

/** Long enough for every weapon of the heavy stage, once round and on to the first again. */
const PLAN = planOf([60, 240, 360, 900, 120]);

/** `TEST_CONTENT` with the grenade launcher that charges a salvo in place of hers. */
const SALVO_CONTENT: Content = {
  ...TEST_CONTENT,
  weapons: TEST_CONTENT.weapons.map((each) =>
    each.id === TEST_SALVO_LAUNCHER.id ? TEST_SALVO_LAUNCHER : each,
  ),
};

/** A step of a run played by the bot. */
interface PlayedStep {
  step: number;
  stage: BenchStage;
  /** Her memory as the step began, what she asked of it and what the step was given. */
  before: BotMemory;
  decision: BotDecision;
  input: GameInput;
  /** The game as the step began, and as it left it. */
  was: GameState;
  state: GameState;
  events: GameEvent[];
}

interface PlayParams {
  content?: Content;
  loadout?: Loadout;
  plan?: BenchPlan;
  /** Steps played: the plan's unless given. */
  steps?: number;
  delay?: number;
  seed?: number;
}

let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

/** A game on `content`'s test level, as the benchmark sets one up. */
function setupOf(content: Content, loadout: Loadout, seed = 7): GameSetup {
  return gameSetup({
    content,
    level: TEST_LEVEL_DEFINITION.id,
    tuning: defaultTuning(content),
    seed,
    mode: 'patrolling',
    untouchable: true,
    loadout,
  });
}

/** The way round the test level from its spawn, as a run's first player walks it. */
function wayRound({ level, world }: GameSetup): Vec3[] {
  const places = routePlaces(world.grid, level.halfExtent);

  return routeRound(world.grid, {
    from: level.spawn,
    places,
    first: nearestPlace(places, level.spawn),
  });
}

/**
 * A run on the fixtures' level, played by the bot with no camera of her own (`botInput`), the
 * enemies doing what each stage says, on a real physics world.
 */
function play({
  content = TEST_CONTENT,
  loadout = TEST_HER_FOUR,
  plan = PLAN,
  steps = plan.steps,
  delay = 0,
  seed = 7,
}: PlayParams = {}): PlayedStep[] {
  let setup = setupOf(content, loadout, seed);
  const script = { plan, route: wayRound(setup), lens: TEST_CAMERA, delay };
  const world = createPhysicsWorld(rapier, { level: setup.level });
  const laser = createBoxLaserPort();
  const played: PlayedStep[] = [];
  let state = createGameState(setup);
  let memory = startBot(TEST_CAMERA, state.player.facing);

  for (let step = 0; step < steps; step++) {
    const { stage, mode } = stageAt(plan, step);
    setup = setup.mode === mode ? setup : { ...setup, mode };
    const turn = botStep(memory, { step, state, setup, script });
    const input = botInput({
      before: memory,
      decision: turn.decision,
      feet: state.player.position,
      lens: TEST_CAMERA,
      side: inHand(setup.carried, state.armed).hold.side,
    });
    const stepped = stepGame(state, { input, dt: STEP, setup, ports: { laser, bodies: world } });
    played.push({
      step,
      stage,
      before: memory,
      decision: turn.decision,
      input,
      was: state,
      state: stepped.state,
      events: stepped.events,
    });
    memory = turn.memory;
    state = stepped.state;
  }
  world.dispose();

  return played;
}

/** The steps of `played` in `stage`. */
function during(played: readonly PlayedStep[], stage: BenchStage): PlayedStep[] {
  return played.filter((each) => each.stage === stage);
}

/** How many events of `kind` `steps` caused. */
function count(steps: readonly PlayedStep[], kind: GameEvent['kind']): number {
  return steps.reduce((sum, { events }) => sum + events.filter((e) => e.kind === kind).length, 0);
}

function flat(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

describe('routePlaces', () => {
  const { level, world } = setupOf(TEST_CONTENT, TEST_HER_FOUR);

  it('is places someone can stand, evenly round the level’s middle', () => {
    const places = routePlaces(world.grid, level.halfExtent);

    expect(places).toHaveLength(ROUTE_PLACES);
    for (const place of places) {
      expect(isWalkable(world.grid, place)).toBe(true);
      expect(Math.hypot(place.x, place.z)).toBeLessThan(level.halfExtent);
    }
    // The first is straight ahead of the middle (+z), the third to its side (+x).
    expect(places[0].z).toBeGreaterThan(2);
    expect(places[2].x).toBeGreaterThan(2);
  });

  it('moves a place that is in a block to the nearest one that is not', () => {
    const blocked = gameSetup({
      content: {
        ...TEST_CONTENT,
        levels: [
          {
            ...TEST_LEVEL_DEFINITION,
            blocks: [block({ x: 0, z: 4.5, width: 2, depth: 2, height: 2, color: '#888888' })],
          },
        ],
      },
      level: TEST_LEVEL_DEFINITION.id,
      tuning: defaultTuning(TEST_CONTENT),
      seed: 1,
    });
    const [first] = routePlaces(blocked.world.grid, blocked.level.halfExtent);

    expect(isWalkable(blocked.world.grid, { x: 0, y: 0, z: 4.5 })).toBe(false);
    expect(isWalkable(blocked.world.grid, first)).toBe(true);
    expect(flat(first, { x: 0, y: 0, z: 4.5 })).toBeLessThan(3);
  });
});

describe('nearestPlace', () => {
  it('is the place nearest a point, by its index', () => {
    const places = [
      { x: 0, y: 0, z: 5 },
      { x: 5, y: 0, z: 0 },
      { x: 0, y: 0, z: -5 },
    ];

    expect(nearestPlace(places, { x: 4, y: 0, z: 1 })).toBe(1);
    expect(nearestPlace(places, { x: 0, y: 0, z: -9 })).toBe(2);
  });
});

describe('routeRound', () => {
  it('goes to the first place, through every place, and back to the first', () => {
    const { level, world } = setupOf(TEST_CONTENT, TEST_HER_FOUR);
    const places = routePlaces(world.grid, level.halfExtent);
    const route = routeRound(world.grid, { from: level.spawn, places, first: 3 });

    for (const place of places) {
      expect(route.some((point) => flat(point, place) < 0.6)).toBe(true);
    }
    expect(flat(route[route.length - 1], places[3])).toBeLessThan(0.6);
    // Every point of it can be stood on: it goes round the blocks, not through them.
    for (const point of route) {
      expect(isWalkable(world.grid, point)).toBe(true);
    }
  });
});

describe('botTrigger', () => {
  it('is pressed as she begins to hold it, and let go of as she stops', () => {
    expect(botTrigger({ fire: false }, { fire: true })).toEqual({
      held: true,
      pressed: true,
      released: false,
    });
    expect(botTrigger({ fire: true }, { fire: true })).toEqual({
      held: true,
      pressed: false,
      released: false,
    });
    expect(botTrigger({ fire: true }, { fire: false })).toEqual({
      held: false,
      pressed: false,
      released: true,
    });
    expect(botTrigger({ fire: false }, { fire: false })).toEqual({
      held: false,
      pressed: false,
      released: false,
    });
  });
});

describe('botAim', () => {
  const feet = { x: 2, y: 0, z: -3 };
  const orbit = { yaw: 0.7, pitch: 0.3, distance: 3.2 };

  it('is the ray from a camera behind the point it turns about, through that point', () => {
    const aim = botAim({ orbit, feet, lens: TEST_CAMERA, side: 0.2, share: 0 });
    const pivot = sightPivot({ feet, yaw: orbit.yaw, lens: TEST_CAMERA, side: 0.2, share: 0 });

    expect(Math.hypot(aim.direction.x, aim.direction.y, aim.direction.z)).toBeCloseTo(1);
    expect(aim.near).toBeCloseTo(3.2);
    expect(aim.origin.x + aim.direction.x * aim.near).toBeCloseTo(pivot.x);
    expect(aim.origin.y + aim.direction.y * aim.near).toBeCloseTo(pivot.y);
    expect(aim.origin.z + aim.direction.z * aim.near).toBeCloseTo(pivot.z);
    // Tilted down onto her: the camera is above the point, and looks down.
    expect(aim.direction.y).toBeLessThan(0);
  });

  it('is from her eye with a scope all the way up', () => {
    const aim = botAim({ orbit, feet, lens: TEST_CAMERA, side: 0.2, share: 1 });
    const eye = sightPivot({ feet, yaw: orbit.yaw, lens: TEST_CAMERA, side: 0.2, share: 1 });

    expect(aim.near).toBeCloseTo(0);
    expect(aim.origin.x).toBeCloseTo(eye.x);
    expect(aim.origin.y).toBeCloseTo(eye.y);
    expect(aim.origin.z).toBeCloseTo(eye.z);
  });
});

describe('a run played by the bot', () => {
  let run: PlayedStep[];

  beforeAll(() => {
    run = play();
  });

  it('is the same run every time', () => {
    const again = play();

    expect(JSON.stringify(again.at(-1)?.state)).toBe(JSON.stringify(run.at(-1)?.state));
    expect(again.map(({ decision }) => decision)).toEqual(run.map(({ decision }) => decision));
  });

  it('stands and looks all the way round in the warm-up', () => {
    const warmup = during(run, 'warmup');
    const turned = warmup.reduce(
      (sum, { before, decision }) => sum + wrapAngle(before.orbit.yaw - decision.orbit.yaw),
      0,
    );

    expect(turned).toBeCloseTo(Math.PI * 2);
    expect(warmup.every(({ decision }) => decision.intent.forward === 0 && !decision.fire)).toBe(
      true,
    );
    expect(flat(warmup[0].was.player.position, warmup.at(-1)!.state.player.position)).toBeLessThan(
      0.01,
    );
  });

  it('walks her way round in the patrol, then runs it, firing nothing', () => {
    const patrol = during(run, 'patrol');
    const walked = patrol.reduce(
      (sum, { was, state }) => sum + flat(was.player.position, state.player.position),
      0,
    );

    expect(walked).toBeGreaterThan(8);
    expect(patrol.slice(0, 120).every(({ decision }) => !decision.run)).toBe(true);
    expect(patrol.slice(120).every(({ decision }) => decision.run)).toBe(true);
    expect(patrol.some(({ decision }) => decision.intent.jump)).toBe(true);
    expect(count(patrol, 'playerFired')).toBe(0);
  });

  it('holds her fire as the firefight begins, then fires her gun at the enemies', () => {
    const firefight = during(run, 'firefight');

    expect(count(firefight.slice(0, 90), 'playerFired')).toBe(0);
    expect(count(firefight, 'playerFired')).toBeGreaterThan(10);
    expect(firefight.every(({ state }) => state.armed === 1)).toBe(true);
    expect(inHand(setupOf(TEST_CONTENT, TEST_HER_FOUR).carried, 1).weapon.id).toBe(TEST_GUN.id);
  });

  it('fires only with the crosshair on what she aims at', () => {
    const shot = during(run, 'firefight').find(
      ({ decision, was }) => decision.fire && was.enemies.some(isUp),
    );
    const { was, input } = shot!;
    const [nearest] = was.enemies
      .filter(isUp)
      .sort(
        (a, b) => flat(a.position, was.player.position) - flat(b.position, was.player.position),
      );
    const chest = chestOf(nearest.position);
    const to = {
      x: chest.x - input.aim.origin.x,
      y: chest.y - input.aim.origin.y,
      z: chest.z - input.aim.origin.z,
    };
    const far = Math.hypot(to.x, to.y, to.z);
    const along =
      (to.x * input.aim.direction.x + to.y * input.aim.direction.y + to.z * input.aim.direction.z) /
      far;

    // Within a few degrees of the line from the camera to its chest.
    expect(Math.acos(Math.min(1, along))).toBeLessThan(0.08);
  });

  it('looks through her scope for the second half of the firefight', () => {
    const firefight = during(run, 'firefight');

    expect(firefight.slice(0, 180).every(({ decision }) => !decision.scope)).toBe(true);
    expect(firefight.slice(180).every(({ decision }) => decision.scope)).toBe(true);
    expect(during(run, 'heavy').some(({ decision }) => decision.scope)).toBe(false);
  });

  it('fires each heavy weapon in turn: two rockets, grenades, then her laser, and round again', () => {
    const heavy = during(run, 'heavy');
    /** The keys she had picked through the stage, each once as it changed. */
    const keys = heavy
      .map(({ state }) => state.armed)
      .filter((key, index, all) => key !== all[index - 1]);

    expect(keys.slice(0, 4)).toEqual([2, 3, 4, 2]);
    // Two rockets from her launcher before she first puts it away.
    const untilGrenades = heavy.slice(
      0,
      heavy.findIndex(({ state }) => state.armed === 3),
    );
    const rockets = untilGrenades.filter(
      ({ was, state }) => state.rockets.flying.length > was.rockets.flying.length,
    );
    expect(rockets).toHaveLength(2);
    expect(
      heavy.some(({ was, state }) => state.grenades.flying.length > was.grenades.flying.length),
    ).toBe(true);
    expect(heavy.filter(({ state }) => state.beam !== null).length).toBeGreaterThan(120);
    expect(count(heavy, 'exploded')).toBeGreaterThan(2);
  });

  it('asks for a weapon only while another is picked', () => {
    for (const { decision, was } of run) {
      expect(decision.pick === was.armed).toBe(false);
    }
    expect(run.filter(({ decision }) => decision.pick !== null).length).toBeLessThan(12);
  });

  it('takes her gun up again and runs on in the aftermath, firing nothing', () => {
    const aftermath = during(run, 'aftermath');

    expect(aftermath.at(-1)?.state.armed).toBe(1);
    expect(aftermath.every(({ decision }) => decision.run && !decision.fire)).toBe(true);
  });

  it('turns the camera no faster than a hand would', () => {
    for (const { before, decision, stage } of run) {
      if (stage !== 'warmup') {
        expect(Math.abs(wrapAngle(decision.orbit.yaw - before.orbit.yaw))).toBeLessThanOrEqual(
          4 * STEP + 1e-9,
        );
      }
    }
  });
});

describe('a run played a little later', () => {
  it('does the same things as many steps after', () => {
    const late = play({ delay: 50, steps: 500 });
    const stages = late.map(({ decision, step }) => ({
      step,
      standing: decision.intent.forward === 0 && decision.intent.strafe === 0,
    }));

    // Still looking round until the warm-up and her wait are over, then on her way.
    expect(stages.slice(0, 110).every(({ standing }) => standing)).toBe(true);
    expect(stages.slice(112, 200).some(({ standing }) => !standing)).toBe(true);
    expect(count(late.slice(0, 300 + 50 + 90), 'playerFired')).toBe(0);
  });
});

describe('a launcher that charges a salvo', () => {
  it('is held until its circle reaches the enemy, then let go of', () => {
    const heavy = during(play({ content: SALVO_CONTENT }), 'heavy');
    const charging = heavy.filter(({ state }) => state.salvo.phase === 'charging');
    const sent = heavy.filter(({ state }) => state.salvo.phase === 'firing');
    const full = Math.round(TEST_SALVO.chargeDuration / STEP);

    expect(charging.length).toBeGreaterThan(4);
    expect(charging.length).toBeLessThanOrEqual(full + 2);
    expect(sent.length).toBeGreaterThan(0);
    // On to her laser once the last grenade has left.
    expect(heavy.findIndex(({ state }) => state.armed === 4)).toBeGreaterThan(
      heavy.indexOf(sent.at(-1)!),
    );
  });
});

describe('a player with a gun alone', () => {
  it('fires it through the heavy stage too', () => {
    const [her] = TEST_CONTENT.characters;
    const run = play({ loadout: { character: her.id, weapons: [TEST_GUN.id], drones: [] } });
    const heavy = during(run, 'heavy');

    expect(count(heavy, 'playerFired')).toBeGreaterThan(10);
    expect(run.every(({ decision }) => decision.pick === null)).toBe(true);
  });
});
