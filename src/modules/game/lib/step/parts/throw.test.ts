import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import type { BodiesPort, Touch } from '@/modules/game/lib/bodies';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, contentProblems, defaultTuning } from '@/modules/game/lib/content';
import type { BlastTuning } from '@/modules/game/lib/explosions';
import {
  TEST_CONTENT,
  TEST_FRAG,
  TEST_FRAG_GRENADE,
  TEST_FRAG_ROUNDS,
  TEST_GUN,
  TEST_LEVEL_DEFINITION,
  TEST_SHRAPNEL,
  TEST_SWITCH,
  TEST_THROW,
} from '@/modules/game/lib/fixtures';
import { type GameStep, stepGame } from '@/modules/game/lib/game';
import { at, type Block, block, type BlockParams, type Vec3 } from '@/modules/game/lib/level';
import type { GameEvent } from '@/modules/game/lib/step/events';
import type { AimRay, GameInput } from '@/modules/game/lib/step/input';
import { herMagazines, thrownAway } from '@/modules/game/lib/step/readouts';
import { type GameSetup, gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState, type GameState } from '@/modules/game/lib/step/state';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import type { ThrowTuning } from '@/modules/game/lib/throw';
import { add, length, sub, unit } from '@/modules/game/lib/vec3';

/** The grenade she throws by hand, in a whole game's steps, on the real physics engine. */

const ID = TEST_FRAG_GRENADE.id;
const GUN = 1;
const FRAG = 2;
let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

interface OpenParams {
  /** Where the one soldier stands: far off, out of the way, unless given. */
  soldier?: Vec3;
  blocks?: Block[];
  thrown?: Partial<ThrowTuning>;
  grenade?: Partial<BlastTuning> & Partial<typeof TEST_FRAG>;
  shrapnel?: Partial<typeof TEST_SHRAPNEL>;
  switching?: boolean;
  seed?: number;
}

/** Her gun on 1 and the grenade on 2, on a wide open floor, one soldier standing still. */
function open({
  soldier = at(30, 30),
  blocks = [],
  thrown,
  grenade,
  shrapnel,
  switching = false,
  seed = 1,
}: OpenParams = {}): GameSetup {
  const frag = {
    ...TEST_FRAG_GRENADE,
    ...(switching ? { switch: TEST_SWITCH } : {}),
    grenade: { ...TEST_FRAG, ...grenade },
    throw: { ...TEST_THROW, ...thrown },
    shrapnel: { ...TEST_SHRAPNEL, ...shrapnel },
  };
  const content: Content = {
    ...TEST_CONTENT,
    weapons: [...TEST_CONTENT.weapons, frag],
    levels: [
      {
        ...TEST_LEVEL_DEFINITION,
        id: 'wide',
        halfExtent: 40,
        blocks,
        enemies: [{ patrol: [soldier, add(soldier, { x: 0, y: 0, z: 1 })] }],
        enemyTypes: ['enemyType1'],
      },
    ],
  };

  return gameSetup({
    content,
    level: 'wide',
    tuning: defaultTuning(content),
    seed,
    mode: 'frozen',
    loadout: { character: TEST_CONTENT.characters[0].id, weapons: [TEST_GUN.id, ID], drones: [] },
  });
}

/** A block standing there. */
const standing = (params: Omit<BlockParams, 'color'>) => block({ ...params, color: '#888888' });

/** The crosshair's line, level, from behind her: `turned` radians round to her right. */
function level(turned = 0, up = 0): AimRay {
  const direction = unit({ x: Math.sin(turned), y: up, z: -Math.cos(turned) })!;

  return { origin: { x: 0, y: 2, z: 9 }, direction, near: 3 };
}

/** Nothing asked, the grenade in her hand, the camera behind her: forward is where she aims. */
const IDLE: GameInput = {
  intent: { forward: 0, strafe: 0, turn: 0, jump: false },
  cameraYaw: 0,
  trigger: { held: false, pressed: false },
  aim: level(),
  pick: FRAG,
};

/** The trigger pressed at step 0 and let go of at step `until`. */
const throwAt =
  (until: number, more: Partial<GameInput> = {}) =>
  (n: number): GameInput => ({
    ...IDLE,
    trigger: { held: n < until, pressed: n === 0, released: n === until },
    ...more,
  });

interface PlayParams {
  setup: GameSetup;
  input: (n: number) => GameInput;
  steps: number;
  from?: GameState;
  /** Without the physics engine, as before it has loaded. */
  bare?: boolean;
}

