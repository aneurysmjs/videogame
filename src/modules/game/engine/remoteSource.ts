import type { Controls } from '@/modules/game/engine/controls';
import type { FollowCamera } from '@/modules/game/engine/followCamera';
import type { MatchSource } from '@/modules/game/engine/matchEngine';
import { STEP } from '@/modules/game/lib/clock';
import type { Content, Loadout } from '@/modules/game/lib/content';
import { applyControls } from '@/modules/game/lib/controls';
import type { AimTurn } from '@/modules/game/lib/handling';
import {
  advanceClock,
  bufferState,
  type DrawnSeat,
  dueStates,
  EMPTY_BUFFER,
  INTERPOLATION,
  type Moment,
  momentAt,
  pruneBuffer,
  type Rates,
  sampleSeats,
  START_VIEW_CLOCK,
  type StateBuffer,
  type ViewClock,
  withoutSeats,
} from '@/modules/game/lib/online/interpolation';
import type {
  PlayerInput,
  RosterSeat,
  StateMessage,
  WelcomeMessage,
} from '@/modules/game/lib/online/protocol';
import { NOTHING_PRESSED, type StepControls } from '@/modules/game/lib/onlineClient/inputs';
import {
  type Correction,
  type Corrections,
  drawnPlayer,
  fadeGap,
  type Prediction,
  predictInput,
  type PredictionSetup,
  predictionSetupOf,
  restartPrediction,
  START_PREDICTION,
  takeState,
} from '@/modules/game/lib/onlineClient/prediction';
import {
  type RemoteMatch,
  remoteFrameOf,
  startRemoteMatch,
} from '@/modules/game/lib/onlineClient/remoteFrame';
import type { FrameNote } from '@/modules/game/lib/onlineClient/report';
import { jumped } from '@/modules/game/lib/physics';
import { hear, type Listener } from '@/modules/game/lib/sound';
import { sameData } from '@/modules/game/lib/stableJson';
import type { GameEvent, PlayerFiredEvent } from '@/modules/game/lib/step/events';
import { hearMatch } from '@/modules/game/lib/step/hearing';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import { seatSetupOf } from '@/modules/game/lib/step/matchSetup';
import { aimTurnOf } from '@/modules/game/lib/step/readouts';
import type { Vitals } from '@/modules/game/lib/vitals';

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

/** A shot that left the weapon of the player in `seat`: its muzzle flashes, and it kicks. */
export type SeatShot = PlayerFiredEvent & { seat: number };

/**
 * What she is played from, the camera she aims by, and what plays what the match caused: the
 * engine's, once it is made.
 */
