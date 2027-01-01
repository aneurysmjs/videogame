import type { BodiesPort } from '@/modules/game/lib/bodies';
import type { LaserPort } from '@/modules/game/lib/cuttables';
import type { CutPiece } from '@/modules/game/lib/fragments';
import { stepMatch } from '@/modules/game/lib/match';
import type { GameEvent } from '@/modules/game/lib/step/events';
import { hearMatch } from '@/modules/game/lib/step/hearing';
import type { GameInput } from '@/modules/game/lib/step/input';
import { matchSetupOf } from '@/modules/game/lib/step/matchSetup';
import { gameOfMatch, matchOfGame } from '@/modules/game/lib/step/matchState';
import type { GameSetup } from '@/modules/game/lib/step/setup';
import type { GameState } from '@/modules/game/lib/step/state';

/**
 * The game's step as one pure function: the state of a whole game, what a step reads, and what it
 * causes outside itself (events, which the engine plays). The game it steps is `GameState`
 * (`lib/step/state.ts`), what it is played on `GameSetup` (`lib/step/setup.ts`), what she asks of
 * it `GameInput` (`lib/step/input.ts`) and what it causes `GameEvent` (`lib/step/events.ts`).
 *
 * A game is a match of one: its step is the match's (`stepMatch`, `lib/match.ts`, where the parts
 * and their order are), with her in seat 0, and what it caused heard as she hears it.
 */

/** What the step asks of the engine while it runs. */
export interface GamePorts<S, P extends CutPiece> {
  laser: LaserPort<S, P>;
  /**
   * The physics engine's world (`lib/bodies.ts`): stepped once a step. None until it has loaded
   * (it is WebAssembly, fetched apart), and none in a test that needs none.
   */
  bodies?: BodiesPort;
}

/** A step: the game after it, what it caused, and the camera's yaw (the keys turn it too). */
export interface GameStep {
  state: GameState;
  events: GameEvent[];
  cameraYaw: number;
}

export interface StepGameParams<S, P extends CutPiece> {
  input: GameInput;
  /** Seconds: the fixed step (`STEP`). */
  dt: number;
  setup: GameSetup;
  ports: GamePorts<S, P>;
}

/**
 * One fixed step of the whole game: the match of one it is (`matchOfGame`, played on
 * `matchSetupOf(setup)`) stepped (`stepMatch`), and given back as the game (`gameOfMatch`). What
 * it caused is heard from where she stood as the step began, left and right as the camera sees
 * them once the keys have turned it (`hearMatch`), as the events she plays.
 *
 * Returns the game after it, what it caused outside itself in the order it happened, and the
 * camera's yaw.
 */
export function stepGame<S, P extends CutPiece>(
  state: GameState,
  { input, dt, setup, ports }: StepGameParams<S, P>,
): GameStep {
  const stepped = stepMatch(matchOfGame(state), {
    inputs: [[input]],
    dt,
    setup: matchSetupOf(setup),
    ports: { laser: ports.laser, ...(ports.bodies ? { bodies: [ports.bodies] } : {}) },
  });
  // She gave an input, so her camera has a yaw.
  const cameraYaw = stepped.cameraYaws[0] ?? input.cameraYaw;

  return {
    state: gameOfMatch(stepped.match),
    events: hearMatch(stepped.events, {
      seat: 0,
      listener: { position: state.player.position, yaw: cameraYaw },
      sounds: setup.content.sounds.named,
    }),
    cameraYaw,
  };
}