/** `steps` steps: each step's game and events, and what touched what, in order. */
function play({ setup, input, steps, from = createGameState(setup), bare = false }: PlayParams) {
  const world = createPhysicsWorld(rapier, { level: setup.level });
  onTestFinished(() => world.dispose());
  const touches: (Touch & { step: number })[] = [];
  const states: GameState[] = [];
  const stepped: GameStep[] = [];
  const bodies: BodiesPort = {
    ...world,
    step() {
      const result = world.step();
      touches.push(...result.touches.map((touch) => ({ ...touch, step: states.length })));

      return result;
    },
  };
  let state = from;

  for (let n = 0; n < steps; n++) {
    const now = stepGame(state, {
      input: input(n),
      dt: STEP,
      setup,
      ports: { laser: createBoxLaserPort(), ...(bare ? {} : { bodies }) },
    });
    state = now.state;
    stepped.push(now);
    states.push(state);
  }

  return { state, states, stepped, touches, events: stepped.flatMap(({ events }) => events) };
}

const sounds = (events: readonly GameEvent[]) =>
  events.flatMap((event) => (event.kind === 'sound' ? [event.cue.name] : []));
/** The steps in which something exploded. */
const burstsIn = (stepped: readonly GameStep[]) =>
  stepped.flatMap(({ events }, n) => (events.some(({ kind }) => kind === 'exploded') ? [n] : []));
/** What she has left: in her hand, and spare. */
const left = (setup: GameSetup, state: GameState) => {
  const { magazine } = herMagazines(setup, state)[FRAG]!;

  return [magazine.rounds, magazine.spare];
};
/** Where the arc ends. */
const landing = ({ targeting }: GameState) => targeting!.center;

/** How far `point` is from the nearest point of the line through `points`, in order. */
function offPath(point: Vec3, points: readonly Vec3[]): number {
  return Math.min(
    ...points.slice(1).map((to, n) => {
      const from = points[n];
      const way = sub(to, from);
      const far = way.x ** 2 + way.y ** 2 + way.z ** 2;
      const back = sub(point, from);
      const share = far > 0 ? (back.x * way.x + back.y * way.y + back.z * way.z) / far : 0;

      return length(sub(point, add(from, way, Math.min(1, Math.max(0, share)))));
    }),
  );
}

describe('a grenade she throws', () => {
  it('is content with nothing wrong with it', () => {
    const content = { ...TEST_CONTENT, weapons: [...TEST_CONTENT.weapons, TEST_FRAG_GRENADE] };
    const { named, loops } = TEST_CONTENT.sounds;
    const LIBRARY = [...Object.values(named), ...Object.values(loops)].map(({ file }) => file);

    expect(contentProblems(content, LIBRARY)).toEqual(contentProblems(TEST_CONTENT, LIBRARY));
  });

  it('leaves her hand as the trigger is let go of, once, and spends a round', () => {
    const setup = open();
    const { states, events } = play({ setup, input: throwAt(20), steps: 25 });

    expect(states[19].grenades.flying).toEqual([]);
    expect(left(setup, states[19])).toEqual([1, 3]);
    expect(states[20].grenades.flying).toHaveLength(1);
    expect(left(setup, states[20])).toEqual([0, 3]);
    expect(states[20].targeting).toBeNull();
    expect(sounds(events).filter((name) => name.startsWith('grenade'))).toEqual([
      'grenadePin',
      'grenadeThrow',
    ]);
    // No shot: no flash, no kick, and no enemy hears it.
    expect(events.map(({ kind }) => kind)).not.toContain('playerFired');
  });

  it('takes the next from its spares, and is out of her hands until it has', () => {
    const setup = open();
    const seconds = (each: number) => Math.round(each / STEP);
    const { states } = play({ setup, input: throwAt(1), steps: seconds(1) });
    const gone = (state: GameState) => thrownAway(setup, { key: FRAG, weapons: state.weapons });

    expect(gone(states[0])).toBe(false);
    expect(gone(states[1])).toBe(true);
    expect(left(setup, states.at(-1)!)).toEqual([1, 2]);
    expect(gone(states.at(-1)!)).toBe(false);
    expect(thrownAway(setup, { key: GUN, weapons: states[1].weapons })).toBe(false);
  });

  it('runs out: every spare thrown, and no more', () => {
    const setup = open();
    // A throw every second and a half.
    const { state, events } = play({
      setup,
      input: (n) => throwAt(5)(n % 90),
      steps: 90 * (TEST_FRAG_ROUNDS.reserve! + 4),
    });

    expect(sounds(events).filter((name) => name === 'grenadeThrow')).toHaveLength(4);
    expect(left(setup, state)).toEqual([0, 0]);
    expect(events.filter(({ kind }) => kind === 'exploded')).toHaveLength(4);
  });

  it('bursts on its fuse, from the step it left her hand in, whatever it touched', () => {
    const { stepped, touches } = play({ setup: open(), input: throwAt(10), steps: 200 });

    expect(touches.length).toBeGreaterThan(0);
    // Two seconds are 120 steps, that of the throw the first.
    expect(burstsIn(stepped)).toEqual([10 + 119]);
  });

  it('bounces the same twice', () => {
    const wall = standing({ x: 0, z: -4, width: 6, height: 3, depth: 1 });
    const once = () => play({ setup: open({ blocks: [wall] }), input: throwAt(10), steps: 140 });

    const [first, second] = [once(), once()];
    expect(first.touches.length).toBeGreaterThan(1);
    expect(second.states).toEqual(first.states);
    expect(second.touches).toEqual(first.touches);
  });
});

