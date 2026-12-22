import { STEP } from '@/modules/game/lib/clock';
import { applyControls } from '@/modules/game/lib/controls';
import type { Vec3 } from '@/modules/game/lib/level';
import { INTERPOLATION } from '@/modules/game/lib/online/interpolation';
import type { PlayerInput, SeatState } from '@/modules/game/lib/online/protocol';
import { isSound, type RoomSetup } from '@/modules/game/lib/online/room';
import { type SpawnLevel, spawnsOf } from '@/modules/game/lib/online/spawns';
import { createPlayerState, type PlayerState, stepPlayer } from '@/modules/game/lib/physics';

/**
 * Her own character in an online match, predicted: moved at once by each input the page sends,
 * with the very step the server will take, and set right by each state the server sends back. Pure,
 * and the site's alone (decision 24): the server never imports it, so no version covers it.
 *
 * - **Each input steps her at once** (`predictInput`), as `stepSeat` in `lib/online/room.ts`
 *   will step her when the input reaches the server: `applyControls`, then `stepPlayer` against
 *   the room's blocks at the shipped speed, then back to her spawn if a number broke. The input
 *   is the one the server reads, so both sides start from the same digits.
 * - **Each state is the server's answer** (`takeState`). It used every input up to its `ack`:
 *   those are dropped, and the rest are stepped again on top of the state. What that moves her by
 *   is a correction.
 * - **A correction is drawn away, not jumped** (`fadeGap`): the drawn position keeps a gap that
 *   fades, 95% of it in a tenth of a second. A small one, up to `small` (three steps), goes into
 *   a gap of its own that fades over 0.3 s, so a late input's step of 10 cm shows less; that gap
 *   holds `small` at most, and the rest goes into the first. Under `tolerance` it is the last
 *   digits, and taken silently; past `snapDistance` she is moved at once.
 * - **Two kinds are counted apart.** If `ack` went on exactly as the tick did, the server used
 *   each input once, in order, and a correction means the rules disagree: the client's step is
 *   not the server's, or its walls are not. Otherwise an input came late (the network held it, or
 *   the page's frame came late). The server waits for a late input, so her path stays the one
 *   predicted; only a wait past two seconds, after which she stands still, or an input dropped
 *   from a full queue, moves her, and prediction cannot foresee those. An answer more than
 *   `PREDICTION.ahead` inputs late is the network's too, however the server used them: she was
 *   predicted without the newest, and each state lets one more in, moving her by its step.
 *
 * The plan's decisions 37 to 42 and 49 (the API repo's
 * `docs/engineering/two-player-online-multiplayer.md`) set these rules and numbers.
 */
export const PREDICTION = {
  /** A disagreement this small, in metres, is the last digits: taken silently. 0.1 mm. */
  tolerance: 1e-4,
  /** A correction longer than this, in metres, is drawn at once: as the other player's is. */
  snapDistance: INTERPOLATION.snapDistance,
  /** Seconds for the gap to fall to a third (1/e): 95% of it is gone in 0.1 s. */
  fadeTime: 0.1 / 3,
  /** A correction this long or shorter, in metres, is drawn away slowly: three steps at a run. */
  small: 0.3,
  /** Seconds for a small correction's gap to fall to a third: 95% of it is gone in 0.3 s. */
  smallFadeTime: 0.3 / 3,
  /** The most inputs predicted past the server's answer: 1 s at 60. Past it she stands. */
  ahead: 60,
} as const;

/** Why a correction came: the rules disagreed, or an input was late, or dropped. */
export type CorrectionKind = 'rules' | 'network';

/** The corrections of one kind: how many, and the largest, in metres. */
export interface CorrectionCount {
  count: number;
  largest: number;
}

export interface Corrections {
  rules: CorrectionCount;
  network: CorrectionCount;
}

/** One correction, as a state made it. */
export interface Correction {
  kind: CorrectionKind;
  /** How far it moved her, in metres. */
  size: number;
  /** Whether it was too far to draw away: she is moved at once, and the camera cut. */
  snapped: boolean;
  /** Where she was predicted before it: for the page's report, to find what she ran into. */
  position: Vec3;
  /** The inputs sent that the state had not used yet, stepped again on top of it. */
  pending: number;
}

/** What the newest state said of her seat: where its answer is in the server's count. */
interface Answer {
  tick: number;
  /** The `seq` of the last input the server had used, or `null` before the first. */
  ack: number | null;
}

