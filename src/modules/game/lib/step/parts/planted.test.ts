import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  createPhysicsWorld,
  loadPhysics,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, contentProblems, defaultTuning } from '@/modules/game/lib/content';
import { isUp } from '@/modules/game/lib/enemies';
import {
  TEST_C4,
  TEST_C4_ROUNDS,
  TEST_CONTENT,
  TEST_GUN,
  TEST_LEVEL_DEFINITION,
  TEST_PLANT,
  TEST_SAPPER,
  TEST_SAPPER_CONTENT,
  TEST_SWITCH,
} from '@/modules/game/lib/fixtures';
import { type GameStep, stepGame } from '@/modules/game/lib/game';
import { at, type Block, block, type BlockParams, type Vec3 } from '@/modules/game/lib/level';
import type { PlantTuning } from '@/modules/game/lib/planted';
import { playerId } from '@/modules/game/lib/seats';
import type { GameEvent } from '@/modules/game/lib/step/events';
import type { AimRay, GameInput } from '@/modules/game/lib/step/input';
import { herMagazines, herPlanted, thrownAway } from '@/modules/game/lib/step/readouts';
import { type GameSetup, gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState, type GameState, respawnEnemies } from '@/modules/game/lib/step/state';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import { sub, unit } from '@/modules/game/lib/vec3';

/** The charge she plants by hand, in a whole game's steps, on the real physics engine. */

const ID = TEST_C4.id;
const C4 = 1;
const GUN = 2;
/** Steps from planting to armed: 0.2 s and 0.3 s. */
const ARMED = 30;
let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

interface OpenParams {
  /** Where the one soldier stands: far off, out of the way, unless given. */
  soldier?: Vec3;
  /** Where it walks to and back: nowhere, unless given. */
  to?: Vec3;
  blocks?: Block[];
  plant?: Partial<PlantTuning>;
  charges?: number;
  switching?: boolean;
}

/** The C4 on 1 and her gun on 2, on a wide open floor, one soldier on it that never fires. */
function open({
  soldier = at(30, 30),
  to = soldier,
  blocks = [],
  plant,
  charges = 2,
  switching = false,
}: OpenParams = {}): GameSetup {
  const c4 = {
    ...TEST_C4,
    ...(switching ? { switch: TEST_SWITCH } : {}),
    plant: { ...TEST_PLANT, ...plant },
  };
  const content: Content = {
    ...TEST_SAPPER_CONTENT,
    weapons: TEST_SAPPER_CONTENT.weapons.map((weapon) => (weapon.id === ID ? c4 : weapon)),
    characters: [
      TEST_SAPPER_CONTENT.characters[0],
      { ...TEST_SAPPER, carries: { ...TEST_SAPPER.carries, charges } },
    ],
    levels: [
      {
        ...TEST_LEVEL_DEFINITION,
        id: 'wide',
        halfExtent: 40,
        blocks,
        enemies: [{ patrol: [soldier, to === soldier ? { ...to, z: to.z + 0.01 } : to] }],
        enemyTypes: ['enemyType1'],
      },
    ],
  };

  return gameSetup({
    content,
    level: 'wide',
    tuning: defaultTuning(content),
    seed: 1,
    mode: to === soldier ? 'frozen' : 'patrolling',
    loadout: { character: TEST_SAPPER.id, weapons: [ID, TEST_GUN.id], drones: [] },
  });
}

/** A block standing there. */
const standing = (params: Omit<BlockParams, 'color'>) => block({ ...params, color: '#888888' });

/** The crosshair's line at `target`, from a camera `up` metres up behind her, at the spawn. */
function toward({ x, y, z }: Vec3, setup: GameSetup, up = 1.8): AimRay {
  const { spawn } = setup.level;
  const origin = { x: spawn.x, y: up, z: spawn.z + 1 };

  return { origin, direction: unit(sub({ x, y, z }, origin))!, near: 1 };
}

interface Asked {
  /** Steps the trigger is pressed at, and let go of at. */
  plants?: readonly (readonly [from: number, to: number])[];
  /** Steps F is pressed at. */
  detonate?: readonly number[];
  aim: AimRay;
  pick?: (n: number) => GameInput['pick'];
}