describe('the arc she sees', () => {
  const cases: readonly [name: string, setup: OpenParams, input: Partial<GameInput>][] = [
    ['level, on the floor', {}, {}],
    ['up, further off', {}, { aim: level(0.3, 0.5) }],
    ['down, at her feet', {}, { aim: level(-0.4, -0.6) }],
    ['on the run', {}, { intent: { ...IDLE.intent, forward: 1 }, run: true }],
    ['stepping sideways', {}, { intent: { ...IDLE.intent, strafe: 1 } }],
    ['into a wall', { blocks: [standing({ x: 0, z: -1, width: 6, height: 4, depth: 1 })] }, {}],
    [
      'on top of a block',
      { blocks: [standing({ x: 0, z: -6, width: 6, height: 1, depth: 6 })] },
      {},
    ],
    ['at someone', { soldier: at(0, 0) }, { aim: level(0, -0.15) }],
  ];

  it.each(cases)(
    'ends where it first touches, on the real physics engine: %s',
    (_, params, more) => {
      const { states, touches } = play({
        setup: open(params),
        input: throwAt(40, more),
        steps: 160,
      });
      // The arc shown in the step before, moved on by her own step: her last frame of it.
      const shown = landing(states[39]);
      const moved = sub(states[40].player.position, states[39].player.position);
      const [first] = touches;

      // Where the engine had it before that step, and where that step would take it: the way between
      // passes where the arc ended. (Where it says they touched is up to a step's slide further on.)
      const { position, velocity } = states[first.step - 1].grenades.flying[0];
      const way = [position, add(position, velocity, STEP)];
      expect(offPath(add(shown, moved), way)).toBeLessThan(0.05);
      // And when: within a step of the flight it was drawn for.
      const seconds = states[39].targeting!.lob!.seconds;
      expect(Math.abs(first.step - 40 - seconds / STEP)).toBeLessThan(1.6);
    },
  );

  it('is the very throw: it leaves from where, and as fast as, the arc said', () => {
    const { states } = play({ setup: open(), input: throwAt(30), steps: 31 });
    const { from, velocity } = states[29].targeting!.lob!;
    const [grenade] = states[30].grenades.flying;

    // A step on from her hand.
    expect(length(sub(grenade.position, add(from, velocity, STEP)))).toBeLessThan(0.01);
  });

  it('has no circle, and no cooking to show', () => {
    const { state } = play({ setup: open(), input: throwAt(99), steps: 30 });

    expect(state.targeting).toMatchObject({ weapon: ID, radius: 0, charge: 0 });
  });

  it('follows her as she moves, and as she turns', () => {
    const moving = play({
      setup: open(),
      input: throwAt(99, { intent: { ...IDLE.intent, strafe: 1 } }),
      steps: 60,
    });
    const [early, late] = [moving.states[29], moving.states[59]];
    const stepped = sub(late.player.position, early.player.position);
    expect(length(stepped)).toBeGreaterThan(0.5);
    expect(length(sub(sub(landing(late), landing(early)), stepped))).toBeLessThan(0.05);

    const turning = play({
      setup: open(),
      input: (n) => throwAt(99, { aim: level(n * 0.02) })(n),
      steps: 60,
    });
    for (const [n, state] of turning.states.entries()) {
      const { velocity } = state.targeting!.lob!;
      expect(Math.atan2(velocity.x, -velocity.z)).toBeCloseTo(n * 0.02, 6);
    }
  });

  it('is her own going’s share further', () => {
    const forward = { ...IDLE.intent, forward: 1 };
    const reachOf = (inherit: number) => {
      const { state } = play({
        setup: open({ grenade: { inherit } }),
        input: throwAt(99, { intent: forward, run: true }),
        steps: 40,
      });

      return length(sub(landing(state), state.player.position));
    };

    expect(reachOf(1)).toBeGreaterThan(reachOf(0) + 1);
  });
});

