import type { Controls } from '@/modules/game/engine/controls';
import type { FollowCamera } from '@/modules/game/engine/followCamera';
import type { Sliceable, SolidPiece } from '@/modules/game/engine/fragments';
import type { FrameStats } from '@/modules/game/engine/frameStats';
import type { MatchSource } from '@/modules/game/engine/matchEngine';
import {
  createPhysicsWorld,
  loadPhysics,
  type PhysicsWorld,
} from '@/modules/game/engine/physicsWorld';
import { characterTuningOf } from '@/modules/game/lib/character';
import { beatScale, clampScale, STEP } from '@/modules/game/lib/clock';
import type { LaserPort } from '@/modules/game/lib/cuttables';
import type { EnemyMode } from '@/modules/game/lib/enemies';
import { type GamePorts, stepGame } from '@/modules/game/lib/game';
import type { AimTurn } from '@/modules/game/lib/handling';
import { type FrameTimes, frameOfGame, type FullMatchFrame } from '@/modules/game/lib/matchFrame';
import { NO_TALLY, type GameTally, tallyAfter } from '@/modules/game/lib/run';
import type { GameEvent } from '@/modules/game/lib/step/events';
import { aimTurnOf } from '@/modules/game/lib/step/readouts';
import {
  type GameSetup,
  gameSetup,
  type GameSetupParams,
  resquadSetup,
  retuneSetup,
} from '@/modules/game/lib/step/setup';
import {
  createGameState,
  type GameState,
  respawnEnemies,
  resquadGame,
  retuneGame,
} from '@/modules/game/lib/step/state';
import type { Tuning } from '@/modules/game/lib/tuning';

/** What the source steps with, made once the stage and the views are. */
export interface LocalSourceStart extends Controls {
  follow: FollowCamera;
  /** The laser's work on the meshes on screen (`engine/laserPort.ts`). */
  laser: LaserPort<Sliceable, SolidPiece>;
  /** What measures the steps, for a page that wants them. */
  stats: Pick<FrameStats, 'stepBegins' | 'stepEnded'> | null;
  /** How far the weapon in her hand had turned her aim as a step began, and as it ended. */
  aimed(from: AimTurn | null, to: AimTurn | null): void;
  /** What a step caused outside itself, in order: to be heard and seen. */
  happened(events: readonly GameEvent[]): void;
}

/**
 * A match stepped on this page: single-player's, and the workbench's. It holds the game and what it
 * is played on, and is what the engine's loop asks for it (`MatchSource`, but for how a frame is
 * drawn, which is the page's).
 */
export interface LocalSource extends Omit<MatchSource, 'draw'> {
  /** The game as it is drawn now: she is in it from the start. */
  frame(times: FrameTimes): FullMatchFrame;
  /** What the game is played on and with now: changed only by the setters below. */
  setup(): GameSetup;
  /** The whole game, as the last step left it: a new object after every step. */
  state(): GameState;
  /** The physics engine's world, once it is in; `null` until then, or without it. */
  physics(): PhysicsWorld | null;
  /** What the game has come to: enemies down, and the times she went down. */
  tally(): GameTally;
  /** Give it what it steps with, and fetch the physics engine. Before its first step. */
  start(params: LocalSourceStart): void;
  setPaused(paused: boolean): void;
  paused(): boolean;
  setTimeScale(scale: number): void;
  setTuning(tuning: Tuning): void;
  setDrones(drones: readonly string[]): void;
  setEnemyMode(mode: EnemyMode): void;
  setUntouchable(untouchable: boolean): void;
  respawnEnemies(): void;
  dispose(): void;
}

