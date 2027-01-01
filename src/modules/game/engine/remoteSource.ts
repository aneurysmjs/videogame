import type { Controls } from '@/modules/game/engine/controls';
import type { FollowCamera } from '@/modules/game/engine/followCamera';
import type { MatchSource } from '@/modules/game/engine/matchEngine';
import { STEP } from '@/modules/game/lib/clock';
import { type Content, levelOf } from '@/modules/game/lib/content';
import { applyControls, headingToward } from '@/modules/game/lib/controls';
import type { Vec3 } from '@/modules/game/lib/level';
import { defaultCharacter } from '@/modules/game/lib/loadout';
import {
  advanceClock,
  bufferState,
  type DrawnSeat,
  EMPTY_BUFFER,
  pruneBuffer,
  type Rates,
  sampleSeats,
  START_VIEW_CLOCK,
  type StateBuffer,
  type ViewClock,
} from '@/modules/game/lib/online/interpolation';
import type { PlayerInput, StateMessage, WelcomeMessage } from '@/modules/game/lib/online/protocol';
import type { RoomSetup } from '@/modules/game/lib/online/room';
import { NOTHING_PRESSED, type StepControls } from '@/modules/game/lib/onlineClient/inputs';
import {
  type Correction,
  type Corrections,
  drawnPlayer,
  fadeGap,
  type Prediction,
  predictInput,
  predictionSetup,
  restartPrediction,
  START_PREDICTION,
  takeState,
} from '@/modules/game/lib/onlineClient/prediction';
import { remoteFrameOf, startRemoteMatch } from '@/modules/game/lib/onlineClient/remoteFrame';
import type { FrameNote } from '@/modules/game/lib/onlineClient/report';
import type { PlayerState } from '@/modules/game/lib/physics';
import { aimPoint } from '@/modules/game/lib/shooting';

/** How her prediction is going, for the admin's readout. */
export interface PredictionStats {
  /** How far ahead of the server's answer she is: the inputs it has not used yet, in ms. */
  ahead: number;
  /** What the server's states set right, by kind, since the match began. */
  corrections: Corrections;
}

/** What the source tells the page. Called from the frame loop: keep them cheap. */
export interface RemoteSourceEvents {
  /**
   * One step's controls, 60 a second: for the connection to send. It answers with the input it
   * sent, as the server reads it, or `null` for none: she is predicted by what it gives back.
   */
  onInput?(controls: StepControls): PlayerInput | null;
  /** A frame drawn, at its time, with how far ahead she was: for the page's report. */
  onFrame?(frame: FrameNote): void;
  /** A state set her right: for the page's report. */
  onCorrection?(correction: Correction): void;
  /** The player marked a glitch (key G), once a press: for the page's report. */
  onMark?(): void;
}

export interface RemoteSourceParams {
  content: Content;
  /** The room's level, by its id, as its `welcome` names it. */
  level: string;
  events: RemoteSourceEvents;
}

/** What she is played from, and the camera she aims by: the engine's, once it is made. */
export interface RemoteSourceStart extends Controls {
  follow: Pick<FollowCamera, 'aimRay'>;
}

/**
 * A match the server plays: what the engine's loop asks for it (`MatchSource`, but for how a frame
 * is drawn, which is the page's), and what the server's messages are handed to.
 */
export interface RemoteSource extends Omit<MatchSource, 'draw'> {
  /** Give it what it reads her from. Before its first step. */
  start(params: RemoteSourceStart): void;
  /**
   * Seated, the first time or again (a return, a new join): a new buffer and view clock at the
   * rates it gives, her seat, her prediction started again, and the camera cut to her rather than
   * glide there.
   */
  welcome(message: WelcomeMessage): void;
  /**
   * A state: put in the buffer at its tick, for the others, drawn a little later between its
   * neighbours; and taken as the server's answer for her, which sets her prediction right.
   */
  state(message: StateMessage): void;
  /** Whether her keys and mouse play: while they don't, a still input goes each step. */
  setActive(active: boolean): void;
  /** Whether the player in `seat` was connected in the last frame. So is one not drawn in it. */
  connected(seat: number): boolean;
  /** Ticks between the newest state and the moment drawn, or `null` before any state. */
  bufferDepth(): number | null;
  predictionStats(): PredictionStats;
  dispose(): void;
}

