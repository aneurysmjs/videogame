import * as THREE from 'three';
import type { Crowd } from '@/modules/game/engine/crowd';
import type { FollowCamera } from '@/modules/game/engine/followCamera';
import type { Sliceable, SolidPiece } from '@/modules/game/engine/fragments';
import type { GameFrame, MakeOverlay } from '@/modules/game/engine/frame';
import { createGameViews, type GameViews } from '@/modules/game/engine/gameViews';
import { createLaserPort } from '@/modules/game/engine/laserPort';
import type { LightPool } from '@/modules/game/engine/lightPool';
import {
  createPhysicsWorld,
  type PhysicsWorld,
  type RapierModule,
} from '@/modules/game/engine/physicsWorld';
import type { ViewMeter } from '@/modules/game/engine/viewMeter';
import type { AssetStore } from '@/modules/game/infra/assetStore';
import { characterModel, enemyModelsOf } from '@/modules/game/infra/characterModels';
import { weaponModelsOf } from '@/modules/game/infra/propModels';
import { STEP } from '@/modules/game/lib/clock';
import type { EnemyMode } from '@/modules/game/lib/enemies';
import { type GamePorts, stepGame } from '@/modules/game/lib/game';
import { inHand } from '@/modules/game/lib/inventory';
import { frameOfGame } from '@/modules/game/lib/matchFrame';
import { shotsInFlight } from '@/modules/game/lib/stats';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import { createGameState, type GameState } from '@/modules/game/lib/step/state';
import type { BenchPlan } from '@/modules/studio/lib/bench';
import { botInput, type BotMemory, botStep, startBot } from '@/modules/studio/lib/benchBot';
import { guestSetup, type Seat } from '@/modules/studio/lib/benchSeats';

/**
 * The other players of the benchmark's eight-player scene, drawn into the first player's game
 * (`Game.setOverlay`): each a whole game of her own (`guestSetup`: her spawn, one enemy), stepped
 * by the rules as often as the first one's is, played by the bot, and drawn by the game's own
 * views into the same scene, seen from the first player's camera. What eight players, their
 * thirty-two drones and what they fire cost to step and to draw, with nothing of the network.
 *
 * Two things they are not given, so that the scene is lit as a game of one is: lights of their
 * own (a blast's, a flame's, a beam's), and sounds. Told to (`lights`), they throw light as the
 * first player does, from the game's own pool (`engine/lightPool.ts`): the pool has as many
 * lights as the tier gives it, and its rule says which of eight players' sources are lit.
 */

export interface BenchGuestsParams {
  plan: BenchPlan;
  /** The others' seats (`benchSeats`, without the first). */
  seats: readonly Seat[];
  /** What each one's enemy is rolled from, with her seat. */
  seed: number;
  /** The physics engine, started: each plays in a world of her own. */
  rapier: RapierModule;
  /** Where their models' files come from: the first player's store, so each is fetched once. */
  store: AssetStore;
  /** What their views draw at random is rolled from. */
  random: () => number;
  /**
   * Whether what they fire throws light, from the first player's pool: not unless told, so the
   * scene stays lit as a game of one is, and as every run before had it.
   */
  lights?: boolean;
}

/** What the others added to a frame, for the run that counts it. */
export interface GuestsCost {
  /** Seconds their rules took in the frame just drawn: the game counts them with its views. */
  rules: number;
  /** What they have in flight, and the pieces of what they cut, with their triangles. */
  shots: number;
  pieces: number;
  pieceTriangles: number;
}

export interface BenchGuests {
  /** What draws them over a game (`Game.setOverlay`). */
  make: MakeOverlay;
  /** What they cost the frame just drawn: nothing before the first. */
  cost(): GuestsCost;
  /** How many enemies they fight, all together: one each on a level with any. */
  enemies(): number;
}

/** One of the others: her game, who plays it and what draws it. */
interface Guest {
  /** Bring her game up to `steps` steps, the enemies doing as `mode` says. */
  stepTo(steps: number, mode: EnemyMode): void;
  sync(frame: GameFrame): void;
  state(): GameState;
  pieceTriangles(): number;
  dispose(): void;
}

interface GuestParams extends Pick<BenchGuestsParams, 'plan' | 'rapier' | 'store' | 'random'> {
  setup: GameSetup;
  seat: Seat;
  /** The first player's pool of lights, when the guests throw light: `null`, none. */
  lights: LightPool | null;
  /** The first player's game's copies: the guests' drones and shots are drawn with its shapes. */
  crowd: Crowd;
  /** What times the first player's views apart, where the run asks: theirs are timed with hers. */
  meter: ViewMeter | null;
  /** Whether what draws the first player's game fogs every material's light (`OverlayParams`). */
  fogInLight: boolean;
  /** Whether what gives off light is drawn brighter, for a bloom to spread (`OverlayParams`). */
  glows: boolean;
}

/**
 * A camera for a player nobody looks through: her view asks one where it is, and it is nowhere.
 * She is seen from the first player's, which the frames her views are given carry.
 */
