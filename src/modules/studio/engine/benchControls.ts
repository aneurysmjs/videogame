import type { MakeControls } from '@/modules/game/engine/controls';
import type { CameraSettings } from '@/modules/game/lib/camera';
import type { GameState } from '@/modules/game/lib/step/state';
import type { BenchPlan } from '@/modules/studio/lib/bench';
import {
  type BotMemory,
  botStep,
  botTrigger,
  type BotTurn,
  startBot,
} from '@/modules/studio/lib/benchBot';
import type { Seat } from '@/modules/studio/lib/benchSeats';

export interface BenchControlsParams {
  /** The run she plays, stage by stage. */
  plan: BenchPlan;
  /** Her seat: the way she walks, and how far behind the run her script is. */
  seat: Pick<Seat, 'route' | 'delay'>;
}

/** What the bot asked of the step about to run, and her memory as the step before left it. */
interface Asked {
  /** The game it was asked for: every step leaves a new one. */
  of: GameState;
  /** Which step it is, counted from the game's first, 0. */
  step: number;
  before: BotMemory;
  turn: BotTurn;
}

/**
 * A game's controls with the benchmark's bot at them (`lib/benchBot.ts`) in place of a person:
 * the keys and the mouse answer what the bot asks of the step about to run, worked out once for
 * the game as the last step left it. The loop reads them as it reads a person's, so nothing of
 * the game knows who plays; her aim is the real camera's, turned as the bot turns it.
 *
 * One answer a state: the game replaces its state every step (`ControlsParams.state`), so each
 * step is asked once however often a frame reads the mouse, and a paused game is asked nothing
 * more. Nothing listens to the page: it takes no pointer, and what the game tells its mouse (the
 * keys' turn, a scope's, the speed it aims at) is the bot's own to decide.
 */
export function createBenchControls({ plan, seat }: BenchControlsParams): MakeControls {
  return (_target, { camera, setup, state }) => {
    let lens: CameraSettings = camera;
    let asked: Asked | null = null;

    /** What she asks of the step about to run. */
    function ask(): Asked {
      const now = state();
      if (asked?.of !== now) {
        const before = asked?.turn.memory ?? startBot(lens, now.player.facing);
        const step = asked ? asked.step + 1 : 0;
        asked = {
          of: now,
          step,
          before,
          turn: botStep(before, {
            step,
            state: now,
            setup: setup(),
            script: { plan, route: seat.route, lens, delay: seat.delay },
          }),
        };
      }

      return asked;
    }

    return {
      keyboard: {
        read: () => ask().turn.decision.intent,
        readWeaponKey: () => ask().turn.decision.pick,
        readSwapKey: () => false,
        readReloadKey: () => false,
        readDetonateKey: () => false,
        running: () => ask().turn.decision.run,
        readMarkKey: () => 0,
        dispose: () => undefined,
      },
      mouse: {
        orbit: () => ask().turn.decision.orbit,
        // The bot turns the camera itself, every step: what the game would add is left out.
        setOrbit: () => undefined,
        setCamera(next) {
          lens = next;
        },
        lookFrom: () => undefined,
        setAimSpeed: () => undefined,
        lock: () => undefined,
        readTrigger() {
          const { before, turn } = ask();

          return botTrigger(before, turn.decision);
        },
        scoping: () => ask().turn.decision.scope,
        dispose: () => undefined,
      },
    };
  };
}