/**
 * The server's match on `level`, as this page has it. Each step reads her keys, the camera and
 * what the crosshair is on, and hands them to the page as an input to send (`events.onInput`).
 *
 * - **Her own character is predicted** (`lib/onlineClient/prediction.ts`): each input the page
 *   sends steps her at once, as the server will, and each state the page hands back sets her
 *   right. A correction is drawn away over a tenth of a second, unless it is too far.
 * - **The others are drawn a little in the past**, sliding between the two states either side of
 *   the moment drawn (`lib/online/interpolation.ts`).
 *
 * The rules' step is not run here, nor loaded: only her movement is stepped.
 */
export function createRemoteSource({
  content,
  level: levelId,
  events,
}: RemoteSourceParams): RemoteSource {
  const level = levelOf(content, levelId);
  /** Who every seat plays online: the first character, as the server has it. */
  const { tuning } = defaultCharacter(content);
  let started: RemoteSourceStart | null = null;
  /** The match its frames are filled in from: a seat nobody is in, until the first `welcome`. */
  let match = startRemoteMatch({ content, level: levelId, seats: 1 });
  let buffer: StateBuffer = EMPTY_BUFFER;
  let clock: ViewClock = START_VIEW_CLOCK;
  let rates: Rates = { tickRate: 60, sendRate: 60 };
  /** Her seat, as the last `welcome` said. */
  let you = 0;
  /** The room as the server plays it, worked out at each `welcome`: what she is predicted on. */
  let setup: RoomSetup | null = null;
  let prediction: Prediction = START_PREDICTION;
  /**
   * Cut the camera to her at the next frame she is in: the first, after each `welcome`, and after
   * a correction too far to draw away.
   */
  let cut = true;
  /** The seats of the last frame. None after a `welcome`: whoever is drawn next has arrived. */
  let drawn: readonly (DrawnSeat | null)[] = [];
  let active = true;

  /** How far ahead of the server's answer she is, in ms. */
  const ahead = () => prediction.pending.length * STEP * 1000;

  /** Hand `controls` to the page to send, and step her by what it sent. */
  function send(controls: StepControls) {
    const sent = events.onInput?.(controls) ?? null;
    if (sent !== null && setup !== null) {
      prediction = predictInput(prediction, { input: sent, setup, seat: you });
    }
  }

  /**
   * One input with nothing pressed: she stops at once, rather than when the server gives up. `menu`
   * says it is sent because a menu is open, for the page's report.
   */
  const still = ({ mouse }: Controls, menu: boolean) =>
    send({ intent: NOTHING_PRESSED, yaw: mouse.orbit().yaw, pointing: null, menu });
  // A hidden tab draws no frames, so it sends no steps: one still input, and the server holds
  // her there. Her prediction goes on from the states that still come.
  const onVisibility = () => {
    if (document.hidden && started) {
      still(started, false);
    }
  };

  return {
    start(given) {
      started = given;
      // Not before: an engine that fails to start is never given back, to be disposed.
      document.addEventListener('visibilitychange', onVisibility);
    },

    begins: (timestamp) =>
      events.onFrame?.({ at: timestamp, ahead: prediction.answer === null ? null : ahead() }),

    // The server's match goes on, whatever this page does.
    pace: () => ({ scale: 1, paused: false }),

    /** One step's input: her keys, the camera's yaw, and the heading to what the crosshair is on. */
    step() {
      if (!started) {
        throw new Error('A match is stepped only once it is started (`RemoteSource.start`).');
      }
      const { keyboard, mouse, follow } = started;
      for (let mark = keyboard.readMarkKey(); mark > 0; mark--) {
        events.onMark?.();
      }
      if (!active) {
        still(started, true);
        return;
      }
      const orbit = mouse.orbit();
      const intent = keyboard.read();
      const ray = follow.aimRay();
      // Where she will be as the server takes this input: where she is predicted.
      const at: Vec3 | null = prediction.player?.position ?? null;
      const pointedAt =
        at &&
        aimPoint({ origin: ray.origin, direction: ray.direction, level, minDistance: ray.near });
      send({
        intent,
        yaw: orbit.yaw,
        pointing: pointedAt ? headingToward(at, pointedAt) : null,
      });
      // The arrow keys turn the camera here as the server turns it, from the same yaw.
      const turned = applyControls(intent, {
        aim: { cameraYaw: orbit.yaw, heading: 0 },
        pointing: null,
        dt: STEP,
      });
      mouse.setOrbit({ ...orbit, yaw: turned.cameraYaw });
    },

    frame(times) {
      prediction = fadeGap(prediction, times.real);
      clock = advanceClock(clock, { buffer, elapsed: times.real, rates });
      const sampled =
        clock.tick === null
          ? []
          : sampleSeats(buffer, { tick: clock.tick, tickRate: rates.tickRate });
      if (clock.tick !== null) {
        buffer = pruneBuffer(buffer, clock.tick);
      }
      const last = drawn;
      drawn = withOwn(sampled, { own: drawnPlayer(prediction, times.alpha), seat: you });
      const frame = remoteFrameOf(match, {
        ...times,
        players: drawn.map((seat, index) => seat && { player: seat.player, arrived: !last[index] }),
        you,
        cut,
      });
      // Kept until there is a frame with her in it.
      cut = cut && !frame.seats[you];

      return frame;
    },

    welcome(message) {
      const seats = message.seats.length;
      buffer = EMPTY_BUFFER;
      clock = START_VIEW_CLOCK;
      rates = { tickRate: message.tickRate, sendRate: message.sendRate };
      you = message.you;
      match = startRemoteMatch({ content, level: levelId, seats });
      setup = predictionSetup({ level, seats, speed: tuning.speed });
      // A new socket counts its inputs from 1 again: what was predicted on the last one is gone.
      prediction = restartPrediction(prediction);
      cut = true;
      drawn = [];
    },

    state(message) {
      buffer = bufferState(buffer, message);
      const seat = message.seats[you];
      if (seat && setup !== null) {
        const taken = takeState(prediction, { seat, tick: message.tick, setup, index: you });
        prediction = taken.prediction;
        cut = cut || (taken.correction?.snapped ?? false);
        if (taken.correction) {
          events.onCorrection?.(taken.correction);
        }
      }
    },

    setActive(next) {
      active = next;
    },

    connected: (seat) => drawn[seat]?.connected ?? true,

    bufferDepth() {
      const { states } = buffer;
      return clock.tick === null || states.length === 0
        ? null
        : states[states.length - 1].tick - clock.tick;
    },

    predictionStats: () => ({ ahead: ahead(), corrections: prediction.corrections }),

    dispose() {
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}

/** Her own seat, to draw where her prediction has her. */
interface OwnSeat {
  /** Her state as drawn, or `null` before the first state: then the states draw her. */
  own: PlayerState | null;
  seat: number;
}

/** `seats` as the states draw them, with her own drawn where her prediction has her. */
function withOwn(
  seats: readonly (DrawnSeat | null)[],
  { own, seat: you }: OwnSeat,
): readonly (DrawnSeat | null)[] {
  if (own === null) {
    return seats;
  }

  return Array.from({ length: Math.max(seats.length, you + 1) }, (_, seat) =>
    seat === you ? { connected: true, player: own } : (seats[seat] ?? null),
  );
}