/** A blast that hurts no one and throws no one, so she stays where she is. */
const HARMLESS: Partial<PlantTuning> = { blastDamage: 0, knockback: 0 };

/** What the player asks at step `n`. */
const asking =
  ({ plants = [], detonate = [], aim, pick = () => null }: Asked) =>
  (n: number): GameInput => ({
    intent: { forward: 0, strafe: 0, turn: 0, jump: false },
    cameraYaw: 0,
    aim,
    pick: pick(n),
    trigger: {
      held: plants.some(([from, to]) => n >= from && n < to),
      pressed: plants.some(([from]) => n === from),
      released: plants.some(([, to]) => n === to),
    },
    detonate: detonate.includes(n),
  });

interface PlayParams {
  setup: GameSetup;
  input: (n: number) => GameInput;
  steps: number;
  from?: GameState;
}

/** A game as it starts, but with no shield left from her arriving: a blast near her hurts her. */
function started(setup: GameSetup): GameState {
  const state = createGameState(setup);

  return { ...state, vitals: { ...state.vitals, shield: 0 } };
}

function play({ setup, input, steps, from = started(setup) }: PlayParams) {
  const bodies = createPhysicsWorld(rapier, { level: setup.level });
  onTestFinished(() => bodies.dispose());
  const states: GameState[] = [];
  const stepped: GameStep[] = [];
  let state = from;
  for (let n = 0; n < steps; n++) {
    const now = stepGame(state, {
      input: input(n),
      dt: STEP,
      setup,
      ports: { laser: createBoxLaserPort(), bodies },
    });
    state = now.state;
    stepped.push(now);
    states.push(state);
  }

  return { state, states, stepped, events: stepped.flatMap(({ events }) => events) };
}

/** What is heard of the charges: not the reload that follows one, nor what bursts. */
const CHARGES = ['plant', 'plantArmed', 'plantRefused', 'detonate'];
const sounds = (events: readonly GameEvent[]) =>
  events.flatMap((event) =>
    event.kind === 'sound' && CHARGES.includes(event.cue.name) ? [event.cue.name] : [],
  );
const burstsIn = (stepped: readonly GameStep[]) =>
  stepped.flatMap(({ events }, n) =>
    events.flatMap(({ kind }) => (kind === 'exploded' ? [n] : [])),
  );
/** What she has in her hand to plant. */
const left = (setup: GameSetup, state: GameState) =>
  herMagazines(setup, state)[C4]!.magazine.rounds;

/** A spot on the floor two metres ahead of her. */
const floorAhead = (setup: GameSetup): Vec3 => {
  const { x, z } = setup.level.spawn;

  return { x, y: 0, z: z - 2 };
};
/** Where she is asked to stand, in tests that put things round her. */
const { spawn: SPAWN } = TEST_LEVEL_DEFINITION;

/** Somewhere a charge is planted, or refused. */
interface Place {
  name: string;
  blocks: Block[];
  target: Vec3;
  normal: Vec3;
  /** How high the camera is, where it matters. */
  up?: number;
}

interface Refusal {
  name: string;
  params: OpenParams;
  target: Vec3;
  up?: number;
}