function nobodysCamera(setup: GameSetup): FollowCamera {
  const lens = setup.content.camera.settings;

  return {
    camera: new THREE.PerspectiveCamera(),
    lens: () => lens,
    setLens: () => undefined,
    place: () => undefined,
    aimRay: () => ({
      origin: { x: 0, y: 0, z: 0 },
      direction: { x: 0, y: 0, z: -1 },
      near: 0,
    }),
    distance: () => lens.distance,
    setSight: () => undefined,
  };
}

function createGuest(
  scene: THREE.Scene,
  {
    setup: first,
    seat,
    plan,
    rapier,
    store,
    random,
    fogInLight,
    glows,
    lights,
    crowd,
    meter,
  }: GuestParams,
): Guest {
  let setup = first;
  let state = createGameState(setup);
  const { content } = setup;
  const lens = content.camera.settings;
  const script = { plan, route: seat.route, lens, delay: seat.delay };
  let memory: BotMemory = startBot(lens, state.player.facing);
  let steps = 0;

  const views: GameViews = createGameViews(scene, {
    setup,
    state,
    playerModel: characterModel(setup.character.model),
    enemyModels: enemyModelsOf(content.enemies),
    weaponModels: weaponModelsOf(content.weapons),
    store,
    follow: nobodysCamera(setup),
    // No light of a blast's, a flame's or a beam's unless the run asks for it: a glow on the
    // ground stands in for a blast's, as on a phone.
    lights,
    crowd,
    meter,
    random,
    fogInLight,
    glows,
  });

  const world: PhysicsWorld = createPhysicsWorld(rapier, { level: setup.level });
  const ports: GamePorts<Sliceable, SolidPiece> = { laser: createLaserPort(views), bodies: world };

  function step(mode: EnemyMode) {
    if (setup.mode !== mode) {
      setup = { ...setup, mode };
    }
    const turn = botStep(memory, { step: steps, state, setup, script });
    const stepped = stepGame(state, {
      input: botInput({
        before: memory,
        decision: turn.decision,
        feet: state.player.position,
        lens,
        side: inHand(setup.carried, state.armed).hold.side,
      }),
      dt: STEP,
      setup,
      ports,
    });
    memory = turn.memory;
    state = stepped.state;
    steps += 1;
    // What is seen of what a step caused: the flashes at the muzzles. Nothing is heard.
    for (const event of stepped.events) {
      if (event.kind === 'playerFired') {
        views.player.fire(event.recoil);
      } else if (event.kind === 'enemyFired') {
        views.enemies.fire(event.id);
      }
    }
  }

  return {
    stepTo(wanted, mode) {
      while (steps < wanted) {
        step(mode);
      }
    },

    sync(frame) {
      const { alpha, elapsed, real, owed, step: run, camera } = frame;
      views.sync(
        frameOfGame({ state, setup, respawned: false, alpha, elapsed, real, owed, step: run }),
        camera,
      );
    },

    state: () => state,
    pieceTriangles: () => views.fragments.triangles(),

    dispose() {
      views.dispose();
      world.dispose();
    },
  };
}

const NO_COST: GuestsCost = { rules: 0, shots: 0, pieces: 0, pieceTriangles: 0 };

/**
 * The others of a run, to be drawn over its game: `make` is given to `Game.setOverlay` once the
 * game is made, and `cost` read after each frame.
 */
export function createBenchGuests({
  seats,
  seed,
  lights: throwLight = false,
  ...shared
}: BenchGuestsParams): BenchGuests {
  let guests: Guest[] = [];
  let enemies = 0;
  let cost = NO_COST;

  return {
    make({ scene, setup: host, fogInLight, glows, lights, crowd, meter }) {
      const setups = seats.map((seat) =>
        guestSetup({ host: host(), seat, seed: seed + seat.seat }),
      );
      enemies = setups.reduce((sum, { level }) => sum + level.enemies.length, 0);
      guests = setups.map((setup, index) =>
        createGuest(scene, {
          ...shared,
          setup,
          seat: seats[index],
          fogInLight,
          glows,
          lights: throwLight ? lights : null,
          crowd,
          meter,
        }),
      );

      return {
        sync(frame) {
          const started = performance.now();
          for (const guest of guests) {
            guest.stepTo(frame.step, frame.setup.mode);
          }
          const rules = (performance.now() - started) / 1000;
          let shots = 0;
          let pieces = 0;
          let pieceTriangles = 0;
          for (const guest of guests) {
            guest.sync(frame);
            const state = guest.state();
            shots += shotsInFlight(state);
            pieces += state.fragments.bodies.length;
            pieceTriangles += guest.pieceTriangles();
          }
          cost = { rules, shots, pieces, pieceTriangles };
        },

        dispose() {
          for (const guest of guests) {
            guest.dispose();
          }
          guests = [];
          cost = NO_COST;
        },
      };
    },

    cost: () => cost,
    enemies: () => enemies,
  };
}
