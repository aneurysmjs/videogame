import type { Controls } from '@/modules/game/engine/controls';
import type { FollowCamera } from '@/modules/game/engine/followCamera';
import type { MatchSource } from '@/modules/game/engine/matchEngine';
import {
  addBackblast,
  ageBackblasts,
  type Backblasts,
  NO_BACKBLASTS,
} from '@/modules/game/lib/backblast';
import { STEP } from '@/modules/game/lib/clock';
import type { Content, Loadout } from '@/modules/game/lib/content';
import { applyControls } from '@/modules/game/lib/controls';
import type { AimTurn } from '@/modules/game/lib/handling';
import type { Vec3 } from '@/modules/game/lib/level';
import type { FrameTimes } from '@/modules/game/lib/matchFrame';
import {
  advanceClock,
  bufferState,
  type DrawnSeat,
  dueStates,
  EMPTY_BUFFER,
  INTERPOLATION,
  momentAt,
  pruneBuffer,
  type Rates,
  sampleSeats,
  seenMoment,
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
import { type PredictionSetup, predictionSetupOf } from '@/modules/game/lib/onlineClient/herPart';
import { NOTHING_PRESSED, type StepControls } from '@/modules/game/lib/onlineClient/inputs';
import {
  NOTHING_PLAYED,
  type PlayedAhead,
  playAhead,
  tellPlayed,
} from '@/modules/game/lib/onlineClient/playedAhead';
import {
  type Correction,
  type Corrections,
  drawnPlayer,
  fadeGap,
  type Prediction,
  predictInput,
  restartPrediction,
  type ShotsCorrected,
  START_PREDICTION,
  takeState,
} from '@/modules/game/lib/onlineClient/prediction';
import {
  type PredictedPart,
  type RemoteMatch,
  remoteFrameOf,
  startRemoteMatch,
} from '@/modules/game/lib/onlineClient/remoteFrame';
import type { FrameNote } from '@/modules/game/lib/onlineClient/report';
import type { Listener } from '@/modules/game/lib/sound';
import { sameData } from '@/modules/game/lib/stableJson';
import type { GameEvent, PlayerFiredEvent } from '@/modules/game/lib/step/events';
import { hearMatch } from '@/modules/game/lib/step/hearing';
import type { MatchEvent } from '@/modules/game/lib/step/matchEvents';
import { aimTurnOf } from '@/modules/game/lib/step/readouts';
import { isAlive, type Vitals } from '@/modules/game/lib/vitals';

/** How her prediction is going, for the admin's readout. */
export interface PredictionStats {
  /** How far ahead of the server's answer she is: the inputs it has not used yet, in ms. */
  ahead: number;
  /** What the server's states set right, by kind, since the match began. */
  corrections: Corrections;
  /** Her shots those states set right, by kind. */
  weapon: ShotsCorrected;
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
  /** How far the weapon in her hand had turned her aim a step ago, and has now. */
  aimed?(from: AimTurn | null, to: AimTurn | null): void;
  /**
   * What the match caused, in order, as she hears and sees it: told before the frame it is in, and
   * what her own input caused as it is stepped.
   */
  happened?(events: readonly GameEvent[]): void;
  /** Everyone's shots, hers too, told with what else happened. */
  fired?(shots: readonly SeatShot[]): void;
  /** She is stepped no more: whatever loops until her next step says otherwise must stop. */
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
 *   sends steps her at once, her movement and her weapon, as the server will, and each state the
 *   page hands back sets her right. A correction is drawn away over a tenth of a second, unless it is
 *   too far. Her movement is drawn so, and her weapon: her shots and their tracers, her beam, her
 *   magazine, her charges on their walls and the backblast behind her tube.
 * - **Everything else is drawn a little in the past**, between the two states either side of the
 *   moment drawn (`lib/online/interpolation.ts`): the others and whatever they fired, and of hers
 *   what only the server knows: her rockets and grenades in flight, her blasts and her drones.
 * - **What her own input caused is played as it is stepped**, once (`lib/onlineClient/playedAhead.ts`),
 *   and the server's word of it dropped as its state comes. The rest of what the match caused is
 *   played as its moment is drawn (`RemoteSourceStart.happened`), each state's events once: so is a
 *   shot of hers that her prediction did not make.
 * - **With nothing to step her by, her weapon stops with her**: no answer for
 *   `PREDICTION.ahead` inputs, or no connection to send one on. Her beam goes off, her loops are
 *   hushed and no tracer is left standing, until she is stepped again.
 *
 * Of the match's step only her own part is run here.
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
  let match: RemoteMatch = startRemoteMatch({ content, code: '', level: levelId, loadouts });
  /** The room's code, as the last `welcome` said: the match's rolls come from it. */
  let code = '';
  let buffer: StateBuffer = EMPTY_BUFFER;
  let clock: ViewClock = START_VIEW_CLOCK;
  /** The moment of the match the last frame drew, as an input says it: what she aims by. */
  let seen: number | null = null;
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
  /** What her prediction has played, which the server has not told yet. */
  let ahead: PlayedAhead = NOTHING_PLAYED;
  /** The backblasts behind her tube, as she fired. */
  let backblasts: Backblasts = HER_BACKBLASTS;
  /** Her last input did not step her: her weapon is stopped, and it was said (`quiet`). */
  let stopped = false;
  /**
   * Cut the camera to her at the next frame she is in: the first, after each `welcome`, and after
   * a correction too far to draw away.
   */
  let cut = true;
  /** She starts, and has not been seen in a state yet: the camera is then turned (`lookIn`). */
  let starting = true;
  /** The seats of the last frame. None after a `welcome`: whoever is drawn next has arrived. */
  let drawn: readonly (DrawnSeat | null)[] = [];
  let active = true;

  /** How far ahead of the server's answer she is, in ms. */
  const aheadBy = () => prediction.pending.length * STEP * 1000;

  /** What each seat plays, as `seats` has it: the match is made again only when that changed. */
  function playedBy(seats: readonly (RosterSeat | null)[]) {
    const next = seats.map((seat) => seat && seat.loadout);
    if (!sameData(next, loadouts)) {
      loadouts = next;
      match = startRemoteMatch({ content, code, level: levelId, loadouts });
    }
    setup = predictionSetupOf(match.setup, you);
  }

  /** Where she hears from: where she is drawn, turned as the camera is. */
  const listener = (): Listener | null =>
    started && prediction.hers
      ? { position: prediction.hers.her.player.position, yaw: started.mouse.orbit().yaw }
      : null;

  /** Hand `controls` to the page to send, and step her by what it sent. */
  function send(controls: StepControls) {
    const sent = events.onInput?.(controls) ?? null;
    backblasts = ageBackblasts(backblasts, STEP);
    if (sent === null || setup === null) {
      stop();
      return;
    }
    const from = listener();
    const step = predictInput(prediction, { input: sent, setup });
    ({ prediction } = step);
    if (!step.stepped) {
      stop();
      return;
    }
    stopped = false;
    for (const { cone, tuning, weapon, by } of step.backblasts) {
      backblasts = addBackblast(backblasts, {
        cone,
        weapon,
        by,
        reach: tuning.backblastLength,
        angle: tuning.backblastAngle,
      });
    }
    const now = playAhead(ahead, { seq: sent.seq, events: step.events });
    ahead = now.played;
    hearAll(now.events, from);
  }

  /** Nothing steps her: her weapon stops, and whatever of it loops is hushed, once. */
  function stop() {
    if (!stopped) {
      stopped = true;
      started?.quiet?.();
    }
  }

  /**
   * Turn the camera to the level's middle from `at`, where she starts or has come back: she may be
   * anywhere on it, and would as likely face a wall.
   */
  function lookIn({ x, z }: Vec3) {
    if (started && Math.hypot(x, z) > 0) {
      const { mouse } = started;
      mouse.setOrbit({ ...mouse.orbit(), yaw: Math.atan2(x, z) });
    }
  }

  /** Play `caused`, as she hears and sees it from where she is. */
  function hearAll(caused: readonly MatchEvent[], from: Listener | null) {
    if (caused.length > 0 && from && started) {
      started.fired?.(caused.filter((event) => event.kind === 'playerFired'));
      started.happened?.(
        hearMatch(caused, { seat: you, listener: from, sounds: content.sounds.named }),
      );
    }
  }

  /** Play what the states due by `tick` caused, each once: of old ones, only what is still so. */
  function play(tick: number) {
    const due = played === null ? [] : dueStates(buffer, { after: played, tick });
    played = Math.max(played ?? Math.floor(tick + 1), due.at(-1)?.tick ?? 0);
    const late = tick + 1 - INTERPOLATION.jumpBeyond;
    const happened = due.flatMap((state) =>
      state.events.filter(
        (event) =>
          // The clock jumped over it (the tab was hidden): a shot then is not one heard now.
          state.tick > late || event.kind === 'reloading',
      ),
    );
    hearAll(happened, listener());
  }

  /**
   * Her own part as it is drawn now, between her last two steps (`alpha`, `owed`), or `null` before
   * the first state. Stopped, she is where her last step left her, with nothing of her weapon's going.
   */
  function predictedPart({ alpha, owed }: FrameTimes): PredictedPart | null {
    const { hers, before } = prediction;
    if (!hers || !before) {
      return null;
    }

    return stopped
      ? {
          hers: { ...hers, her: { ...hers.her, beam: null, charging: null, shots: {} } },
          before,
          backblasts,
          alpha: 1,
          owed: 0,
        }
      : { hers, before, backblasts, alpha, owed };
  }

  /** Say how far her weapon has turned her aim, a step ago and now. */
  function aimed({ hers, before }: PredictedPart) {
    if (setup && started?.aimed) {
      started.aimed(aimTurnOf(setup.setup, before.her), aimTurnOf(setup.setup, hers.her));
    }
  }

  /**
   * One input with nothing pressed: she stops at once, rather than when the server gives up. `menu`
   * says it is sent because a menu is open, for the page's report.
   */
  const still = ({ mouse, follow }: RemoteSourceStart, menu: boolean) =>
    send({ ...NOTHING_PRESSED, yaw: mouse.orbit().yaw, aim: follow.aimRay(), seen, menu });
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
      events.onFrame?.({ at: timestamp, ahead: prediction.answer === null ? null : aheadBy() }),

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
        seen,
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
        seen = seenMoment(buffer, tick);
        play(tick);
        buffer = pruneBuffer(buffer, tick);
      }
      const predicted = predictedPart(times);
      if (predicted) {
        aimed(predicted);
      }
      const last = drawn;
      drawn = withOwn(sampled, {
        own: drawnPlayer(prediction, predicted?.alpha ?? times.alpha),
        seat: you,
      });
      const frame = remoteFrameOf(match, {
        ...times,
        moment,
        players: drawn.map(
          (seat, index) =>
            seat && {
              player: seat.player,
              jumped: seat.jumped,
              arrived: !last[index],
              ...(index === you ? { vitals, predicted } : {}),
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
      seen = null;
      rates = { tickRate: message.tickRate, sendRate: message.sendRate };
      you = message.you;
      if (message.room !== code) {
        code = message.room;
        // Another room, another match, whatever they play: made again below.
        loadouts = [];
      }
      playedBy(message.seats);
      vitals = undefined;
      starting = !message.returning;
      played = null;
      // A new socket counts its inputs from 1 again: what was predicted on the last one is gone.
      prediction = restartPrediction(prediction);
      ahead = NOTHING_PLAYED;
      backblasts = HER_BACKBLASTS;
      cut = true;
      drawn = [];
    },

    state(message) {
      const seat = message.seats[you];
      // What her prediction has played already is dropped here: what is left is played as it is drawn.
      const told = tellPlayed(ahead, {
        seat: you,
        ack: seat?.ack ?? null,
        events: message.events,
      });
      ahead = told.played;
      buffer = bufferState(buffer, { ...message, events: [...told.events] });
      if (seat && setup !== null) {
        const taken = takeState(prediction, { state: message, setup });
        prediction = taken.prediction;
        const back = vitals !== undefined && !isAlive(vitals) && isAlive(seat.vitals);
        ({ vitals } = seat);
        cut = cut || back || (taken.correction?.snapped ?? false);
        if (starting || back) {
          starting = false;
          lookIn(seat.player.position);
        }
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

    predictionStats: () => ({
      ahead: aheadBy(),
      corrections: prediction.corrections,
      weapon: prediction.weapon,
    }),

    dispose() {
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}

/** None yet of those her page fires: counted from where no id of the server's comes. */
const HER_BACKBLASTS: Backblasts = { ...NO_BACKBLASTS, nextId: 1_000_000 };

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