export interface RemoteSourceStart extends Controls {
  follow: Pick<FollowCamera, 'aimRay'>;
  /** How far the weapon in her hand had turned her aim in each of the two states drawn between. */
  aimed?(from: AimTurn | null, to: AimTurn | null): void;
  /** What the match caused, in order, as she hears and sees it: told before the frame it is in. */
  happened?(events: readonly GameEvent[]): void;
  /** Everyone's shots, hers too, told with what else happened. */
  fired?(shots: readonly SeatShot[]): void;
  /** The states stopped coming: whatever loops until the next step says otherwise must stop. */
  quiet?(): void;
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
  /**
   * Who sits where, as it changes, and what each plays with. A player who has left is drawn no
   * more, nor is one whose seat another has taken.
   */
  roster(seats: readonly (RosterSeat | null)[]): void;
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
 * - **Everything else is drawn a little in the past**, between the two states either side of the
 *   moment drawn (`lib/online/interpolation.ts`): the others, and whatever anyone fired, hers too.
 *   Her weapon is so drawn a round trip late.
 * - **What the match caused is played as its moment is drawn** (`RemoteSourceStart.happened`),
 *   each state's events once. Her jump alone is heard as her prediction makes it, and the server's
 *   own word of it dropped.
 *
 * The rules' step is not run here, nor loaded: only her movement is stepped.
 */
export function createRemoteSource({
  content,
  level: levelId,
  events,
}: RemoteSourceParams): RemoteSource {
  let started: RemoteSourceStart | null = null;
  /** What each seat plays, `null` for a free one: nobody, until the first `welcome`. */
  let loadouts: readonly (Loadout | null)[] = [null];
  /** The match its frames are filled in from: made again as a loadout changes. */
  let match: RemoteMatch = startRemoteMatch({ content, level: levelId, loadouts });
  let buffer: StateBuffer = EMPTY_BUFFER;
  let clock: ViewClock = START_VIEW_CLOCK;
  let rates: Rates = { tickRate: 60, sendRate: 60 };
  /** Her seat, as the last `welcome` said. */
  let you = 0;
  /** What she is predicted on, from the first `welcome`. */
  let setup: PredictionSetup | null = null;
  let prediction: Prediction = START_PREDICTION;
  /** Her health as the newest state has it: what her prediction goes by, so she is drawn by it. */
  let vitals: Vitals | undefined;
  /** The tick of the last state whose events were played, or `null` before the first frame. */
  let played: number | null = null;
  /** The states have stopped coming, and it was said (`RemoteSourceStart.quiet`). */
  let quiet = false;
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

  /** What each seat plays, as `seats` has it: the match is made again only when that changed. */
  function playedBy(seats: readonly (RosterSeat | null)[]) {
    const next = seats.map((seat) => seat && seat.loadout);
    if (!sameData(next, loadouts)) {
      loadouts = next;
      match = startRemoteMatch({ content, level: levelId, loadouts });
    }
    setup = predictionSetupOf(match.setup, you);
  }

  /** Where she hears from: where she is drawn, turned as the camera is. */
  const listener = (): Listener | null =>
    started && prediction.player
      ? { position: prediction.player.position, yaw: started.mouse.orbit().yaw }
      : null;

  /** Hand `controls` to the page to send, and step her by what it sent. */
  function send(controls: StepControls) {
    const sent = events.onInput?.(controls) ?? null;
    if (sent !== null && setup !== null) {
      const was = prediction.player;
      prediction = predictInput(prediction, { input: sent, setup });
      const heardFrom = listener();
      if (was && prediction.player && heardFrom && jumped(was, prediction.player)) {
        const cue = hear('jump', null, { listener: heardFrom, sounds: content.sounds.named });
        if (cue) {
          started?.happened?.([{ kind: 'sound', cue }]);
        }
      }
    }
  }

  /** Whether `event` is told by the server alone: all but her jump, heard as she predicts it. */
  const notPredicted = (event: MatchEvent) =>
    !(event.kind === 'sound' && event.name === 'jump' && event.seat === you);

  /** Play what the states due by `tick` caused, each once: of old ones, only what is still so. */
  function play(tick: number) {
    const due = played === null ? [] : dueStates(buffer, { after: played, tick });
    played = Math.max(played ?? Math.floor(tick + 1), due.at(-1)?.tick ?? 0);
    const from = listener();
    if (!from || !started) {
      return;
    }
    const late = tick + 1 - INTERPOLATION.jumpBeyond;
    const happened = due.flatMap((state) =>
      state.events.filter(
        (event) =>
          notPredicted(event) &&
          // The clock jumped over it (the tab was hidden): a shot then is not one heard now.
          (state.tick > late || event.kind === 'reloading' || event.kind === 'loop'),
      ),
    );
    if (happened.length > 0) {
      quiet = false;
      started.fired?.(happened.filter((event) => event.kind === 'playerFired'));
      started.happened?.(
        hearMatch(happened, { seat: you, listener: from, sounds: content.sounds.named }),
      );
    }
  }

  /** Say how far her weapon had turned her aim in the two states of `moment`. */
  function aimed({ from, to }: Moment) {
    const hers = to.seats[you];
    if (hers && started?.aimed) {
      const on = seatSetupOf(match.setup, you);
      started.aimed(aimTurnOf(on, from.seats[you] ?? hers), aimTurnOf(on, hers));
    }
  }

  /**
   * One input with nothing pressed: she stops at once, rather than when the server gives up. `menu`
   * says it is sent because a menu is open, for the page's report.
   */
  const still = ({ mouse, follow }: RemoteSourceStart, menu: boolean) =>
    send({ ...NOTHING_PRESSED, yaw: mouse.orbit().yaw, aim: follow.aimRay(), menu });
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

    /** One step's input: what single-player's step reads, and the camera turned as the keys ask. */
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
        // What was pressed meanwhile was not for the match: none of it waits for the menu to close.
        mouse.readTrigger();
        keyboard.readWeaponKey();
        keyboard.readSwapKey();
        keyboard.readReloadKey();
        keyboard.readDetonateKey();
        return;
      }
      const orbit = mouse.orbit();
      const intent = keyboard.read();
      send({
        intent,
        yaw: orbit.yaw,
        run: keyboard.running(),
        trigger: { released: false, ...mouse.readTrigger() },
        aim: follow.aimRay(),
        pick: keyboard.readWeaponKey(),
        swap: keyboard.readSwapKey(),
        reload: keyboard.readReloadKey(),
        detonate: keyboard.readDetonateKey(),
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
      const { tick } = clock;
      const moment = tick === null ? null : momentAt(buffer, tick);
      const sampled = tick === null ? [] : sampleSeats(buffer, { tick, tickRate: rates.tickRate });
      if (tick !== null) {
        play(tick);
        buffer = pruneBuffer(buffer, tick);
        const newest = buffer.states.at(-1)?.tick ?? 0;
        if (!quiet && tick - newest >= INTERPOLATION.coastTicks) {
          quiet = true;
          started?.quiet?.();
        }
      }
      if (moment) {
        aimed(moment);
      }
      const last = drawn;
      drawn = withOwn(sampled, { own: drawnPlayer(prediction, times.alpha), seat: you });
      const frame = remoteFrameOf(match, {
        ...times,
        moment,
        players: drawn.map(
          (seat, index) =>
            seat && {
              player: seat.player,
              jumped: seat.jumped,
              arrived: !last[index],
              ...(index === you ? { vitals } : {}),
            },
        ),
        you,
        cut,
      });
      // Kept until there is a frame with her in it.
      cut = cut && !frame.seats[you];

      return frame;
    },

    welcome(message) {
      buffer = EMPTY_BUFFER;
      clock = START_VIEW_CLOCK;
      rates = { tickRate: message.tickRate, sendRate: message.sendRate };
      you = message.you;
      playedBy(message.seats);
      vitals = undefined;
      played = null;
      // A new socket counts its inputs from 1 again: what was predicted on the last one is gone.
      prediction = restartPrediction(prediction);
      cut = true;
      drawn = [];
    },

    state(message) {
      buffer = bufferState(buffer, message);
      const seat = message.seats[you];
      if (seat && setup !== null) {
        const taken = takeState(prediction, {
          seat,
          tick: message.tick,
          blasts: message.explosions.going,
          setup,
        });
        prediction = taken.prediction;
        ({ vitals } = seat);
        cut = cut || (taken.correction?.snapped ?? false);
        if (taken.correction) {
          events.onCorrection?.(taken.correction);
        }
      }
    },

    roster(seats) {
      const gone = seats.flatMap((seat, index) => {
        const was = loadouts[index];

        return was && (!seat || !sameData(seat.loadout, was)) ? [index] : [];
      });
      buffer = withoutSeats(buffer, gone);
      // Whoever is next in the seat has arrived in it.
      drawn = drawn.map((seat, index) => (gone.includes(index) ? null : seat));
      playedBy(seats);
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
  own: DrawnSeat['player'] | null;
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
    seat === you
      ? { connected: true, player: own, jumped: seats[seat]?.jumped ?? false }
      : (seats[seat] ?? null),
  );
}