describe('a charge she plants', () => {
  it('is content with nothing wrong with it', () => {
    const { named, loops } = TEST_SAPPER_CONTENT.sounds;
    const library = [...Object.values(named), ...Object.values(loops)].map(({ file }) => file);

    expect(contentProblems(TEST_SAPPER_CONTENT, library)).toEqual(
      contentProblems(TEST_CONTENT, library),
    );
  });

  it('shows its spot while the trigger is held, and is planted there as it is let go of', () => {
    const setup = open();
    const aim = toward(floorAhead(setup), setup);
    const { states, events } = play({
      setup,
      input: asking({ aim, plants: [[2, 20]] }),
      steps: 25,
    });

    expect(states[1].targeting).toBeNull();
    for (const state of states.slice(2, 20)) {
      expect(state.targeting).toMatchObject({
        weapon: ID,
        radius: 0,
        lob: null,
        spot: { normal: { x: 0, y: 1, z: 0 }, may: true },
      });
      expect(state.planted.flying).toEqual([]);
    }
    expect(left(setup, states[19])).toBe(1);

    const [charge] = states[20].planted.flying;
    expect(charge).toMatchObject({ on: { kind: 'level' }, phase: 'placing', age: 0, weapon: ID });
    expect(charge.position).toEqual(states[19].targeting!.center);
    expect(left(setup, states[20])).toBe(0);
    expect(states[20].targeting).toBeNull();
    expect(sounds(events)).toEqual(['plant']);
    // No shot: no flash, no kick, and no enemy hears it.
    expect(events.map(({ kind }) => kind)).not.toContain('playerFired');
    // It is out of her hands until she has taken the next.
    const gone = ({ weapons }: GameState) => thrownAway(setup, { key: C4, weapons });
    expect([gone(states[19]), gone(states[20])]).toEqual([false, true]);
  });

  const { x, z } = SPAWN;
  const places: readonly Place[] = [
    {
      name: 'the floor',
      blocks: [],
      target: { x, y: 0, z: z - 2 },
      normal: { x: 0, y: 1, z: 0 },
    },
    {
      name: 'a wall',
      blocks: [standing({ x, z: z - 2.5, width: 6, height: 3, depth: 1 })],
      target: { x, y: 1.4, z: z - 2 },
      normal: { x: 0, y: 0, z: 1 },
    },
    {
      // The yard's ledge: 4 m by 3, half a metre thick, 1.6 m up. The camera looks up at it.
      name: 'the underside of a block that floats',
      blocks: [standing({ x, z: z - 2.5, width: 4, height: 0.5, depth: 3, baseY: 1.6 })],
      target: { x, y: 1.6, z: z - 2 },
      normal: { x: 0, y: -1, z: 0 },
      up: 0.5,
    },
  ];

  it.each(places)(
    'sticks to $name, and stays there armed until F',
    ({ blocks, target, normal, up }) => {
      const setup = open({ blocks });
      const input = asking({ aim: toward(target, setup, up), plants: [[0, 5]], detonate: [100] });
      const { states, stepped } = play({ setup, input, steps: 110 });

      const [charge] = states[5].planted.flying;
      expect(charge.normal).toEqual(normal);
      expect(charge.position.y).toBeCloseTo(target.y, 6);
      expect(states[99].planted.flying[0]).toMatchObject({
        position: charge.position,
        phase: 'armed',
      });
      expect(burstsIn(stepped)).toEqual([100]);
      expect(states[100].planted.flying).toEqual([]);
    },
  );

  it('goes with an enemy that walks and turns, where it was put on it', () => {
    const setup = open({ soldier: { x, y: 0, z: z - 2 }, to: { x: x + 8, y: 0, z: z - 6 } });
    const aim = toward({ x, y: 1.2, z: z - 2 }, setup);
    const { states } = play({ setup, input: asking({ aim, plants: [[0, 1]] }), steps: 300 });
    const lies = ({ planted, enemies: [enemy] }: GameState) => {
      const { position, normal } = planted.flying[0];
      const off = sub(position, enemy.position);

      return [
        off.x * Math.cos(enemy.facing) - off.z * Math.sin(enemy.facing),
        off.y,
        off.x * Math.sin(enemy.facing) + off.z * Math.cos(enemy.facing),
        normal.x * Math.cos(enemy.facing) - normal.z * Math.sin(enemy.facing),
      ];
    };
    const first = lies(states[1]);

    const facings = states.map(({ enemies: [{ facing }] }) => facing);
    const walked = states.map(({ enemies: [{ position }] }) => position.x);
    expect(Math.max(...facings) - Math.min(...facings)).toBeGreaterThan(0.5);
    expect(Math.max(...walked) - Math.min(...walked)).toBeGreaterThan(2);
    for (const state of states.slice(1)) {
      expect(state.planted.flying[0].on.kind).toBe('enemy');
      lies(state).forEach((each, k) => expect(each).toBeCloseTo(first[k], 9));
    }
  });
});