export interface Prediction {
  /** The newest state taken, or `null` before the first. */
  answer: Answer | null;
  /** Inputs sent that the newest state had not used yet, oldest first. */
  pending: readonly PlayerInput[];
  /** Her state after the newest input: the server's answer, with `pending` stepped on top. */
  player: PlayerState | null;
  /** Her state a step before `player`: she is drawn between the two, as single-player draws. */
  before: PlayerState | null;
  /** How far the drawn position is from where she is predicted: what a correction left, fading. */
  gap: Vec3;
  /** What small corrections left, fading more slowly; drawn on top of `gap`. */
  smallGap: Vec3;
  corrections: Corrections;
}

const ZERO: Vec3 = { x: 0, y: 0, z: 0 };

const NONE: CorrectionCount = { count: 0, largest: 0 };

export const START_PREDICTION: Prediction = {
  answer: null,
  pending: [],
  player: null,
  before: null,
  gap: ZERO,
  smallGap: ZERO,
  corrections: { rules: NONE, network: NONE },
};

/**
 * Prediction again from nothing, as each `welcome` needs (a new socket counts its inputs from 1
 * again), keeping the corrections counted so far in the match.
 */
export function restartPrediction(prediction: Prediction): Prediction {
  return { ...START_PREDICTION, corrections: prediction.corrections };
}

export interface PredictionSetupParams {
  level: SpawnLevel;
  /** How many seats the room has: its `welcome`'s list. */
  seats: number;
  /** How fast she runs: the first character's shipped tuning's (`defaultCharacter`). */
  speed: number;
}

/** What the room is played on, worked out as the game server's `roomSetups` works it out. */
export function predictionSetup({ level, seats, speed }: PredictionSetupParams): RoomSetup {
  return { level, spawns: spawnsOf(level, seats), speed };
}

export interface PredictStepParams {
  input: PlayerInput;
  setup: RoomSetup;
  /** Her seat: where she goes back to if a number breaks. */
  seat: number;
}

/**
 * One step of her, as `stepSeat` in `lib/online/room.ts` takes it on the server, with the same
 * calls and the same arguments: a test holds the two to the same digits.
 */
export function predictStep(
  player: PlayerState,
  { input, setup, seat }: PredictStepParams,
): PlayerState {
  const controlled = applyControls(input, {
    aim: { cameraYaw: input.yaw, heading: player.facing },
    pointing: input.pointing,
    dt: STEP,
  });
  const next = stepPlayer(player, {
    input: controlled.move,
    level: setup.level,
    dt: STEP,
    speed: setup.speed,
  });

  return isSound(next, setup.level)
    ? next
    : createPlayerState(setup.spawns[seat] ?? setup.spawns[0]);
}

export interface PredictInputParams {
  /** The input as sent: as the server reads it. */
  input: PlayerInput;
  setup: RoomSetup;
  seat: number;
}

/**
 * `prediction` with `input` sent: she takes its step at once. Before the first state she has no
 * place yet, and past `PREDICTION.ahead` inputs unanswered she stands where she is; either way
 * the input is kept, for when a state comes.
 */
export function predictInput(
  prediction: Prediction,
  { input, setup, seat }: PredictInputParams,
): Prediction {
  const pending = [...prediction.pending, input];
  const { player } = prediction;
  if (player === null || prediction.pending.length >= PREDICTION.ahead) {
    return { ...prediction, pending, before: player };
  }

  return {
    ...prediction,
    pending,
    before: player,
    player: predictStep(player, { input, setup, seat }),
  };
}

interface Replayed {
  player: PlayerState;
  before: PlayerState;
}

interface ReplayParams {
  inputs: readonly PlayerInput[];
  setup: RoomSetup;
  seat: number;
}

/** `player` stepped by each of `inputs` in turn, and her state a step before the end. */
function replay(player: PlayerState, { inputs, setup, seat }: ReplayParams): Replayed {
  let before = player;
  let now = player;
  for (const input of inputs) {
    before = now;
    now = predictStep(now, { input, setup, seat });
  }

  return { player: now, before };
}

function length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

/** Why the server's answer moved on from `from` to `to`: the kind of any correction it makes. */
function kindOf(from: Answer | null, to: Answer): CorrectionKind {
  const inStep =
    from !== null &&
    from.ack !== null &&
    to.ack !== null &&
    to.ack - from.ack === to.tick - from.tick;

  return inStep ? 'rules' : 'network';
}