describe('a throw refused, or called off', () => {
  const press = (n: number, on: number) => ({ held: n >= on, pressed: n === on, released: false });

  it('is refused before the physics engine has loaded: no arc, no round spent', () => {
    const setup = open();
    const { state, events } = play({ setup, input: throwAt(20), steps: 30, bare: true });

    expect(state.targeting).toBeNull();
    expect(state.grenades.flying).toEqual([]);
    expect(left(setup, state)).toEqual([1, 3]);
    expect(sounds(events)).toEqual([]);
  });

  it('is refused while the next is taken in hand, and while its rate’s wait runs', () => {
    const setup = open();
    // Half a second to take the next; a second between two throws.
    const pressing = (on: number) =>
      play({
        setup,
        input: (n) => (n <= 5 ? throwAt(5)(n) : { ...IDLE, trigger: press(n, on) }),
        steps: 100,
      });

    // Pressed at the reload, or at the wait after it, and held on: it aims none, ever.
    for (const on of [15, 45]) {
      const { states } = pressing(on);
      expect(states.slice(5).every(({ targeting }) => targeting === null)).toBe(true);
    }
    // Pressed once both are over, it does.
    expect(pressing(70).state.targeting).not.toBeNull();
  });

  it('is refused while she switches to it', () => {
    const setup = open({ switching: true });
    const { states } = play({
      setup,
      input: (n) => ({ ...IDLE, trigger: press(n, 5) }),
      steps: 60,
    });

    expect(states.every(({ targeting }) => targeting === null)).toBe(true);
  });

  it('is not begun again by a second press while one is aimed', () => {
    const setup = open();
    const { states, events } = play({
      setup,
      input: (n) => ({ ...IDLE, trigger: { held: true, pressed: n === 0 || n === 10 } }),
      steps: 20,
    });

    expect(states.every(({ targeting }) => targeting !== null)).toBe(true);
    expect(states.at(-1)!.weapons[ID].charge).toBeCloseTo(19 * STEP, 9);
    expect(sounds(events)).toEqual(['grenadePin']);
  });

  const calledOff: readonly [name: string, input: (n: number) => GameInput][] = [
    [
      'the button taken away',
      (n) => ({ ...IDLE, trigger: { held: n < 20, pressed: n === 0, released: false } }),
    ],
    ['a switch of weapon', (n) => (n < 20 ? throwAt(99)(n) : { ...throwAt(25)(n), pick: GUN })],
  ];

  it.each(calledOff)('is called off by %s, and spends nothing', (_, input) => {
    const setup = open();
    const { states, state, events } = play({ setup, input, steps: 60 });

    expect(states[19].targeting).not.toBeNull();
    expect(states.slice(20).every(({ targeting }) => targeting === null)).toBe(true);
    expect(state.grenades).toEqual(createGameState(setup).grenades);
    expect(left(setup, state)).toEqual([1, 3]);
    expect(sounds(events)).not.toContain('grenadeThrow');
    // And the next press aims again.
    const again = play({ setup, input: throwAt(9), steps: 5, from: state });
    expect(again.state.targeting).not.toBeNull();
  });
});