describe('a charge that arms in the very step F is pressed', () => {
  const setup = open({ charges: 2, plant: HARMLESS });
  const aim = toward(floorAhead(setup), setup);
  const heardIn = (step: GameStep) => sounds(step.events);

  it('goes off, and is not heard arming first', () => {
    const { stepped } = play({
      setup,
      input: asking({ aim, plants: [[0, 1]], detonate: [1 + ARMED] }),
      steps: 2 + ARMED,
    });

    expect(burstsIn(stepped)).toEqual([1 + ARMED]);
    expect(stepped.flatMap(heardIn)).toEqual(['plant', 'detonate']);
  });

  it('is refused a step before: it is heard arming in its own step', () => {
    const { stepped } = play({
      setup,
      input: asking({ aim, plants: [[0, 1]], detonate: [ARMED] }),
      steps: 2 + ARMED,
    });

    expect(burstsIn(stepped)).toEqual([]);
    expect(heardIn(stepped[ARMED])).toEqual(['plantRefused']);
    expect(heardIn(stepped[1 + ARMED])).toEqual(['plantArmed']);
  });
});

describe('a charge refused', () => {
  const refused = (setup: GameSetup, target: Vec3, more: Partial<Asked> = {}) =>
    play({
      setup,
      input: asking({ aim: toward(target, setup), plants: [[0, 5]], ...more }),
      steps: 10,
    });
  const { x, z } = SPAWN;

  const refusals: readonly Refusal[] = [
    { name: 'out of reach', params: {}, target: { x, y: 0, z: z - 6 } },
    {
      // The camera sees over a wall higher than she is.
      name: 'out of her sight',
      params: {
        blocks: [standing({ x, z: z - 1, width: 4, height: 2.2, depth: 0.2 })],
        plant: { reach: 9 },
      },
      target: { x, y: 0, z: z - 4 },
      up: 5,
    },
  ];

  it.each(refusals)(
    'is $name: red all the while, a click, and nothing spent',
    ({ params, target, up }) => {
      const setup = open(params);
      const { state, states, events } = refused(setup, target, { aim: toward(target, setup, up) });

      expect(states[4].targeting?.spot).toMatchObject({ may: false });
      expect(state.planted.flying).toEqual([]);
      expect(left(setup, state)).toBe(1);
      expect(sounds(events)).toEqual(['plantRefused']);
    },
  );

  it('is asked for on open sky: no spot, a click, and nothing spent', () => {
    const setup = open();
    const { state, states, events } = refused(setup, { x, y: 30, z: z - 3 });

    expect(states[4].targeting).toBeNull();
    expect(left(setup, state)).toBe(1);
    expect(sounds(events)).toEqual(['plantRefused']);
  });

  it('is past her cap: none in her hand, however long she waits, until the one planted bursts', () => {
    const setup = open({ charges: 1, plant: HARMLESS });
    const { states, stepped } = play({
      setup,
      input: asking({
        aim: toward(floorAhead(setup), setup),
        plants: [
          [0, 2],
          [200, 205],
        ],
      }),
      steps: 210,
    });

    expect(states[204].targeting).toBeNull();
    expect(sounds(stepped[200].events)).toEqual(['plantRefused']);
    expect(left(setup, states[209])).toBe(0);
    expect(states[209].planted.flying.map(({ id }) => id)).toEqual([1]);
  });

  it('is asked for while she reloads, or before it is up: a click at once', () => {
    const setup = open();
    const aim = toward(floorAhead(setup), setup);
    const reloading = play({
      setup,
      input: asking({
        aim,
        plants: [
          [0, 1],
          [5, 8],
        ],
      }),
      steps: 12,
    });
    expect(sounds(reloading.stepped[5].events)).toEqual(['plantRefused']);
    expect(reloading.state.planted.flying).toHaveLength(1);
    expect(sounds(reloading.events)).toEqual(['plant', 'plantRefused']);

    const slow = open({ switching: true });
    const switching = play({
      setup: slow,
      input: asking({
        aim,
        plants: [[43, 46]],
        pick: (n) => (n === 0 ? GUN : n === 40 ? C4 : null),
      }),
      steps: 50,
    });
    expect(sounds(switching.stepped[43].events)).toEqual(['plantRefused']);
    expect(switching.state.planted.flying).toEqual([]);
    expect(left(slow, switching.state)).toBe(1);
  });
});