function plus(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function scaled(v: Vec3, by: number): Vec3 {
  return { x: v.x * by, y: v.y * by, z: v.z * by };
}

interface Gaps {
  gap: Vec3;
  smallGap: Vec3;
}

/**
 * `gaps` with a correction's `shift` added: into the small gap when it is small, past which that
 * gap holds `PREDICTION.small` and passes the rest on; into the other when it is not.
 */
function withShift({ gap, smallGap }: Gaps, shift: Vec3): Gaps {
  if (length(shift) > PREDICTION.small) {
    return { gap: plus(gap, shift), smallGap };
  }
  const small = plus(smallGap, shift);
  const size = length(small);
  if (size <= PREDICTION.small) {
    return { gap, smallGap: small };
  }
  const kept = scaled(small, PREDICTION.small / size);

  return { gap: plus(gap, plus(small, scaled(kept, -1))), smallGap: kept };
}

function counted(corrections: Corrections, { kind, size }: Correction): Corrections {
  const was = corrections[kind];

  return { ...corrections, [kind]: { count: was.count + 1, largest: Math.max(was.largest, size) } };
}

export interface TakeStateParams {
  /** Her seat as the state carries it. */
  seat: SeatState;
  /** The state's tick. */
  tick: number;
  setup: RoomSetup;
  /** Her seat's index. */
  index: number;
}

export interface StateTaken {
  prediction: Prediction;
  /** What the state set right, or `null`: the first state, nothing predicted, or the last digits. */
  correction: Correction | null;
}

/**
 * `prediction` with a state taken: the inputs it used dropped, and the rest stepped again on top
 * of where it put her. A state no newer than the last one taken changes nothing. Only a change to
 * where she was predicted is a correction: before the first state, and while no input waits for
 * an answer, she is wherever the server says.
 */
export function takeState(
  prediction: Prediction,
  { seat, tick, setup, index }: TakeStateParams,
): StateTaken {
  const { answer } = prediction;
  if (answer !== null && tick <= answer.tick) {
    return { prediction, correction: null };
  }
  const { ack } = seat;
  const pending =
    ack === null ? prediction.pending : prediction.pending.filter((input) => input.seq > ack);
  const replayed = replay(seat.player, {
    inputs: pending.slice(0, PREDICTION.ahead),
    setup,
    seat: index,
  });
  const next: Prediction = {
    ...prediction,
    answer: { tick, ack },
    pending,
    player: replayed.player,
    before: replayed.before,
  };
  const was = prediction.player;
  if (was === null || prediction.pending.length === 0) {
    return { prediction: next, correction: null };
  }
  const shift = {
    x: was.position.x - replayed.player.position.x,
    y: was.position.y - replayed.player.position.y,
    z: was.position.z - replayed.player.position.z,
  };
  const size = length(shift);
  if (size <= PREDICTION.tolerance) {
    return { prediction: next, correction: null };
  }
  const snapped = size > PREDICTION.snapDistance;
  // Past `PREDICTION.ahead`, the inputs she was predicted by stopped short of the newest: the
  // step this state lets in is one the answer came too late for, not one the rules disagree on.
  const late = prediction.pending.length > PREDICTION.ahead;
  const correction: Correction = {
    kind: late ? 'network' : kindOf(answer, { tick, ack }),
    size,
    snapped,
    position: was.position,
    pending: pending.length,
  };
  const gaps = snapped ? { gap: ZERO, smallGap: ZERO } : withShift(prediction, shift);

  return {
    prediction: { ...next, ...gaps, corrections: counted(prediction.corrections, correction) },
    correction,
  };
}

interface FadeParams {
  seconds: number;
  /** Seconds for it to fall to a third. */
  fadeTime: number;
}

/** `gap` `seconds` later, and none once it is under the tolerance. */
function faded(gap: Vec3, { seconds, fadeTime }: FadeParams): Vec3 {
  if (gap === ZERO) {
    return gap;
  }
  const left = scaled(gap, Math.exp(-seconds / fadeTime));

  return length(left) <= PREDICTION.tolerance ? ZERO : left;
}

/** `prediction` `seconds` later: the gaps corrections left, faded. */
export function fadeGap(prediction: Prediction, seconds: number): Prediction {
  const { gap, smallGap } = prediction;
  if (gap === ZERO && smallGap === ZERO) {
    return prediction;
  }

  return {
    ...prediction,
    gap: faded(gap, { seconds, fadeTime: PREDICTION.fadeTime }),
    smallGap: faded(smallGap, { seconds, fadeTime: PREDICTION.smallFadeTime }),
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Her state as drawn, `alpha` of the way from her last step to her newest (as single-player
 * draws, so a screen faster than 60 Hz shows her move smoothly), the gaps added; `null` before
 * the first state.
 */
export function drawnPlayer(prediction: Prediction, alpha: number): PlayerState | null {
  const { player } = prediction;
  if (player === null) {
    return null;
  }
  const gap = plus(prediction.gap, prediction.smallGap);
  const from = (prediction.before ?? player).position;
  const to = player.position;

  return {
    ...player,
    position: {
      x: lerp(from.x, to.x, alpha) + gap.x,
      y: lerp(from.y, to.y, alpha) + gap.y,
      z: lerp(from.z, to.z, alpha) + gap.z,
    },
  };
}