/** A game of one on `params`, as it starts, and its steps: the rules are `stepGame`'s. */
export function createLocalSource(params: GameSetupParams): LocalSource {
  let setup = gameSetup(params);
  let state = createGameState(setup);
  let paused = false;
  /** How fast the game runs (`lib/clock.ts`). */
  let timeScale = 1;
  /** Real seconds into a beat of slow motion (R7): none going until a kill sets it to 0. */
  let beat = Infinity;
  /** Set on the step the player comes back, so the camera cuts to the spawn instead of gliding. */
  let respawned = false;
  let tally = NO_TALLY;
  let started: (LocalSourceStart & { ports: GamePorts<Sliceable, SolidPiece> }) | null = null;
  let physics: PhysicsWorld | null = null;
  let disposed = false;

  /** Take note of what a step caused that changes how the next frames go. */
  function note({ kind }: GameEvent) {
    if (kind === 'respawned') {
      respawned = true;
    } else if (kind === 'cutDown') {
      // Another kill starts the beat again; beats never stack.
      beat = 0;
    }
  }

  return {
    setup: () => setup,
    state: () => state,
    physics: () => physics,
    tally: () => tally,
    paused: () => paused,

    start(given) {
      const ports: GamePorts<Sliceable, SolidPiece> = { laser: given.laser };
      started = { ...given, ports };
      // The physics engine's world for this level: Rapier is WebAssembly, fetched apart, so the
      // game starts without it and the step is given it once it is in. A game disposed meanwhile
      // never builds one; one that fails to load is reported, and the game plays on without it.
      loadPhysics().then(
        (rapier) => {
          if (!disposed) {
            physics = createPhysicsWorld(rapier, { level: setup.level });
            ports.bodies = physics;
          }
        },
        (error: unknown) => {
          console.warn('The physics engine did not load: the game plays on without it.', error);
        },
      );
    },

    // By the speed it is set to, and the beat of slow motion after a kill, on real time.
    pace: () => ({ scale: timeScale * beatScale(beat, characterTuningOf(setup)), paused }),

    passed(real) {
      beat += real;
    },

    /** One step of the rules: the input read, `stepGame` called, and what it caused told. */
    step() {
      if (!started) {
        throw new Error('A game is stepped only once it is started (`LocalSource.start`).');
      }
      const { keyboard, mouse, follow, stats, ports, aimed, happened } = started;
      const orbit = mouse.orbit();
      stats?.stepBegins();
      const turned = aimTurnOf(setup, state);
      const stepped = stepGame(state, {
        input: {
          intent: keyboard.read(),
          cameraYaw: orbit.yaw,
          trigger: mouse.readTrigger(),
          aim: follow.aimRay(),
          pick: keyboard.readWeaponKey(),
          swap: keyboard.readSwapKey(),
          reload: keyboard.readReloadKey(),
          detonate: keyboard.readDetonateKey(),
          run: keyboard.running(),
        },
        dt: STEP,
        setup,
        ports,
      });
      // The arrow keys turn the camera as the mouse does.
      mouse.setOrbit({ ...orbit, yaw: stepped.cameraYaw });
      state = stepped.state;
      aimed(turned, aimTurnOf(setup, state));
      stats?.stepEnded();
      stepped.events.forEach(note);
      happened(stepped.events);
      tally = tallyAfter(tally, stepped.events);
    },

    frame(times) {
      const frame = frameOfGame({ ...times, state, setup, respawned });
      respawned = false;

      return frame;
    },

    setPaused(next) {
      paused = next;
    },

    setTimeScale(scale) {
      timeScale = clampScale(scale);
    },

    setTuning(next) {
      state = retuneGame(state, { from: setup.tuning, to: next, character: setup.character });
      setup = retuneSetup(setup, next);
    },

    setDrones(drones) {
      setup = resquadSetup(setup, drones);
      state = resquadGame(state, setup);
    },

    setEnemyMode(mode) {
      setup = { ...setup, mode };
    },

    setUntouchable(untouchable) {
      setup = { ...setup, untouchable };
    },

    respawnEnemies() {
      state = respawnEnemies(state, setup.world);
    },

    dispose() {
      disposed = true;
      if (started) {
        started.ports.bodies = undefined;
      }
      physics?.dispose();
      physics = null;
    },
  };
}