describe('a charge called off', () => {
  it('spends nothing and says nothing, the button taken away', () => {
    const setup = open();
    const aim = toward(floorAhead(setup), setup);
    const pressed = asking({ aim, plants: [[0, 5]] });
    const { state, states, events } = play({
      setup,
      input: (n) => ({ ...pressed(n), trigger: { ...pressed(n).trigger, released: false } }),
      steps: 10,
    });

    expect(states[4].targeting).not.toBeNull();
    expect(state.targeting).toBeNull();
    expect(state.planted.flying).toEqual([]);
    expect(left(setup, state)).toBe(1);
    expect(sounds(events)).toEqual([]);
  });

  it('is by a switch to her other weapon', () => {
    const setup = open();
    const { state } = play({
      setup,
      input: asking({
        aim: toward(floorAhead(setup), setup),
        plants: [[0, 8]],
        pick: (n) => (n === 5 ? GUN : null),
      }),
      steps: 12,
    });

    expect(state.planted.flying).toEqual([]);
    expect(left(setup, state)).toBe(1);
  });
});

/** Two charges planted, the second at step 40. */
const TWO = [
  [0, 1],
  [35, 40],
] as const;

describe('F', () => {
  it('sets off both of hers in one step, whatever she holds, and each once', () => {
    const setup = open({ plant: HARMLESS });
    const { stepped, states, events } = play({
      setup,
      input: asking({
        aim: toward(floorAhead(setup), setup),
        plants: TWO,
        detonate: [100, 101, 110],
        pick: (n) => (n === 60 ? GUN : null),
      }),
      steps: 120,
    });

    expect(states[99].armed).toBe(GUN);
    expect(herPlanted(setup, states[99])).toEqual({ [C4]: { count: 2, of: 2 } });
    expect(burstsIn(stepped)).toEqual([100, 100]);
    expect(herPlanted(setup, states[100])).toEqual({ [C4]: { count: 0, of: 2 } });
    // Pressed again with nothing planted, it says nothing.
    expect(sounds(events).filter((name) => name === 'detonate' || name === 'plantRefused')).toEqual(
      ['detonate'],
    );
  });

  it('leaves one that is not armed yet, which no blast sets off or moves', () => {
    const setup = open({ plant: HARMLESS });
    const { stepped, states } = play({
      setup,
      input: asking({
        aim: toward(floorAhead(setup), setup),
        plants: TWO,
        detonate: [50, 40 + ARMED],
      }),
      steps: 90,
    });

    expect(burstsIn(stepped)).toEqual([50, 40 + ARMED]);
    expect(states[50].planted.flying).toHaveLength(1);
    expect(states[60].planted.flying[0].position).toEqual(states[49].planted.flying[1].position);
  });

  it('clicks with none of them armed, and bursts nothing', () => {
    const setup = open();
    const { stepped, events } = play({
      setup,
      input: asking({
        aim: toward(floorAhead(setup), setup),
        plants: [[0, 1]],
        detonate: [ARMED],
      }),
      steps: ARMED + 5,
    });

    expect(burstsIn(stepped)).toEqual([]);
    expect(sounds(events)).toContain('plantRefused');
  });

  it('leaves another’s', () => {
    const setup = open();
    const planted = play({
      setup,
      input: asking({ aim: toward(floorAhead(setup), setup), plants: [[0, 1]] }),
      steps: 60,
    }).state;
    const theirs: GameState = {
      ...planted,
      planted: {
        ...planted.planted,
        flying: planted.planted.flying.map((charge) => ({ ...charge, by: playerId(1) })),
      },
    };
    const { state, events } = play({
      setup,
      input: asking({ aim: toward(floorAhead(setup), setup), detonate: [0] }),
      steps: 3,
      from: theirs,
    });

    expect(state.planted.flying).toHaveLength(1);
    expect(sounds(events)).toEqual([]);
  });

  it('hurts whoever is near by the charge’s blast, and downs its enemy once', () => {
    const { x, z } = SPAWN;
    const setup = open({ soldier: { x, y: 0, z: z - 2 }, plant: { blastDamage: 250 } });
    const { states, stepped, events } = play({
      setup,
      input: asking({
        aim: toward({ x, y: 1.2, z: z - 2 }, setup),
        plants: TWO,
        detonate: [80, 85],
      }),
      steps: 100,
    });

    expect(states[79].planted.flying.map(({ on }) => on.kind)).toEqual(['enemy', 'enemy']);
    expect(burstsIn(stepped)).toEqual([80, 80]);
    expect(states[79].enemies.every(isUp)).toBe(true);
    expect(states[80].enemies.some(isUp)).toBe(false);
    expect(events.filter(({ kind }) => kind === 'enemiesDown')).toHaveLength(1);
    expect(states[80].enemiesDown).toBe(1);
    // She stood within it too.
    expect(states[80].vitals.health).toBeLessThan(states[79].vitals.health);
  });
});