describe('cooking', () => {
  it('leaves with what is left of its fuse: it bursts as long after the press, held or thrown', () => {
    for (const held of [5, 60, 110]) {
      const setup = open({ thrown: { cook: true } });
      const { stepped, states } = play({ setup, input: throwAt(held), steps: 200 });

      expect(burstsIn(stepped)).toEqual([119]);
      expect(states[held - 1].targeting!.charge).toBeCloseTo((held - 1) / 120, 6);
    }
  });

  it('bursts in her hand once, held too long: her round spent, and she is hurt by it', () => {
    // Half a second longer than her shield from having just come in.
    const setup = open({ thrown: { cook: true }, grenade: { fuse: 2.5 } });
    const { stepped, states, events } = play({ setup, input: throwAt(999), steps: 200 });
    const [before, burst] = [states[148], states[149]];

    expect(burstsIn(stepped)).toEqual([149]);
    expect(states.every(({ grenades }) => grenades.flying.length === 0)).toBe(true);
    // Its id is used up: the next's shrapnel is rolled anew.
    expect(burst.grenades.nextId).toBe(before.grenades.nextId + 1);
    expect(left(setup, burst)).toEqual([0, 3]);
    expect(burst.vitals.health).toBeLessThan(before.vitals.health);
    expect(burst.targeting).toBeNull();
    expect(sounds(events)).not.toContain('grenadeThrow');
  });

  it('shows an arc no longer than the fuse left', () => {
    const setup = open({ thrown: { cook: true } });
    const { states } = play({ setup, input: throwAt(999), steps: 119 });

    expect(states[116].targeting!.lob!.seconds).toBeCloseTo(4 * STEP, 6);
  });
});

describe('its shrapnel', () => {
  /** A soldier 6 m off, past the blast's 5 m when it bursts at her feet's front. */
  const near = (more: OpenParams = {}) =>
    open({ soldier: at(0, -2), shrapnel: { count: 200 }, ...more });
  /** One lying where she drops it: straight down before her. */
  const dropped = throwAt(5, { aim: level(0, -3) });
  const soldierOf = ({ enemies }: GameState) => enemies[0];

  it('is the same for the same seed, and another for another', () => {
    const rays = (seed: number) =>
      play({ setup: open({ seed }), input: dropped, steps: 130 }).states.flatMap(({ explosions }) =>
        explosions.going.map(({ shrapnel }) => shrapnel),
      )[0];

    expect(rays(1)).toHaveLength(TEST_SHRAPNEL.count);
    expect(rays(1)).toEqual(rays(1));
    expect(rays(2)).not.toEqual(rays(1));
  });

  it('hurts past the blast, and a wall stops it', () => {
    const health = (blocks: Block[]) => {
      const { state } = play({ setup: near({ blocks }), input: dropped, steps: 130 });
      const [exploded] = state.explosions.going;
      expect(length(sub(exploded.at, soldierOf(state).position))).toBeGreaterThan(5);

      return soldierOf(state).health;
    };
    const whole = soldierOf(createGameState(near())).health;
    const hurt = whole - health([]);

    expect(hurt).toBeGreaterThan(0);
    expect(hurt % TEST_SHRAPNEL.damage).toBe(0);
    expect(health([standing({ x: 0, z: 0, width: 8, height: 4, depth: 0.5 })])).toBe(whole);
  });

  it('takes someone down once, with the blast, in one step', () => {
    const { events, state } = play({
      setup: near({ soldier: at(0, 3.5) }),
      input: dropped,
      steps: 130,
    });

    expect(events.filter(({ kind }) => kind === 'enemiesDown')).toHaveLength(1);
    expect(soldierOf(state).downFor).not.toBeNull();
    expect(sounds(events).filter((name) => name === 'enemyDown')).toHaveLength(1);
  });

  it('hurts her too', () => {
    const { states } = play({
      // Its blast takes nothing: what she loses, the shrapnel took.
      setup: open({ grenade: { blastDamage: 0 }, shrapnel: { count: 200 } }),
      input: dropped,
      steps: 130,
    });

    expect(Math.min(...states.map(({ vitals }) => vitals.health))).toBeLessThan(
      states[0].vitals.health,
    );
  });
});

describe('a game with grenades thrown, through JSON', () => {
  it('goes there and back unchanged, aiming, in flight and bursting', () => {
    const setup = open({ soldier: at(0, -4), thrown: { cook: true } });
    const { states } = play({ setup, input: (n) => throwAt(30)(n % 90), steps: 400 });

    expect(states.some(({ targeting }) => targeting !== null)).toBe(true);
    expect(states.some(({ explosions }) => explosions.going.some((each) => each.shrapnel))).toBe(
      true,
    );
    for (const state of states) {
      expect(JSON.parse(JSON.stringify(state))).toStrictEqual(state);
    }
  });

  it('is played on from it: her throw goes on where it was', () => {
    const setup = open();
    const input = throwAt(30);
    const { states } = play({ setup, input, steps: 25 });
    const kept = JSON.parse(JSON.stringify(states[14])) as GameState;
    const on = play({ setup, input: (n) => input(n + 15), steps: 10, from: kept });

    expect(on.states).toEqual(states.slice(15));
  });
});
