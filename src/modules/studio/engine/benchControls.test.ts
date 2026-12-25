import { beforeAll, describe, expect, it } from 'vitest';
import type { Controls } from '@/modules/game/engine/controls';
import {
  createPhysicsWorld,
  loadPhysics,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import { STEP } from '@/modules/game/lib/clock';
import { defaultTuning } from '@/modules/game/lib/content';
import {
  TEST_CAMERA,
  TEST_CONTENT,
  TEST_HER_FOUR,
  TEST_LEVEL_DEFINITION,
} from '@/modules/game/lib/fixtures';
import { stepGame } from '@/modules/game/lib/game';
import { inHand } from '@/modules/game/lib/inventory';
import type { Trigger } from '@/modules/game/lib/shooting';
import { type GameSetup, gameSetup } from '@/modules/game/lib/step/setup';
import { createGameState, type GameState } from '@/modules/game/lib/step/state';
import { createBoxLaserPort } from '@/modules/game/lib/testLaserPort';
import { createBenchControls } from '@/modules/studio/engine/benchControls';
import { BENCH_STAGES, type BenchPlan, stageAt } from '@/modules/studio/lib/bench';
import {
  type BotDecision,
  botInput,
  type BotMemory,
  type BotScript,
  botStep,
  botTrigger,
  startBot,
} from '@/modules/studio/lib/benchBot';
import { benchSeats, type Seat } from '@/modules/studio/lib/benchSeats';

/** A run of a second of warm-up, then stages long enough for her gun and each heavy weapon. */
const LENGTHS = [60, 120, 360, 600, 60];
const PLAN: BenchPlan = (() => {
  let from = 0;
  const stages = BENCH_STAGES.map((stage, index) => {
    const planned = {
      stage,
      from,
      to: from + LENGTHS[index],
      mode:
        stage === 'firefight' || stage === 'heavy'
          ? ('fighting' as const)
          : ('patrolling' as const),
    };
    from = planned.to;

    return planned;
  });

  return { stages, steps: from, marks: [] };
})();

/** A game the controls play: what it is played on, and its state as the last step left it. */
interface Table {
  setup: GameSetup;
  state: GameState;
}

/** A game on the fixtures' level, as the benchmark sets one up, about to take its first step. */
function tableOf(): Table {
  const setup = gameSetup({
    content: TEST_CONTENT,
    level: TEST_LEVEL_DEFINITION.id,
    tuning: defaultTuning(TEST_CONTENT),
    seed: 7,
    mode: 'patrolling',
    untouchable: true,
    loadout: TEST_HER_FOUR,
  });

  return { setup, state: createGameState(setup) };
}

/** The seats round `table`'s level: the run's own player first. */
function seatsOf({ setup }: Table, players = 1): Seat[] {
  return benchSeats({ level: setup.level, grid: setup.world.grid, players });
}

/** The bot at the controls of `table`, as the game makes them: on its element, with its camera. */
function controlsOf(table: Table, seat: Pick<Seat, 'route' | 'delay'>): Controls {
  return createBenchControls({ plan: PLAN, seat })(document.createElement('div'), {
    camera: TEST_CAMERA,
    setup: () => table.setup,
    state: () => table.state,
  });
}

/** What the bot follows from `seat`. */
function scriptOf({ route, delay }: Pick<Seat, 'route' | 'delay'>): BotScript {
  return { plan: PLAN, route, lens: TEST_CAMERA, delay };
}

/** What the controls answer the step about to run, and the trigger they give it. */
interface Answer extends BotDecision {
  trigger: Trigger;
}

function answerOf({ keyboard, mouse }: Controls): Answer {
  const trigger = mouse.readTrigger();

  return {
    intent: keyboard.read(),
    pick: keyboard.readWeaponKey(),
    run: keyboard.running(),
    orbit: mouse.orbit(),
    fire: trigger.held,
    scope: mouse.scoping(),
    trigger,
  };
}

/** A step of a run played through the controls. */
interface Played {
  step: number;
  /** Her memory as the step began, and what the bot itself asks of it. */
  before: BotMemory;
  decision: BotDecision;
  /** What the controls answered it. */
  answer: Answer;
}

let rapier: RapierModule;

beforeAll(async () => {
  rapier = await loadPhysics();
});

/**
 * A whole run of `table`, the enemies doing what each stage says, on a real physics world: each
 * step asked of the controls and of the bot itself, then played as the bot asks.
 */
function play(table: Table, seat: Pick<Seat, 'route' | 'delay'>): Played[] {
  const controls = controlsOf(table, seat);
  const script = scriptOf(seat);
  const world = createPhysicsWorld(rapier, { level: table.setup.level });
  const laser = createBoxLaserPort();
  const played: Played[] = [];
  let memory = startBot(TEST_CAMERA, table.state.player.facing);

  for (let step = 0; step < PLAN.steps; step++) {
    const { mode } = stageAt(PLAN, step);
    if (table.setup.mode !== mode) {
      table.setup = { ...table.setup, mode };
    }
    const { setup, state } = table;
    const turn = botStep(memory, { step, state, setup, script });
    played.push({ step, before: memory, decision: turn.decision, answer: answerOf(controls) });
    const input = botInput({
      before: memory,
      decision: turn.decision,
      feet: state.player.position,
      lens: TEST_CAMERA,
      side: inHand(setup.carried, state.armed).hold.side,
    });
    table.state = stepGame(state, {
      input,
      dt: STEP,
      setup,
      ports: { laser, bodies: world },
    }).state;
    memory = turn.memory;
  }
  world.dispose();

  return played;
}

describe('createBenchControls', () => {
  it('answers every step of a run as the bot does: her keys, her camera, her trigger', () => {
    const table = tableOf();
    const [seat] = seatsOf(table);

    const played = play(table, seat);

    for (const { step, before, decision, answer } of played) {
      expect(answer, `step ${step}`).toEqual({
        ...decision,
        trigger: botTrigger(before, decision),
      });
    }
    // The run is a real one: she walks, picks each of her weapons, fires and looks down a scope.
    expect(played.some(({ answer }) => answer.intent.forward !== 0)).toBe(true);
    expect(new Set(played.map(({ answer }) => answer.pick))).toEqual(new Set([null, 1, 2, 3, 4]));
    expect(played.some(({ answer }) => answer.scope)).toBe(true);
    expect(played.some(({ answer }) => answer.run)).toBe(true);
  });

  it('presses the trigger on the step she starts to fire, and lets go on the step she stops', () => {
    const table = tableOf();
    const [seat] = seatsOf(table);

    const played = play(table, seat);
    const first = played.findIndex(({ answer }) => answer.fire);
    const stopped = played.findIndex(({ answer }, index) => index > first && !answer.fire);

    expect(first).toBeGreaterThan(0);
    expect(stopped).toBeGreaterThan(first + 1);
    expect(played[first - 1].answer.trigger).toEqual({
      held: false,
      pressed: false,
      released: false,
    });
    expect(played[first].answer.trigger).toEqual({ held: true, pressed: true, released: false });
    expect(played[first + 1].answer.trigger).toEqual({
      held: true,
      pressed: false,
      released: false,
    });
    expect(played[stopped].answer.trigger).toEqual({ held: false, pressed: false, released: true });
  });

  it('answers a state once: the frames between two steps, and a paused game, are told the same', () => {
    const table = tableOf();
    const [seat] = seatsOf(table);
    const controls = controlsOf(table, seat);
    const script = scriptOf(seat);
    const first = botStep(startBot(TEST_CAMERA, table.state.player.facing), {
      step: 0,
      state: table.state,
      setup: table.setup,
      script,
    });

    const answers = Array.from({ length: 5 }, () => answerOf(controls));

    for (const answer of answers) {
      expect(answer).toEqual({ ...first.decision, trigger: answers[0].trigger });
      // The very answer, not one worked out again.
      expect(answer.intent).toBe(answers[0].intent);
      expect(answer.orbit).toBe(answers[0].orbit);
    }

    // The game steps: its next state is asked as the run's second step, however long the first waited.
    table.state = { ...table.state };
    const second = botStep(first.memory, {
      step: 1,
      state: table.state,
      setup: table.setup,
      script,
    });

    expect(answerOf(controls)).toEqual({
      ...second.decision,
      trigger: botTrigger(first.memory, second.decision),
    });
  });

  it('plays a seat’s own script: the way it walks, and how far behind the run it is', () => {
    const table = tableOf();
    const seats = seatsOf(table, 3);
    const late = seats[2];

    expect(late.delay).toBeGreaterThan(0);
    const played = play(table, late);

    for (const { step, before, decision, answer } of played) {
      expect(answer, `step ${step}`).toEqual({
        ...decision,
        trigger: botTrigger(before, decision),
      });
    }
    // Behind the run: where the first seat starts to fire, this one has not yet.
    const ahead = play(tableOf(), seats[0]);
    const firesAt = (run: Played[]) => run.findIndex(({ answer }) => answer.fire);

    expect(firesAt(played)).toBeGreaterThan(firesAt(ahead));
  });

  it('takes the camera the game gives it, and nothing else of what a mouse is told', () => {
    const table = tableOf();
    const [seat] = seatsOf(table);
    const controls = controlsOf(table, seat);
    const lens = { ...TEST_CAMERA, distance: TEST_CAMERA.distance + 2 };

    controls.mouse.setCamera(lens);
    const turn = botStep(startBot(lens, table.state.player.facing), {
      step: 0,
      state: table.state,
      setup: table.setup,
      script: { ...scriptOf(seat), lens },
    });

    expect(controls.mouse.orbit()).toEqual(turn.decision.orbit);
    expect(controls.mouse.orbit().distance).not.toBe(
      startBot(TEST_CAMERA, table.state.player.facing).orbit.distance,
    );

    // What the game tells a person's mouse is the bot's own to decide: it stays where she put it.
    const orbit = controls.mouse.orbit();
    controls.mouse.setOrbit({ ...orbit, yaw: orbit.yaw + 1 });
    controls.mouse.lookFrom({ tilt: 5, distance: 1 });
    controls.mouse.setAimSpeed(0.25);
    controls.mouse.lock();

    expect(controls.mouse.orbit()).toBe(orbit);
  });

  it('never asks for the keys the script has no use for, and holds nothing to let go of', () => {
    const table = tableOf();
    const [seat] = seatsOf(table);
    const { keyboard, mouse } = controlsOf(table, seat);

    expect(keyboard.readSwapKey()).toBe(false);
    expect(keyboard.readReloadKey()).toBe(false);
    expect(keyboard.readMarkKey()).toBe(0);
    expect(() => {
      keyboard.dispose();
      mouse.dispose();
    }).not.toThrow();
  });
});