/** Steps of its cooldown: half a second. */
const COOLDOWN = TEST_C4_ROUNDS.reload / STEP;

describe('its cooldown', () => {
  it('begins as the charge bursts, and gives her another every time', () => {
    const setup = open({ charges: 1, plant: HARMLESS });
    // Planted, set off 40 steps later, and again once it is back: more often than any reserve.
    const rounds = Array.from({ length: 8 }, (_, n) => n * 100);
    const { states, stepped } = play({
      setup,
      input: asking({
        aim: toward(floorAhead(setup), setup),
        plants: rounds.map((n) => [n, n + 1] as const),
        detonate: rounds.map((n) => n + 41),
      }),
      steps: 800,
    });

    expect(burstsIn(stepped)).toEqual(rounds.map((n) => n + 41));
    for (const n of rounds) {
      expect(left(setup, states[n + 41 + COOLDOWN - 1])).toBe(0);
      expect(left(setup, states[n + 41 + COOLDOWN])).toBe(1);
    }
  });

  it('runs with her other weapon in her hands, put away in the middle of it or before', () => {
    const { x, z } = SPAWN;
    const setup = open({ charges: 1, plant: HARMLESS });
    const back = (away: number) =>
      play({
        setup,
        input: asking({
          aim: toward({ x, y: 0, z: z - 2 }, setup),
          plants: [[0, 1]],
          detonate: [50],
          pick: (n) => (n === away ? GUN : null),
        }),
        steps: 100,
      }).states.findIndex((state, n) => n > 1 && left(setup, state) === 1);

    expect([back(20), back(60), back(99)]).toEqual(Array(3).fill(50 + COOLDOWN));
  });

  it('runs with another player’s planted: only hers count against her cap', () => {
    const setup = open({ charges: 1, plant: HARMLESS });
    const aim = toward(floorAhead(setup), setup);
    const first = play({ setup, input: asking({ aim, plants: [[0, 1]] }), steps: 60 }).state;
    expect(left(setup, first)).toBe(0);
    const theirs: GameState = {
      ...first,
      planted: {
        ...first.planted,
        flying: first.planted.flying.map((charge) => ({ ...charge, by: playerId(1) })),
      },
    };
    const { state, states, events } = play({
      setup,
      from: theirs,
      input: asking({ aim, plants: [[COOLDOWN + 5, COOLDOWN + 6]] }),
      steps: COOLDOWN + 10,
    });

    expect(left(setup, states[COOLDOWN + 4])).toBe(1);
    expect(state.planted.flying.map(({ by }) => by)).toEqual([playerId(1), playerId(0)]);
    expect(sounds(events)).toEqual(['plant']);
  });

  it('is not hurried by the reload key', () => {
    const setup = open({ charges: 1, plant: HARMLESS });
    const input = asking({ aim: toward(floorAhead(setup), setup), plants: [[0, 1]] });
    const { state } = play({ setup, input: (n) => ({ ...input(n), reload: true }), steps: 90 });

    expect(left(setup, state)).toBe(0);
  });
});

describe('her going down', () => {
  it('bursts all of hers in the step after, armed or not, each once', () => {
    const { x, z } = SPAWN;
    // An enemy beside the charges, and a wound that fells her: the blast of the first.
    const setup = open({ soldier: { x, y: 0, z: z - 3 }, plant: { blastDamage: 250 } });
    const aim = toward(floorAhead(setup), setup);
    const { state } = play({ setup, input: asking({ aim, plants: TWO }), steps: 45 });
    expect(state.planted.flying.map(({ phase }) => phase)).toEqual(['armed', 'placing']);

    const down: GameState = {
      ...state,
      vitals: { ...state.vitals, health: 0, downFor: 0 },
    };
    const { states, stepped, events } = play({
      setup,
      from: down,
      input: asking({ aim }),
      steps: 5,
    });

    expect(burstsIn(stepped)).toEqual([0, 0]);
    expect(states[0].planted.flying).toEqual([]);
    expect(states[0].enemies.some(isUp)).toBe(false);
    expect(events.filter(({ kind }) => kind === 'enemiesDown')).toHaveLength(1);
  });

  it('is by her own charge too: the rest of them follow', () => {
    const setup = open({ plant: { blastDamage: 250 } });
    const aim = toward(floorAhead(setup), setup);
    const { states, stepped } = play({
      setup,
      input: asking({ aim, plants: TWO, detonate: [45] }),
      steps: 50,
    });

    expect(states[45].vitals.health).toBe(0);
    expect(states[45].planted.flying).toHaveLength(1);
    expect(burstsIn(stepped)).toEqual([45, 46]);
    expect(states[46].planted.flying).toEqual([]);
  });
});

describe('a charge gone with no burst', () => {
  const { x, z } = SPAWN;

  it('goes with its enemy, however it goes down, and as they all come back', () => {
    const setup = open({ soldier: { x, y: 0, z: z - 2 } });
    const aim = toward({ x, y: 1.2, z: z - 2 }, setup);
    const { state } = play({ setup, input: asking({ aim, plants: [[0, 1]] }), steps: 50 });
    expect(state.planted.flying).toHaveLength(1);

    const hurt: GameState = {
      ...state,
      enemies: state.enemies.map((enemy) => ({ ...enemy, health: 1 })),
    };
    const shot = play({
      setup,
      from: hurt,
      input: (n) => ({
        ...asking({ aim, pick: () => (n === 0 ? GUN : null) })(n),
        trigger: { held: n > 0, pressed: n === 1 },
      }),
      steps: 30,
    });
    expect(shot.state.enemies.some(isUp)).toBe(false);
    expect(shot.state.planted.flying).toEqual([]);
    // Gone in the very step it fell.
    expect(shot.states.findIndex(({ enemies }) => !enemies.some(isUp))).toBe(
      shot.states.findIndex(({ planted }) => planted.flying.length === 0),
    );
    expect(burstsIn(shot.stepped)).toEqual([]);

    expect(respawnEnemies(state, setup.world).planted.flying).toEqual([]);
  });

  it('goes as it expires', () => {
    const setup = open({ plant: { expires: 1 } });
    const { states, stepped } = play({
      setup,
      input: asking({ aim: toward(floorAhead(setup), setup), plants: [[0, 1]] }),
      steps: 80,
    });

    // A second: 60 steps from the one it was planted in.
    expect(states.filter(({ planted }) => planted.flying.length > 0)).toHaveLength(60);
    expect(burstsIn(stepped)).toEqual([]);
  });
});

describe('a game with charges planted, through JSON', () => {
  it('goes there and back unchanged, on a wall and on an enemy, and is played on from it', () => {
    const { x, z } = SPAWN;
    const wall = standing({ x: x + 2.5, z: z - 1, width: 1, height: 3, depth: 4 });
    const setup = open({
      soldier: { x, y: 0, z: z - 2 },
      to: { x: x - 6, y: 0, z: z - 5 },
      blocks: [wall],
    });
    const [enemy, side] = [
      toward({ x, y: 1.2, z: z - 2 }, setup),
      toward({ x: x + 2, y: 1.2, z: z - 1 }, setup),
    ];
    const input = (n: number) =>
      asking({ aim: n < 20 ? enemy : side, plants: TWO, detonate: [150] })(n);
    const { states, stepped } = play({ setup, input, steps: 200 });

    expect(states[60].planted.flying.map(({ on }) => on.kind)).toEqual(['enemy', 'level']);
    expect(burstsIn(stepped)).toEqual([150, 150]);
    for (const state of states) {
      expect(JSON.parse(JSON.stringify(state))).toStrictEqual(state);
    }

    const kept = JSON.parse(JSON.stringify(states[59])) as GameState;
    const on = play({ setup, input: (n) => input(n + 60), steps: 60, from: kept });
    expect(on.states).toEqual(states.slice(60, 120));
  });
});
